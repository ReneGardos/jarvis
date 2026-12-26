"""Indbakken: kommentarer på virksomhedens egne opslag på Facebook, Instagram og LinkedIn, samlet ét sted.

* Kommentarer er fremmed tekst. De vises som tekst, og en medarbejder, der læser dem, bliver mærket (`tainted`).
* En medarbejder kan foreslå et svar, men aldrig sende det. Et svar går kun ud, når brugeren selv trykker Send.
* Hvert svar reserveres i databasen, før det sendes, så to tryk ikke giver to svar. Er udfaldet uvist, prøves der ikke igen.
* LinkedIn giver kun adgang til virksomhedssider, oplyser ikke navnet på den, der skriver, og kan ikke skjule kommentarer.
"""
from __future__ import annotations

import asyncio
import re
from datetime import datetime, timezone
from urllib.parse import quote

from sqlalchemy import func, select, update

from app.infra import runtime as R
from app.infra.engines import social as SO
from app.marketing import accounts as A
from app.marketing import policy as POL
from app.marketing.core import now
from app.marketing.models import MkComment

STATUS = {"new": "Ny", "sending": "Sendes", "replied": "Besvaret", "hidden": "Skjult", "done": "Klaret", "uncertain": "Uvist: tjek platformen"}
MAX_REPLY = {"facebook": 8000, "instagram": 1000, "linkedin": 1250}
ME = {"facebook": "page_id", "instagram": "ig_user_id", "linkedin": "author_urn"}
LI = "https://api.linkedin.com/rest"
_COMMENT = re.compile(r"urn:li:comment:\((urn:li:\w+:\d+),\d+\)")


def public(c: MkComment) -> dict:
    return {k: getattr(c, k) for k in ("id", "platform", "post_text", "url", "author", "text", "at", "status", "suggestion", "reply", "replied_at", "error")} | {
        "status_name": STATUS.get(c.status, c.status)}


def rows_of(platform: str, j: dict, me: str) -> list[dict]:
    """Platformens svar → kommentarer fra andre end virksomheden selv. Ren funktion."""
    out = []
    for p in j.get("data") or []:
        for c in (p.get("comments") or {}).get("data") or []:
            who = c.get("from") or {}
            if not c.get("id") or str(who.get("id") or "") == str(me):
                continue
            out.append({"external_id": str(c["id"]), "post_text": str(p.get("message") or p.get("caption") or "")[:300], "url": str(p.get("permalink_url") or p.get("permalink") or ""),
                        "author": str(who.get("name") or who.get("username") or c.get("username") or "")[:160], "text": str(c.get("message") or c.get("text") or "")[:4000],
                        "at": c.get("created_time") or c.get("timestamp"), "hidden": bool(c.get("is_hidden") or c.get("hidden"))})
    return out


def _at(v) -> datetime | None:
    try:
        return datetime.fromisoformat(str(v).replace("+0000", "+00:00").replace("Z", "+00:00"))
    except ValueError:
        return None


def linkedin_rows(posts: list[tuple[dict, list[dict]]], me: str) -> dict:
    """LinkedIns opslag og kommentarer → samme form som Metas, så resten af indbakken er ens. Ren funktion."""
    out = []
    for p, comments in posts:
        rows = []
        for c in comments:
            actor, ms = str(c.get("actor") or ""), (c.get("created") or {}).get("time")
            urn = str(c.get("commentUrn") or "")
            if not _COMMENT.fullmatch(urn) or not ms:
                continue
            who = "En virksomhed på LinkedIn" if ":organization:" in actor or ":company:" in actor else "Et medlem på LinkedIn"
            rows.append({"id": urn, "from": {"id": actor, "name": who}, "message": (c.get("message") or {}).get("text"),
                         "created_time": datetime.fromtimestamp(int(ms) / 1000, timezone.utc).isoformat()})
        text = re.sub(r"\\(.)", r"\1", str(p.get("commentary") or ""))
        out.append({"message": text, "permalink_url": f"https://www.linkedin.com/feed/update/{p['id']}/", "comments": {"data": rows}})
    return {"data": out}


