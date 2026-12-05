"""n8n-workflows: gem webhooks (krypteret) og start dem."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import current_user
from app.db.models import User
from app.db.session import SessionLocal
from app.db.tenant import system_session
from app.services import n8n

router = APIRouter(prefix="/api/n8n", tags=["n8n"], dependencies=[Depends(current_user)])


class Workflows(BaseModel):
    workflows: list[dict] = Field(default_factory=list, max_length=20)
    keep_existing_urls: bool = True       # tom/maskeret url = behold den gemte


class RunIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    data: dict = Field(default_factory=dict)


@router.get("/workflows")
async def list_workflows(user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        return n8n.public(await n8n.load(db, user.id))


@router.put("/workflows")
async def put_workflows(body: Workflows, user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        old = {i["name"].lower(): i["url"] for i in await n8n.load(db, user.id)}
        items = []
        for w in body.workflows:
            url = str(w.get("url", "")).strip()
            if body.keep_existing_urls and ("…" in url or not url):
                url = old.get(str(w.get("name", "")).strip().lower(), "")
            items.append({**w, "url": url})
        try:
            return n8n.public(await n8n.save(db, user.id, items))
        except ValueError as e:
            raise HTTPException(400, str(e)) from e


@router.post("/run")
async def run_workflow(body: RunIn, user: User = Depends(current_user)):
    async with system_session(SessionLocal) as db:
        item = n8n.find(await n8n.load(db, user.id), body.name)
    if not item:
        raise HTTPException(404, f"Intet workflow hedder '{body.name}'")
    try:
        return await n8n.run(item, body.data)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(502, f"n8n svarede ikke: {type(e).__name__}") from e
