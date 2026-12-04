"""Multi-tenant-isolation i datalaget (se docs/TECHNOLOGY-DECISIONS.md TD-2).

Alle tabeller med brugerdata arver `Owned`. Sessionen bærer den aktuelle bruger i `session.info`:

* SELECT/UPDATE/DELETE mod ejede tabeller får automatisk `user_id = <aktuel bruger>` (with_loader_criteria),
  også `session.get()`, relationer og joins.
* Nye rækker får ejeren sat; forsøg på at oprette, ændre eller slette andres rækker afvises.
* LUKKET SOM STANDARD: uden aktuel bruger fejler enhver forespørgsel mod ejede tabeller – medmindre koden
  eksplicit kører som system (`system_session`), fx planlæggeren eller bootstrap.

Ruterne filtrerer stadig selv hvor det er naturligt; dette lag sikrer at en glemt `where` aldrig lækker data.
"""
from __future__ import annotations

from contextlib import asynccontextmanager

from sqlalchemy import ForeignKey, event, inspect, literal, select
from sqlalchemy.orm import Mapped, Session, declared_attr, mapped_column, with_loader_criteria
from sqlalchemy.sql.util import find_tables

TENANT_KEY = "tenant_user_id"
BYPASS_KEY = "tenant_bypass"


class TenantViolation(PermissionError):
    """Et forsøg på at læse eller skrive en anden brugers data."""


class Owned:
    """Mixin: rækken tilhører én bruger."""

    @declared_attr
    def user_id(cls) -> Mapped[int]:  # noqa: N805
        return mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)


def set_tenant(session, user_id: int | None) -> None:
    """Sætter den aktuelle bruger på en (Async)Session."""
    info = session.info  # AsyncSession.info peger på den underliggende Session.info
    info[TENANT_KEY] = int(user_id) if user_id is not None else None
    info.pop(BYPASS_KEY, None)


def tenant_of(session) -> int | None:
    return session.info.get(TENANT_KEY)


def _owned_in(state) -> bool:
    """Rører forespørgslen ejede tabeller? Tjekker både ORM-entiteter OG alle tabeller i FROM/JOIN/underforespørgsler,
    så fx select(func.count()).select_from(Task) også fanges (den har ingen "mapper" i all_mappers)."""
    if any(isinstance(m.class_, type) and issubclass(m.class_, Owned) for m in state.all_mappers):
        return True
    owned = _owned_tables()
    try:
        tables = find_tables(state.statement, check_columns=True, include_aliases=True, include_joins=True,
                             include_selects=True, include_crud=True)
    except Exception:  # ukendt konstruktion → behandl som ejet (lukket som standard)
        return True
    return any(getattr(t, "name", None) in owned for t in tables)


@event.listens_for(Session, "do_orm_execute")
def _scope_queries(state) -> None:
    if not (state.is_select or state.is_update or state.is_delete):
        return
    if state.session.info.get(BYPASS_KEY):
        return
    uid = state.session.info.get(TENANT_KEY)
    if uid is None:
        if _owned_in(state):
            raise TenantViolation("Forespørgsel mod brugerdata uden en aktuel bruger")
        return
    state.statement = state.statement.options(
        with_loader_criteria(Owned, lambda cls: cls.user_id == uid, include_aliases=True))


@event.listens_for(Session, "before_flush")
def _guard_writes(session, flush_context, instances) -> None:
    if session.info.get(BYPASS_KEY):
        return
    uid = session.info.get(TENANT_KEY)
    for obj in session.new:
        if isinstance(obj, Owned):
            if uid is None:
                raise TenantViolation("Kan ikke gemme brugerdata uden en aktuel bruger")
            if obj.user_id is None:
                obj.user_id = uid
            elif obj.user_id != uid:
                raise TenantViolation("Kan ikke oprette data for en anden bruger")
    for obj in session.dirty:
        if isinstance(obj, Owned):
            if inspect(obj).attrs.user_id.history.has_changes():
                raise TenantViolation("Ejerskab af data kan ikke ændres")
            if obj.user_id != uid:
                raise TenantViolation("Kan ikke ændre en anden brugers data")
    # Referencer: en række må ikke pege på en anden brugers data (fx en samtale med et fremmed project_id)
    for obj in list(session.new) + list(session.dirty):
        if isinstance(obj, Owned):
            _check_references(session, obj, uid, is_new=obj in session.new)
    for obj in session.deleted:
        if isinstance(obj, Owned) and obj.user_id != uid:
            raise TenantViolation("Kan ikke slette en anden brugers data")


def _owned_tables() -> dict:
    out, stack = {}, list(Owned.__subclasses__())
    while stack:
        c = stack.pop()
        stack.extend(c.__subclasses__())
        t = getattr(c, "__table__", None)
        if t is not None:
            out[t.name] = t
    return out


def _check_references(session, obj, uid, *, is_new: bool) -> None:
    owned = _owned_tables()
    state = inspect(obj)
    for col in state.mapper.local_table.columns:
        if col.name == "user_id":
            continue
        for fk in col.foreign_keys:
            target = owned.get(fk.column.table.name)
            if target is None:
                continue
            attr = state.mapper.get_property_by_column(col).key
            val = getattr(obj, attr)
            if val is None or (not is_new and not state.attrs[attr].history.has_changes()):
                continue
            # Direkte på forbindelsen (ingen autoflush midt i en flush) og med eksplicit ejerfilter
            hit = session.connection().execute(
                select(literal(1)).select_from(target).where(fk.column == val, target.c.user_id == uid)).first()
            if hit is None:
                raise TenantViolation(f"{attr} peger på data der ikke findes eller tilhører en anden bruger")


@asynccontextmanager
async def user_session(session_factory, user_id: int):
    """Ny session der kører som en bestemt bruger (baggrundsjob for én bruger)."""
    async with session_factory() as s:
        set_tenant(s, user_id)
        yield s


@asynccontextmanager
async def system_session(session_factory):
    """Ny session med fuld adgang. KUN til systemjob (bootstrap, planlægger, admin-statistik) – aldrig til
    noget en bruger eller AI-agent styrer direkte."""
    async with session_factory() as s:
        s.info[BYPASS_KEY] = True
        s.info[TENANT_KEY] = None
        yield s