async def _fetch_linkedin(acc: dict) -> dict:
    async def get(path: str, **h) -> list[dict]:
        r = await SO._http("GET", f"{LI}/{path}", token=acc["token"], headers={**SO.LINKEDIN_HEADERS, **h})
        if r.status_code == 404:
            return []                                                    # opslaget er slettet i mellemtiden
        if r.status_code >= 300:
            raise R.AuthError(f"LinkedIn svarede {r.status_code}. Brug knappen til LinkedIn-kommentarer under Forbind konti, så siden får lov til at læse dem. {r.text[:160]}")
        return r.json().get("elements") or []
    me = quote(acc["author_urn"], safe="")
    posts = [p for p in await get(f"posts?author={me}&q=author&count=20&sortBy=LAST_MODIFIED", **{"X-RestLi-Method": "FINDER"}) if p.get("id")]
    found = await asyncio.gather(*(get(f"socialActions/{quote(p['id'], safe='')}/comments?count=50") for p in posts))
    return linkedin_rows(list(zip(posts, found, strict=True)), acc["author_urn"])


async def _fetch(platform: str, acc: dict) -> dict:
    if platform == "linkedin":
        return await _fetch_linkedin(acc)
    if platform == "facebook":
        path, fields = f"{acc['page_id']}/published_posts", "id,message,permalink_url,comments.limit(50).order(reverse_chronological){id,message,from,created_time,is_hidden}"
    else:
        path, fields = f"{acc['ig_user_id']}/media", "id,caption,permalink,comments.limit(50){id,text,username,from,timestamp,hidden}"
    r = await SO._http("GET", f"{SO.GRAPH}/{path}", params={"fields": fields, "limit": 20, "access_token": acc["token"]})
    if r.status_code >= 300:
        raise R.AuthError(f"{A.SPECS[platform].name} svarede {r.status_code}. Log ind igen under Forbind konti, så kontoen får lov til at læse kommentarer. {r.text[:160]}")
    return r.json()


async def sync(db) -> dict:
    """Hent nye kommentarer. Én platform, der fejler, stopper ikke de andre."""
    out = {"new": 0, "errors": [], "platforms": []}
    for platform in ME:
        try:
            acc = await A.load(db, platform)
        except R.AuthError:
            continue                                                     # ikke forbundet: ikke en fejl
        if platform == "linkedin" and (":organization:" not in acc["author_urn"] or (acc.get("expires_at") and not acc.get("comments"))):
            continue                                                     # en profil, eller et login uden ret til kommentarer
        out["platforms"].append(platform)
        try:
            found = rows_of(platform, await _fetch(platform, acc), acc[ME[platform]])
        except R.TaskError as e:
            out["errors"].append(str(e))
            continue
        have = {c.external_id: c for c in (await db.scalars(select(MkComment).where(MkComment.platform == platform, MkComment.external_id.in_([f["external_id"] for f in found])))).all()}
        for f in found:
            c = have.get(f["external_id"])
            if c is None:
                db.add(MkComment(platform=platform, external_id=f["external_id"], post_text=f["post_text"], url=f["url"][:500] if f["url"].startswith("https://") else "",
                                 author=f["author"], text=f["text"], at=_at(f["at"]) or now(), status="hidden" if f["hidden"] else "new"))
                out["new"] += not f["hidden"]
            else:
                c.text = f["text"]
    await db.commit()
    return out


async def unread(db) -> int:
    return await db.scalar(select(func.count()).select_from(MkComment).where(MkComment.status == "new")) or 0


async def _get(db, cid: int) -> MkComment:
    c = await db.get(MkComment, cid)
    if c is None:
        raise LookupError("Kommentaren findes ikke")
    return c


async def suggest(db, cid: int, text: str, by: str) -> MkComment:
    c = await _get(db, cid)
    if c.status != "new":
        raise ValueError("Kommentaren er allerede behandlet")
    text = text.strip()
    if not text or len(text) > MAX_REPLY[c.platform]:
        raise ValueError(f"Svaret skal være på 1-{MAX_REPLY[c.platform]} tegn")
    c.suggestion, c.suggested_by = text, by
    await db.commit()
    return c


