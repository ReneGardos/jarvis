"""Folk: find dem, man er forbundet med, og bliv forbundet med mail eller et link. Reglerne ligger i app/services/contacts.py."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import AuthToken, User, UserContact
from app.db.session import get_db
from app.services import accounts
from app.services import contacts as C
from app.services.audit import audit

router = APIRouter(prefix="/api/contacts", tags=["contacts"], dependencies=[Depends(current_user)])


async def _all(db, user: User) -> dict:
    inn = (await db.execute(select(UserContact, User).join(User, User.id == UserContact.user_id)
                            .where(C.to_me(user), UserContact.status == "invited", UserContact.user_id != user.id, User.status == "active"))).all()
    sent = (await db.scalars(select(UserContact).where(UserContact.user_id == user.id, UserContact.status != "active").order_by(UserContact.id.desc()))).all()
    return {"people": await C.people(db, user), "requests": [{"id": r.id, "name": C.name_of(u), "email": u.email} for r, u in inn],
            "sent": [{"id": r.id, "email": r.email} for r in sent]}


@router.get("", summary="Folk, jeg kan vælge, forespørgsler til mig og dem, jeg har spurgt")
async def list_contacts(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return await _all(db, user)


async def _connect(db, a: User, b: User) -> None:
    """Forbind to brugere. Findes der en række mellem dem i forvejen, genbruges den."""
    rows = (await db.scalars(select(UserContact).where(or_(
        (UserContact.user_id == a.id) & ((UserContact.other_id == b.id) | (UserContact.email == b.email.lower())),
        (UserContact.user_id == b.id) & ((UserContact.other_id == a.id) | (UserContact.email == a.email.lower())))))).all()
    row = rows[0] if rows else UserContact(user_id=a.id, email=b.email.lower())
    row.status = "active"
    row.other_id = b.id if row.user_id == a.id else a.id
    if not rows:
        db.add(row)
    for extra in rows[1:]:
        await db.delete(extra)
    await db.commit()


class ContactIn(BaseModel):
    email: str = Field(min_length=3, max_length=255)


@router.post("", summary="Spørg en person på mail, om vi skal være forbundet")
async def ask(body: ContactIn, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    try:
        email = accounts.normalize_email(body.email)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if email == (user.email or "").lower():
        raise HTTPException(400, "Det er din egen mail")
    other = await db.scalar(select(User).where(User.email == email))
    if other and await db.scalar(select(UserContact.id).where(UserContact.user_id == other.id, C.to_me(user), UserContact.status != "active")):
        await _connect(db, user, other)            # personen har allerede spurgt mig
        return await _all(db, user)
    row = await db.scalar(select(UserContact).where(UserContact.user_id == user.id, UserContact.email == email))
    linked = other and await db.scalar(select(UserContact.id).where(UserContact.user_id == other.id, UserContact.other_id == user.id, UserContact.status == "active"))
    if row is None and not linked:
        if (await db.scalar(select(func.count()).select_from(UserContact).where(UserContact.user_id == user.id, UserContact.status != "active")) or 0) >= C.MAX_PENDING:
            raise HTTPException(400, f"Du kan højst have {C.MAX_PENDING} ubesvarede forespørgsler")
        db.add(UserContact(user_id=user.id, other_id=other.id if other else None, email=email, status="invited"))
        await db.commit()
        await audit(db, f"user:{user.id}", "contact.asked", email, user_id=user.id)
        if other and other.status == "active":
            from app.api.routes.sharing import _push
            await _push(other.id, "Ny forbindelse", f"{C.name_of(user)} vil være forbundet med dig i Jarvis")
    return await _all(db, user)


# ---------------- Mit link ----------------
@router.post("/link", summary="Et link, jeg kan sende: den, der åbner det, bliver forbundet med mig (7 dage)")
async def make_link(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    raw, hashed = accounts.new_token()
    old = (await db.scalars(select(AuthToken.id).where(AuthToken.user_id == user.id, AuthToken.purpose == "contact").order_by(AuthToken.created_at.desc()).offset(9))).all()
    if old:
        await db.execute(delete(AuthToken).where(AuthToken.id.in_(old)))
    db.add(AuthToken(id=hashed, user_id=user.id, purpose="contact", expires_at=accounts.token_expiry("contact")))
    await db.commit()
    return {"code": raw, "expires_in_days": accounts.TOKEN_TTL["contact"].days}


async def _link_owner(db, code: str, user: User) -> User:
    t = await db.get(AuthToken, accounts.hash_token(code[:200]))
    if not accounts.token_valid(t, "contact", datetime.now(timezone.utc)):
        raise HTTPException(404, "Linket er udløbet. Bed om et nyt.")
    o = await db.get(User, t.user_id)
    if not o or o.status != "active":
        raise HTTPException(404, "Linket er udløbet. Bed om et nyt.")
    if o.id == user.id:
        raise HTTPException(400, "Det er dit eget link. Send det til den, du vil forbindes med.")
    return o


@router.get("/link/{code}", summary="Hvem er linket fra?")
async def see_link(code: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    return {"name": C.name_of(await _link_owner(db, code, user))}


@router.post("/link/{code}")
async def use_link(code: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    o = await _link_owner(db, code, user)
    await _connect(db, user, o)
    await audit(db, f"user:{user.id}", "contact.linked", str(o.id), user_id=user.id)
    return {"name": C.name_of(o), **await _all(db, user)}


# ---------------- Svar og fjern ----------------
@router.post("/{cid}/accept")
async def accept(cid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    r = await db.scalar(select(UserContact).where(UserContact.id == cid, C.to_me(user), UserContact.status != "active"))
    o = await db.get(User, r.user_id) if r else None
    if not o:
        raise HTTPException(404, "Forespørgslen findes ikke længere")
    await _connect(db, user, o)
    return await _all(db, user)


@router.post("/{cid}/decline")
async def decline(cid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    r = await db.scalar(select(UserContact).where(UserContact.id == cid, C.to_me(user), UserContact.status == "invited"))
    if r:
        r.status, r.other_id = "declined", user.id
        await db.commit()
    return await _all(db, user)


@router.delete("/people/{uid}", summary="Vær ikke længere forbundet. Fælles projekter ændres ikke.")
async def remove(uid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await db.execute(delete(UserContact).where(UserContact.status == "active", or_((UserContact.user_id == user.id) & (UserContact.other_id == uid),
                                                                                 (UserContact.user_id == uid) & (UserContact.other_id == user.id))))
    await db.commit()
    return await _all(db, user)


@router.delete("/{cid}", summary="Fortryd en forespørgsel, jeg har sendt")
async def cancel(cid: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await db.execute(delete(UserContact).where(UserContact.id == cid, UserContact.user_id == user.id, UserContact.status != "active"))
    await db.commit()
    return await _all(db, user)
