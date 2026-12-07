from __future__ import annotations

from datetime import datetime, timezone

import jwt
from fastapi import Depends, HTTPException, Request, WebSocket, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.security import decode_token
from app.db.models import AuthSession, User
from app.db.session import get_db
from app.db.tenant import set_tenant

bearer = HTTPBearer(auto_error=False)


async def _user_from_token(token: str, db: AsyncSession) -> User:
    try:
        data = decode_token(token, get_settings().jwt_secret)
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Ugyldigt eller udløbet login")
    sess = await db.get(AuthSession, data.session_id)
    if not sess or sess.revoked or sess.expires_at < datetime.now(timezone.utc):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sessionen er afsluttet")
    user = await db.get(User, data.user_id)
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Bruger findes ikke")
    if (user.status or "active") != "active":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Kontoen er ikke aktiv" if user.status == "suspended" else "Kontoen afventer godkendelse")
    # Fra nu af ser sessionen kun denne brugers data (app/db/tenant.py). FastAPI genbruger samme session
    # i hele requesten, så endpoints der beder om get_db, får den afgrænsede session.
    set_tenant(db, user.id)
    return user


async def current_user(request: Request, creds: HTTPAuthorizationCredentials | None = Depends(bearer),
                       db: AsyncSession = Depends(get_db)) -> User:
    token = creds.credentials if creds else request.cookies.get("jarvis_token")
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Login påkrævet")
    return await _user_from_token(token, db)


async def ws_user(ws: WebSocket, db: AsyncSession) -> User:
    token = ws.query_params.get("token") or ws.cookies.get("jarvis_token")
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Login påkrævet")
    return await _user_from_token(token, db)


def client_ip(request: Request) -> str:
    return request.client.host if request.client else ""


ROLE_RANK = {"restricted": 0, "user": 1, "org_admin": 2, "super_admin": 3}


def require_role(minimum: str):
    """Dependency: kræver mindst den givne rolle."""
    async def dep(user: User = Depends(current_user)) -> User:
        if ROLE_RANK.get(user.role or "user", 0) < ROLE_RANK[minimum]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Du har ikke adgang til dette")
        return user
    return dep


def require_feature(key: str):
    """Dependency: brugeren skal have fået funktionen af ejeren (Konto → Brugere → Adgang)."""
    from app.services.accounts import FEATURES, has_feature

    async def dep(user: User = Depends(current_user)) -> User:
        if not has_feature(user.role or "user", getattr(user, "features", None), key):
            raise HTTPException(status.HTTP_403_FORBIDDEN, f"Du har ikke adgang til {FEATURES[key].lower()}. Spørg ejeren.")
        return user
    return dep