async def _send(c: MkComment, acc: dict, text: str):
    if c.platform == "linkedin":
        return await SO._http("POST", f"{LI}/socialActions/{quote(c.external_id, safe='')}/comments", token=acc["token"], headers=SO.LINKEDIN_HEADERS,
                              json={"actor": acc["author_urn"], "object": _COMMENT.fullmatch(c.external_id).group(1), "parentComment": c.external_id, "message": {"text": text}})
    edge = "comments" if c.platform == "facebook" else "replies"
    return await SO._http("POST", f"{SO.GRAPH}/{c.external_id}/{edge}", data={"message": text, "access_token": acc["token"]})


async def reply(db, user_id: int, cid: int, text: str) -> MkComment:
    """Brugerens eget tryk på Send."""
    from app.services.audit import audit
    c = await _get(db, cid)
    b = await POL.ensure_running(db, user_id, c.business_id)
    text = (text or "").strip()
    if not text or len(text) > MAX_REPLY[c.platform]:
        raise ValueError(f"Svaret skal være på 1-{MAX_REPLY[c.platform]} tegn")
    acc = await A.load(db, c.platform)
    taken = await db.execute(update(MkComment).where(MkComment.id == cid, MkComment.status.in_(("new", "done"))).values(status="sending", reply=text, error=""))
    await db.commit()
    if taken.rowcount != 1:
        raise ValueError("Kommentaren er allerede besvaret, eller svaret er ved at blive sendt")
    c = await db.get(MkComment, cid, populate_existing=True)
    err: Exception | None = None
    try:
        r = await _send(c, acc, text)
        if r.status_code >= 300:
            raise SO.publish_error(r.status_code, r.text, sent=True)
        c.status, c.replied_at, c.reply_id = "replied", now(), str(r.headers.get("x-restli-id") or r.json().get("id") or "")[:120]
    except R.TaskError as e:
        c.status, c.error, err = ("uncertain" if e.kind == "uncertain" else "new"), str(e)[:500], e
    except Exception as e:  # noqa: BLE001 – ukendt udfald: svaret kan være nået frem
        c.status, c.error, err = "uncertain", "Forbindelsen blev afbrudt. Tjek platformen, før du svarer igen.", e
    await db.commit()
    if err:
        raise ValueError(c.error)
    await audit(db, "user", "marketing.comment_reply", f"mk:{b.id} comment:{c.id}", "user", details={"platform": c.platform})
    return c


async def hide(db, user_id: int, cid: int, on: bool) -> MkComment:
    from app.services.audit import audit
    c = await _get(db, cid)
    if c.status in ("sending", "uncertain"):
        raise ValueError("Afklar først, om svaret nåede frem")
    if c.platform == "linkedin":
        raise ValueError("LinkedIn lader ikke andre programmer skjule kommentarer. Åbn opslaget, og gør det der.")
    acc = await A.load(db, c.platform)
    r = await SO._http("POST", f"{SO.GRAPH}/{c.external_id}", data={"is_hidden" if c.platform == "facebook" else "hide": "true" if on else "false", "access_token": acc["token"]})
    if r.status_code >= 300:
        raise R.PermanentError(f"{A.SPECS[c.platform].name} svarede {r.status_code}: {r.text[:200]}")
    c.status = "hidden" if on else ("replied" if c.reply_id else "new")
    await db.commit()
    await audit(db, "user", "marketing.comment_hide", f"mk:{c.business_id} comment:{c.id}", "user", details={"on": on})
    return c


async def done(db, cid: int, on: bool) -> MkComment:
    """Klaret uden svar, eller læg tilbage. Et uvist svar afklares også her."""
    c = await _get(db, cid)
    if c.status in ("sending", "hidden"):
        raise ValueError("Det kan ikke ændres lige nu")
    c.status = "done" if on else ("replied" if c.reply_id else "new")
    await db.commit()
    return c
