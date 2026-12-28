"""Webstudie-links: ejeren lægger et projekt på et link med ét tryk; alle med linket kan se det. Se app/services/weblinks.py."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_role
from app.api.routes.siteforms import _base
from app.db.models import Setting, User
from app.db.session import SessionLocal, get_db
from app.services import weblinks as wl
from app.services.audit import audit
from app.services.siteforms import utcnow

router = APIRouter(prefix="/api/weblinks", tags=["weblinks"])
public_router = APIRouter(prefix="/s", tags=["weblinks"], include_in_schema=False)
owner = require_role("super_admin")


class SiteIn(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    files: dict[str, str] = Field(min_length=1)


def _out(slug: str, value: dict, request: Request) -> dict:
    return {"slug": slug, "name": value.get("name") or "", "url": f"{_base(request)}/s/{slug}/", "updated": value.get("updated") or "", "size": value.get("size") or 0}


async def _meta(db: AsyncSession, slug: str, uid: int) -> Setting:
    row = await db.scalar(select(Setting).where(Setting.key == wl.META + slug).with_for_update()) if wl.valid_slug(slug) else None
    if not row or row.value.get("user_id") != uid:
        raise HTTPException(404, "Linket findes ikke")
    return row


def _checked(body: SiteIn) -> dict[str, str]:
    try:
        return wl.check_files(body.files)
    except wl.BadSite as e:
        raise HTTPException(400, str(e)) from e


@router.get("")
async def list_links(request: Request, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    rows = (await db.scalars(select(Setting).where(Setting.key.startswith(wl.META)))).all()
    return {"links": [_out(r.key[len(wl.META):], r.value, request) for r in rows if r.value.get("user_id") == user.id]}


@router.post("")
async def create_link(body: SiteIn, request: Request, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    files = _checked(body)
    keys = set((await db.scalars(select(Setting.key).where(Setting.key.startswith(wl.META)))).all())
    if len(keys) >= wl.MAX_LINKS:
        raise HTTPException(400, f"Der kan højst være {wl.MAX_LINKS} links. Luk et, du ikke bruger.")
    slug = wl.slugify(body.name)
    while wl.META + slug in keys:
        slug = wl.with_tail(wl.slugify(body.name))
    meta = {"user_id": user.id, "name": body.name.strip(), "updated": utcnow().isoformat(), "size": sum(len(v) for v in files.values())}
    db.add(Setting(key=wl.META + slug, value=meta))
    db.add(Setting(key=wl.FILES + slug, value={"files": files}))
    await audit(db, user.email, "weblink.create", slug, commit=False, user_id=user.id)
    await db.commit()
    return _out(slug, meta, request)


@router.put("/{slug}")
async def update_link(slug: str, body: SiteIn, request: Request, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    files = _checked(body)
    row = await _meta(db, slug, user.id)
    row.value = {**row.value, "name": body.name.strip(), "updated": utcnow().isoformat(), "size": sum(len(v) for v in files.values())}
    data = await db.get(Setting, wl.FILES + slug)
    if data:
        data.value = {"files": files}
    else:
        db.add(Setting(key=wl.FILES + slug, value={"files": files}))
    await db.commit()
    return _out(slug, row.value, request)


@router.delete("/{slug}")
async def delete_link(slug: str, user: User = Depends(owner), db: AsyncSession = Depends(get_db)):
    await db.delete(await _meta(db, slug, user.id))
    data = await db.get(Setting, wl.FILES + slug)
    if data:
        await db.delete(data)
    await audit(db, user.email, "weblink.delete", slug, commit=False, user_id=user.id)
    await db.commit()
    return {"ok": True}


# ---------------- Offentlig: vis siden ----------------
_HEAD = {"Content-Security-Policy": wl.SANDBOX, "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=30", "X-Robots-Tag": "noindex"}


@public_router.get("/{slug}")
async def no_slash(slug: str):
    return RedirectResponse(f"/s/{slug}/" if wl.valid_slug(slug) else "/", 307, headers=_HEAD)


@public_router.get("/{slug}/{path:path}")
async def show(slug: str, path: str = ""):
    if wl.valid_slug(slug) and len(path) <= 200:
        async with SessionLocal() as db:
            for p in wl.candidates(path):
                text = await db.scalar(select(Setting.value[("files", p)].as_string()).where(Setting.key == wl.FILES + slug))
                if text is not None:
                    body, kind = wl.render(p, text)
                    return Response(body, media_type=kind, headers=_HEAD)
    return HTMLResponse('<!doctype html><html lang="da"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Siden findes ikke</title>'
                        '<body style="font:20px/1.5 system-ui;display:grid;place-items:center;min-height:90vh;text-align:center"><p>Siden findes ikke, eller også er linket lukket.</p>', 404, headers=_HEAD)
