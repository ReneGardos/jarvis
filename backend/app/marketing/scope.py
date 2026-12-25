"""Isolation mellem VIRKSOMHEDER i datalaget – samme idé som brugerisolationen i app/db/tenant.py (beslutning SM-1).

Tabeller, der arver `BusinessOwned`, tilhører én virksomhed. Sessionen bærer den aktuelle virksomhed i `session.info`:

* SELECT/UPDATE/DELETE får automatisk `business_id = <aktuel virksomhed>`.
* Nye rækker får virksomheden sat; forsøg på at skrive til en anden afvises.
* En reference må kun pege på en række i samme virksomhed (en kampagne-id fra en anden virksomhed afvises).
* LUKKET SOM STANDARD: uden valgt virksomhed fejler forespørgslen. Overblikket på tværs vælger udtrykkeligt `ALL`,
  som kun kan læse – aldrig skrive. Brugerisolationen gælder stadig oveni.
"""
from __future__ import annotations

from contextlib import asynccontextmanager

from sqlalchemy import ForeignKey, event, inspect, literal, select
from sqlalchemy.orm import Mapped, Session, declared_attr, mapped_column, with_loader_criteria
from sqlalchemy.sql.util import find_tables

from app.db.tenant import BYPASS_KEY, Owned, user_session

BUSINESS_KEY = "mk_business"
ALL = "all"


class BusinessViolation(PermissionError):
    """Et forsøg på at læse eller skrive en anden virksomheds data."""


class BusinessOwned(Owned):
    """Mixin: rækken tilhører én virksomhed (og dermed én bruger)."""
    __mapper_args__ = {"eager_defaults": True}      # updated_at læses med tilbage, så intet hentes dovent uden for sessionen

    @declared_attr
    def business_id(cls) -> Mapped[int]:  # noqa: N805
        return mapped_column(ForeignKey("mk_businesses.id", ondelete="CASCADE"), index=True, nullable=False)


def set_business(session, business_id: int | str | None) -> None:
    session.info[BUSINESS_KEY] = business_id if business_id in (None, ALL) else int(business_id)


def business_of(session) -> int | None:
    b = session.info.get(BUSINESS_KEY)
    return b if isinstance(b, int) else None


@asynccontextmanager
async def business_session(session_factory, user_id: int, business_id: int | str):
    """Ny session, der kun kan se én virksomhed hos én bruger."""
    async with user_session(session_factory, user_id) as s:
        set_business(s, business_id)
        yield s


def _tables() -> dict:
    out, stack = {}, list(BusinessOwned.__subclasses__())
    while stack:
        c = stack.pop()
        stack.extend(c.__subclasses__())
        t = getattr(c, "__table__", None)
        if t is not None:
            out[t.name] = t
    return out


def _touches(state) -> bool:
    if any(isinstance(m.class_, type) and issubclass(m.class_, BusinessOwned) for m in state.all_mappers):
        return True
    own = _tables()
    try:
        found = find_tables(state.statement, check_columns=True, include_aliases=True, include_joins=True,
                            include_selects=True, include_crud=True)
    except Exception:  # noqa: BLE001 – ukendt konstruktion → lukket som standard
        return True
    return any(getattr(t, "name", None) in own for t in found)


@event.listens_for(Session, "do_orm_execute")
def _scope(state) -> None:
    info = state.session.info
    if info.get(BYPASS_KEY) or not (state.is_select or state.is_update or state.is_delete):
        return
    bid = info.get(BUSINESS_KEY)
    if bid is None or (bid == ALL and not state.is_select):
        if _touches(state):
            raise BusinessViolation("Forespørgsel mod marketingdata uden en valgt virksomhed")
        return
    if bid != ALL:
        state.statement = state.statement.options(
            with_loader_criteria(BusinessOwned, lambda cls: cls.business_id == bid, include_aliases=True))


@event.listens_for(Session, "before_flush")
def _guard(session, flush_context, instances) -> None:
    if session.info.get(BYPASS_KEY):
        return
    bid = session.info.get(BUSINESS_KEY)
    for obj in [*session.new, *session.dirty, *session.deleted]:
        if not isinstance(obj, BusinessOwned):
            continue
        if not isinstance(bid, int):
            raise BusinessViolation("Kan ikke ændre marketingdata uden en valgt virksomhed")
        new = obj in session.new
        if new and obj.business_id is None:
            obj.business_id = bid
        if obj.business_id != bid or (not new and inspect(obj).attrs.business_id.history.has_changes()):
            raise BusinessViolation("Kan ikke skrive til en anden virksomheds data")
        if obj not in session.deleted:
            _references(session, obj, bid, new)


def _references(session, obj, bid: int, new: bool) -> None:
    own, state = _tables(), inspect(obj)
    for col in state.mapper.local_table.columns:
        for fk in col.foreign_keys:
            target = own.get(fk.column.table.name)
            if target is None:
                continue
            attr = state.mapper.get_property_by_column(col).key
            val = getattr(obj, attr)
            if val is None or (not new and not state.attrs[attr].history.has_changes()):
                continue
            if session.connection().execute(select(literal(1)).select_from(target)
                                            .where(fk.column == val, target.c.business_id == bid)).first() is None:
                raise BusinessViolation(f"{attr} peger på data i en anden virksomhed")
