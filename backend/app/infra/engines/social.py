"""ENGINE FOUR – Social Media Engine: drafts → approval → publishing through official APIs only.

Default policy (spec §7): generating content, drafts and schedule proposals are automatic; *publishing* is HIGH risk
and needs the user's yes, unless the user explicitly trusts a platform (per platform, revocable).

Duplicate protection: one SocialPublication per (post, platform) – a unique constraint in the database. A request that
may have reached the platform (timeout, 5xx after sending) becomes `uncertain` and is never retried automatically.
Failed publishing keeps the draft.

Platform facts were checked against the platforms' own developer docs in December 2026 (docs/SOCIAL_ENGINE.md has
the table and links). The `limits` text below is what the dashboard shows – it is never hidden.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone

from app.infra import runtime as R
from app.infra.registry import TaskContext, handler

GRAPH = "https://graph.facebook.com/v25.0"
LINKEDIN_VERSION = "202605"             # LinkedIn stopper en version efter et år


@dataclass(frozen=True)
class Platform:
    key: str
    name: str
    text: bool
    image: bool
    video: bool
    needs_public_media_url: bool
    max_chars: int
    auth: str                 # "google" (existing Google login) or "token" (token from the platform's developer tools)
    fields: tuple[str, ...]   # account fields the adapter needs
    limits: str


PLATFORMS: dict[str, Platform] = {
    "facebook": Platform("facebook", "Facebook-side", True, True, False, True, 63206, "token", ("page_id",),
                         "Kun Facebook-sider (ikke private profiler). Side-token med pages_manage_posts. Andre end dig selv kræver Meta App Review."),
    "instagram": Platform("instagram", "Instagram", False, True, True, True, 2200, "token", ("ig_user_id",),
                          "Professionel konto (business/creator). Billede/video skal ligge på en offentlig adresse. "
                          "Meta begrænser antal API-opslag pr. døgn (se content_publishing_limit). Kun tekst er ikke muligt."),
    "linkedin": Platform("linkedin", "LinkedIn", True, True, False, False, 3000, "token", ("author_urn",),
                         "Produktet 'Share on LinkedIn' (w_member_social) på din egen LinkedIn-app. Denne version sender tekst, links og ét billede (PNG, JPEG eller WebP)."),
    "youtube": Platform("youtube", "YouTube", False, False, True, False, 5000, "google", (),
                        "YouTube Data API. Videoer fra ikke-verificerede API-projekter er låst til 'privat', indtil projektet er godkendt "
                        "(audit). Upload har sin egen daglige kvote."),
    "tiktok": Platform("tiktok", "TikTok", False, False, True, False, 2200, "token", (),
                       "Content Posting API (Direct Post). Før TikToks audit kan kun op til 5 brugere poste pr. døgn, og kun privat (SELF_ONLY)."),
    "pinterest": Platform("pinterest", "Pinterest", False, True, False, True, 500, "token", ("board_id",),
                          "API v5. Med 'Trial access' er pins kun synlige for dig; 'Standard access' kræver en demo-video til Pinterest."),
    "google_business": Platform("google_business", "Google Business Profile", True, True, False, True, 1500, "google", ("location",),
                                "Kræver at Google godkender dit Cloud-projekt til Business Profile API (ansøgning, svar inden for ca. 14 dage)."),
}

POST_STATUSES = ("draft", "awaiting_approval", "scheduled", "published", "partially_published", "failed")


# ------------------------------------------------------------------ pure helpers
def clean_platforms(raw) -> list[str]:
    if not isinstance(raw, list) or not raw:
        raise ValueError("Vælg mindst én platform")
    bad = [p for p in raw if p not in PLATFORMS]
    if bad:
        raise ValueError(f"Ukendt platform: {', '.join(map(str, bad))}")
    return sorted(set(raw))


def hashtags(text: str, extra: list[str] | None = None, limit: int = 8) -> list[str]:
    """HashtagGenerator (deterministic part): normalise, dedupe and cap. The LLM may suggest more words."""
    words = list(extra or []) + re.findall(r"#(\w+)", text or "")
    out, seen = [], set()
    for w in words:
        w = re.sub(r"[^\wæøåÆØÅ]", "", str(w).lstrip("#"))[:40]
        if w and w.lower() not in seen:
            seen.add(w.lower())
            out.append("#" + w)
    return out[:limit]


def caption_for(platform: str, text: str, tags: list[str]) -> str:
    """CaptionGenerator: fit the text to the platform's limit; tags only where they belong."""
    p = PLATFORMS[platform]
    tag_line = " ".join(tags) if platform in ("instagram", "tiktok", "linkedin", "facebook", "pinterest") else ""
    body = (text or "").strip()
    full = f"{body}\n\n{tag_line}".strip() if tag_line else body
    if len(full) <= p.max_chars:
        return full
    room = p.max_chars - (len(tag_line) + 3 if tag_line else 0) - 1
    return (body[:max(0, room)].rstrip() + "…" + (f"\n\n{tag_line}" if tag_line else ""))[:p.max_chars]


def check_media(platform: str, media: list[dict]) -> None:
    """Honest capability check before anything is sent."""
    p = PLATFORMS[platform]
    kinds = {m.get("kind") for m in media or []}
    if "video" in kinds and not p.video:
        raise R.Unsupported(f"{p.name} understøtter ikke video via API'et i denne version")
    if "image" in kinds and not p.image:
        raise R.Unsupported(f"{p.name} understøtter ikke billeder via API'et i denne version")
    if not kinds and not p.text:
        raise R.Unsupported(f"{p.name} kræver et billede eller en video – tekst alene kan ikke udgives der")
    if platform in ("youtube", "tiktok") and "video" not in kinds:
        raise R.Unsupported(f"{p.name} kræver en video")


def trusted(policy: dict, payload: dict) -> bool:
    """PublishingApprovalManager: auto-publish only for platforms the user explicitly trusted."""
    return payload.get("platform") in ((policy or {}).get("social_trusted") or [])


def suggest_times(n: int, now: datetime, *, hours: tuple[int, ...] = (8, 12, 19)) -> list[str]:
    """Schedule proposal: the next n slots at common engagement hours (local time, Europe/Copenhagen)."""
    from datetime import timedelta
    from zoneinfo import ZoneInfo
    tz = ZoneInfo("Europe/Copenhagen")
    t = now.astimezone(tz).replace(minute=0, second=0, microsecond=0)
    out = []
    while len(out) < n:
        t += timedelta(hours=1)
        if t.hour in hours:
            out.append(t.isoformat())
    return out


def publish_error(status: int, text: str, *, sent: bool) -> R.TaskError:
    """Map a platform error. If the request may have reached the platform, the result is UNCERTAIN (no retry)."""
    if status == 429:
        return R.TaskError(f"Platformen beder os vente (429) – prøver igen senere")
    kind = R.classify_http(status)
    if kind == "auth":
        return R.AuthError(f"Platformen afviste adgangen ({status}): {text[:200]}")
    if kind == "transient" and sent:
        return R.Uncertain(f"Platformen svarede {status}. Det er uvist, om opslaget blev udgivet – tjek platformen, før du prøver igen.")
    if kind == "transient":
        return R.TaskError(f"Platformen svarede {status} – prøver igen")
    return R.PermanentError(f"Platformen afviste opslaget ({status}): {text[:300]}")


# ------------------------------------------------------------------ accounts (stored encrypted with the other connections)
async def account(user_id: int, platform: str, business_id: int | None = None) -> dict:
    """The user's connection for a platform: {"token", ...fields}. Google platforms use the existing Google login.
    A post owned by a SUCCESS MARKETING business uses ONLY that business' own account – never the user's shared one."""
    if business_id:
        from app.marketing.accounts import for_business
        return await for_business(user_id, business_id, platform)
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    from app.services import connect as C
    kind = f"social_{platform}"
    async with system_session(SessionLocal) as db:
        conns = await C.load(db, user_id)
        conn = next((c for c in conns if c.get("kind") == kind), None)
        if not conn:
            raise R.AuthError(f"{PLATFORMS[platform].name} er ikke forbundet – forbind kontoen under Infrastruktur → Sociale medier")
        try:
            token = await C.fresh_token(db, user_id, conn)
        except ValueError as e:
            raise R.AuthError(f"Login til {PLATFORMS[platform].name} kunne ikke fornys: {e}") from e
    return {"token": token, **(conn.get("fields") or {})}


# ------------------------------------------------------------------ adapters (official APIs)
async def _http(method: str, url: str, *, token: str = "", headers: dict | None = None, **kw):
    import httpx
    h = {"Authorization": f"Bearer {token}"} if token else {}
    h.update(headers or {})
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(60.0, connect=10.0)) as c:
            return await c.request(method, url, headers=h, **kw)
    except httpx.ConnectError as e:                 # never reached the platform → safe to retry
        raise R.TaskError(f"Kunne ikke nå platformen: {e}") from e
    except httpx.TimeoutException as e:            # may have reached it → uncertain
        raise R.Uncertain("Platformen svarede ikke i tide. Det er uvist, om opslaget blev udgivet – tjek platformen.") from e


async def _facebook(acc: dict, text: str, media: list[dict]) -> dict:
    page = acc["page_id"]
    img = next((m for m in media if m.get("kind") == "image"), None)
    if img:
        r = await _http("POST", f"{GRAPH}/{page}/photos", data={"url": img["url"], "caption": text, "access_token": acc["token"]})
    else:
        r = await _http("POST", f"{GRAPH}/{page}/feed", data={"message": text, "access_token": acc["token"]})
    if r.status_code >= 300:
        raise publish_error(r.status_code, r.text, sent=True)
    j = r.json()
    pid = j.get("post_id") or j.get("id", "")
    return {"external_id": pid, "url": f"https://www.facebook.com/{pid}" if pid else ""}


async def _instagram(acc: dict, text: str, media: list[dict]) -> dict:
    import asyncio
    ig = acc["ig_user_id"]
    m = media[0]
    body = {"caption": text, "access_token": acc["token"]}
    if m.get("kind") == "video":
        body.update(media_type="REELS", video_url=m["url"])
    else:
        body["image_url"] = m["url"]
    r = await _http("POST", f"{GRAPH}/{ig}/media", data=body)
    if r.status_code >= 300:
        raise publish_error(r.status_code, r.text, sent=False)        # container only – nothing published yet
    cid = r.json().get("id")
    for _ in range(30):                                              # wait for the container to be processed
        s = await _http("GET", f"{GRAPH}/{cid}", params={"fields": "status_code", "access_token": acc["token"]})
        code = (s.json() or {}).get("status_code") if s.status_code < 300 else "ERROR"
        if code == "FINISHED":
            break
        if code in ("ERROR", "EXPIRED"):
            raise R.PermanentError(f"Instagram kunne ikke behandle mediet ({code})")
        await asyncio.sleep(5)
    r = await _http("POST", f"{GRAPH}/{ig}/media_publish", data={"creation_id": cid, "access_token": acc["token"]})
    if r.status_code >= 300:
        raise publish_error(r.status_code, r.text, sent=True)
    return {"external_id": r.json().get("id", ""), "url": ""}


LINKEDIN_HEADERS = {"LinkedIn-Version": LINKEDIN_VERSION, "X-Restli-Protocol-Version": "2.0.0"}


def linkedin_text(text: str) -> str:
    """LinkedIn klipper et opslag over ved parenteser og andre tegn, der ikke er skrevet med \\ foran. Hashtags får lov at virke. Ren funktion."""
    return re.sub(r"[\\|{}@\[\]()<>*_~]|#(?!\w)", lambda m: "\\" + m.group(0), text or "")


def linkedin_picture(raw: bytes) -> tuple[bytes, str]:
    """LinkedIn tager kun JPEG og PNG (og GIF). Andre formater laves om til JPEG. Ren funktion."""
    import io

    from PIL import Image
    if raw.startswith(b"\x89PNG"):
        return raw, "image/png"
    if raw.startswith(b"\xff\xd8\xff"):
        return raw, "image/jpeg"
    try:
        out = io.BytesIO()
        Image.open(io.BytesIO(raw)).convert("RGB").save(out, "JPEG", quality=92)
    except Exception as e:  # noqa: BLE001 – ukendt format, beskadiget eller urimeligt stort
        raise R.PermanentError("Billedet kunne ikke læses. Brug PNG, JPEG eller WebP.") from e
    return out.getvalue(), "image/jpeg"


async def linkedin_image(token: str, owner: str, m: dict) -> str:
    """Læg billedet hos LinkedIn. → urn:li:image:… Intet er udgivet endnu, så en fejl her må gerne prøves igen."""
    from pathlib import Path

    from app.core.netsafe import assert_public_url
    try:
        if m.get("path"):
            raw = Path(m["path"]).read_bytes()
        else:
            await assert_public_url(m["url"], schemes=("https",))
            r = await _http("GET", m["url"])
            if r.status_code >= 300:
                raise R.PermanentError(f"Billedet kunne ikke hentes ({r.status_code})")
            raw = r.content
        if len(raw) > 20_000_000:
            raise R.PermanentError("Billedet fylder mere end 20 MB")
        data, mime = linkedin_picture(raw)
        r = await _http("POST", "https://api.linkedin.com/rest/images?action=initializeUpload", token=token, headers=LINKEDIN_HEADERS,
                        json={"initializeUploadRequest": {"owner": owner}})
        if r.status_code >= 300:
            raise publish_error(r.status_code, r.text, sent=False)
        v = r.json()["value"]
        r = await _http("PUT", v["uploadUrl"], token=token, content=data, headers={"Content-Type": mime})
        if r.status_code >= 300:
            raise publish_error(r.status_code, r.text, sent=False)
        return v["image"]
    except R.Uncertain as e:
        raise R.TaskError("LinkedIn svarede ikke, da billedet blev sendt. Intet er udgivet.") from e
    except (PermissionError, OSError, KeyError) as e:
        raise R.PermanentError(f"Billedet kunne ikke sendes til LinkedIn: {e}") from e


async def _link_card(text: str) -> dict | None:
    """LinkedIn henter ikke selv titlen på et link. Den læses fra siden, så opslaget får et rigtigt kort. Kan den ikke læses, står linket bare i teksten."""
    from app.services.seo import analyze_html, fetch_html
    m = re.search(r"https://[^\s<>\"')\]]+", text)
    if not m:
        return None
    url = m.group(0).rstrip(".,!?:;")
    try:
        page, _, info = await fetch_html(url)
        facts = analyze_html(page, url).facts
    except Exception:  # noqa: BLE001 – kortet er pynt; opslaget skal ud alligevel
        return None
    if info["status"] >= 300 or not facts["title"]:
        return None
    return {"source": url, "title": facts["title"][:400], **({"description": facts["description"][:4000]} if facts["description"] else {})}


async def _linkedin(acc: dict, text: str, media: list[dict]) -> dict:
    img = next((m for m in media if m.get("kind") == "image"), None)
    if img:
        content = {"media": {"id": await linkedin_image(acc["token"], acc["author_urn"], img)}}
    else:
        content = {"article": card} if (card := await _link_card(text)) else None
    body = {"author": acc["author_urn"], "commentary": linkedin_text(text), **({"content": content} if content else {}), "visibility": "PUBLIC",
            "distribution": {"feedDistribution": "MAIN_FEED", "targetEntities": [], "thirdPartyDistributionChannels": []},
            "lifecycleState": "PUBLISHED", "isReshareDisabledByAuthor": False}
    r = await _http("POST", "https://api.linkedin.com/rest/posts", token=acc["token"], json=body,
                    headers=LINKEDIN_HEADERS)
    if r.status_code >= 300:
        raise publish_error(r.status_code, r.text, sent=True)
    urn = r.headers.get("x-restli-id", "")
    return {"external_id": urn, "url": f"https://www.linkedin.com/feed/update/{urn}/" if urn else ""}


async def _youtube(acc: dict, text: str, media: list[dict], title: str = "", privacy: str = "private") -> dict:
    from pathlib import Path
    v = next(m for m in media if m.get("kind") == "video")
    path = Path(v["path"])
    meta = {"snippet": {"title": (title or text.split("\n")[0] or "Video")[:100], "description": text[:5000]},
            "status": {"privacyStatus": privacy if privacy in ("private", "unlisted", "public") else "private",
                       "selfDeclaredMadeForKids": False}}
    r = await _http("POST", "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
                    token=acc["token"], json=meta, headers={"X-Upload-Content-Type": "video/*", "X-Upload-Content-Length": str(path.stat().st_size)})
    if r.status_code >= 300:
        raise publish_error(r.status_code, r.text, sent=False)
    up = r.headers.get("location")
    r = await _http("PUT", up, content=path.read_bytes(), headers={"Content-Type": "video/*"})
    if r.status_code >= 300:
        raise publish_error(r.status_code, r.text, sent=True)
    vid = r.json().get("id", "")
    return {"external_id": vid, "url": f"https://youtu.be/{vid}" if vid else "", "privacy": meta["status"]["privacyStatus"]}


async def _tiktok(acc: dict, text: str, media: list[dict]) -> dict:
    from pathlib import Path
    v = next(m for m in media if m.get("kind") == "video")
    data = Path(v["path"]).read_bytes()
    if len(data) > 64 * 1024 * 1024:
        raise R.Unsupported("Videoen er over 64 MB – denne version uploader i ét stykke")
    info = await _http("POST", "https://open.tiktokapis.com/v2/post/publish/creator_info/query/", token=acc["token"],
                       headers={"Content-Type": "application/json; charset=UTF-8"})
    if info.status_code >= 300:
        raise publish_error(info.status_code, info.text, sent=False)
    opts = ((info.json() or {}).get("data") or {}).get("privacy_level_options") or ["SELF_ONLY"]
    privacy = "SELF_ONLY" if "SELF_ONLY" in opts else opts[0]
    body = {"post_info": {"title": text[:2200], "privacy_level": privacy, "disable_comment": False},
            "source_info": {"source": "FILE_UPLOAD", "video_size": len(data), "chunk_size": len(data), "total_chunk_count": 1}}
    r = await _http("POST", "https://open.tiktokapis.com/v2/post/publish/video/init/", token=acc["token"], json=body,
                    headers={"Content-Type": "application/json; charset=UTF-8"})
    if r.status_code >= 300:
        raise publish_error(r.status_code, r.text, sent=False)
    d = (r.json() or {}).get("data") or {}
    up = await _http("PUT", d["upload_url"], content=data, headers={"Content-Type": "video/mp4",
                                                                    "Content-Range": f"bytes 0-{len(data) - 1}/{len(data)}"})
    if up.status_code >= 300:
        raise publish_error(up.status_code, up.text, sent=True)
    return {"external_id": d.get("publish_id", ""), "url": "", "privacy": privacy}


async def _pinterest(acc: dict, text: str, media: list[dict], title: str = "", link: str = "") -> dict:
    img = next(m for m in media if m.get("kind") == "image")
    body = {"board_id": acc["board_id"], "title": (title or text)[:100], "description": text[:500],
            "media_source": {"source_type": "image_url", "url": img["url"]}}
    if link:
        body["link"] = link
    r = await _http("POST", "https://api.pinterest.com/v5/pins", token=acc["token"], json=body)
    if r.status_code >= 300:
        raise publish_error(r.status_code, r.text, sent=True)
    pid = r.json().get("id", "")
    return {"external_id": pid, "url": f"https://www.pinterest.com/pin/{pid}/" if pid else ""}


async def _google_business(acc: dict, text: str, media: list[dict]) -> dict:
    body = {"languageCode": "da", "summary": text[:1500], "topicType": "STANDARD"}
    img = next((m for m in media if m.get("kind") == "image"), None)
    if img:
        body["media"] = [{"mediaFormat": "PHOTO", "sourceUrl": img["url"]}]
    r = await _http("POST", f"https://mybusiness.googleapis.com/v4/{acc['location']}/localPosts", token=acc["token"], json=body)
    if r.status_code >= 300:
        raise publish_error(r.status_code, r.text, sent=True)
    j = r.json()
    return {"external_id": j.get("name", ""), "url": j.get("searchUrl", "")}


ADAPTERS = {"facebook": _facebook, "instagram": _instagram, "linkedin": _linkedin, "youtube": _youtube, "tiktok": _tiktok,
            "pinterest": _pinterest, "google_business": _google_business}


# ------------------------------------------------------------------ handlers
def _v_publish(p: dict) -> dict:
    if p.get("platform") not in PLATFORMS:
        raise R.PermanentError("Ukendt platform")
    return {"post_id": int(p.get("post_id") or 0), "platform": p["platform"]}


@handler("social.publish", worker="social", risk=R.HIGH, description="Udgiv opslag", validate=_v_publish, timeout_s=600,
         max_attempts=3, trusted=trusted)
async def publish(ctx: TaskContext) -> dict:
    """Publish one post on one platform. A post owned by a business passes the emergency stop first, and its content follows along."""
    from app.db.models import SocialPost
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    async with user_session(SessionLocal, ctx.user_id) as db:
        post = await db.get(SocialPost, ctx.payload["post_id"])
        business_id = post.mk_business_id if post else None
    if not business_id:
        return await _publish(ctx, None)
    from app.marketing.content import on_failure, on_publication
    from app.marketing.tasks import live
    try:
        await live(ctx.user_id, business_id)
        res = await _publish(ctx, business_id)
    except R.TaskError as e:
        await on_failure(ctx.user_id, ctx.payload["post_id"], e, last=e.permanent or ctx.attempt >= 3)
        raise
    await on_publication(ctx.user_id, ctx.payload["post_id"])
    return res


async def _publish(ctx: TaskContext, business_id: int | None) -> dict:
    from sqlalchemy import select

    from app.db.models import SocialPost, SocialPublication
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    pid, platform = ctx.payload["post_id"], ctx.payload["platform"]
    async with user_session(SessionLocal, ctx.user_id) as db:
        post = await db.get(SocialPost, pid)
        if not post:
            raise R.PermanentError("Opslaget findes ikke længere")
        pub = await db.scalar(select(SocialPublication).where(SocialPublication.post_id == pid, SocialPublication.platform == platform))
        if pub and pub.status == "published":
            return {"already_published": True, "external_id": pub.external_id, "url": pub.url}
        if pub and pub.status in ("publishing", "uncertain"):      # a crash mid-request: we cannot know – never send twice
            raise R.Uncertain("Et tidligere forsøg kan allerede have udgivet opslaget – tjek platformen, før det sendes igen.")
        if not pub:
            pub = SocialPublication(post_id=pid, platform=platform, status="pending", task_id=ctx.task_id)
            db.add(pub)
            await db.flush()
        variant = (post.variants or {}).get(platform) or {}
        text = variant.get("text") or caption_for(platform, post.body, hashtags(post.body, variant.get("hashtags")))
        media = await resolve_media(ctx.user_id, list(post.media or []), PLATFORMS[platform].needs_public_media_url)
        check_media(platform, media)
        acc = await account(ctx.user_id, platform, *([business_id] if business_id else []))      # a missing login must fail before the post is marked as being sent
        pub.status, pub.task_id = "publishing", ctx.task_id
        await db.commit()
        pub_id, title = pub.id, variant.get("title") or post.title
    try:
        fn = ADAPTERS[platform]
        if platform in ("youtube", "pinterest"):
            res = await fn(acc, text, media, title=title)
        else:
            res = await fn(acc, text, media)
    except R.TaskError as e:
        status = "uncertain" if e.kind == "uncertain" else ("pending" if not e.permanent else "failed")
        await _mark(ctx.user_id, pub_id, status, error=str(e))
        raise
    await _mark(ctx.user_id, pub_id, "published", external_id=res.get("external_id", ""), url=res.get("url", ""))
    return {"platform": platform, **res}


async def _mark(user_id: int, pub_id: int, status: str, **fields) -> None:
    from sqlalchemy import select

    from app.db.models import SocialPost, SocialPublication
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    async with user_session(SessionLocal, user_id) as db:
        pub = await db.get(SocialPublication, pub_id)
        pub.status = status
        for k, v in fields.items():
            setattr(pub, k, str(v)[:2000] if k == "error" else v)
        if status == "published":
            pub.published_at, pub.error = datetime.now(timezone.utc), ""
        post = await db.get(SocialPost, pub.post_id)
        pubs = (await db.scalars(select(SocialPublication).where(SocialPublication.post_id == post.id))).all()
        states = {p.status for p in pubs}
        done = {p.platform for p in pubs if p.status == "published"}
        if done >= set(post.platforms or []):
            post.status = "published"
        elif done:
            post.status = "partially_published"
        elif states & {"failed", "uncertain"}:
            post.status = "failed"          # the draft itself (text, media) is kept untouched
        await db.commit()


async def resolve_media(user_id: int, media: list[dict], need_public: bool) -> list[dict]:
    """MediaAttachmentManager: asset references → local path + (if the platform fetches media itself) a signed public URL."""
    from app.db.models import MediaProject
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.infra.engines.media import public_url
    out = []
    async with user_session(SessionLocal, user_id) as db:
        for m in media[:10]:
            if m.get("url", "").startswith("https://"):
                out.append({"kind": m.get("kind", "image"), "url": m["url"]})
                continue
            proj = await db.get(MediaProject, int(m.get("project_id") or 0))
            if not proj or not (proj.output or {}).get("path"):
                raise R.PermanentError("Medieprojektet er ikke færdigt endnu")
            path, kind = proj.output["path"], "video" if proj.kind == "video" else "image"
            item = {"kind": kind, "path": path}
            if need_public:
                url = public_url(user_id, path)
                if not url:
                    raise R.Unsupported("Platformen henter selv billedet/videoen fra en offentlig adresse. Sæt PUBLIC_API_URL "
                                        "(fx din Mac bag Caddy/HTTPS), eller brug en https-adresse til mediet.")
                item["url"] = url
            out.append(item)
    return out


def _v_generate(p: dict) -> dict:
    topic = str(p.get("topic") or "").strip()
    if len(topic) < 3:
        raise R.PermanentError("Skriv hvad opslaget skal handle om")
    return {"topic": topic[:1000], "platforms": clean_platforms(p.get("platforms") or ["facebook", "instagram", "linkedin"]),
            "profile": str(p.get("profile") or "")[:120], "tone": str(p.get("tone") or "venlig og professionel")[:80],
            "count": max(1, min(5, int(p.get("count") or 1)))}


GEN_PROMPT = """Du skriver opslag til sociale medier for {profile}. Emne: {topic}. Tone: {tone}. Sprog: dansk.
Svar KUN med JSON: {{"posts": [{{"title": "kort titel", "body": "grundtekst", "image_concept": "beskrivelse af et billede",
"variants": {{{platform_keys}}}}}]}}. Lav {count} forslag. Hver variant: {{"text": "tekst tilpasset platformen", "hashtags": ["ord"]}}.
Hold dig til fakta i emnet – opfind ikke tilbud, priser eller kundeudtalelser."""


@handler("social.generate", worker="social", risk=R.LOW, description="Lav udkast til opslag", validate=_v_generate, timeout_s=180)
async def generate(ctx: TaskContext) -> dict:
    """ContentGenerator: ideas + per-platform variants via the local/free model router. Results are drafts only."""
    from app.db.models import SocialPost
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    from app.services.assistant import make_llm
    p = ctx.payload
    keys = ", ".join(f'"{k}": {{...}}' for k in p["platforms"])
    prompt = GEN_PROMPT.format(profile=p["profile"] or "brugerens virksomhed", topic=p["topic"], tone=p["tone"], platform_keys=keys, count=p["count"])
    async with user_session(SessionLocal, ctx.user_id) as db:
        llm = make_llm(db, None, "personal")[0]
        try:
            raw = await llm([{"role": "user", "content": prompt}], None, True)
        except Exception as e:  # noqa: BLE001
            raise R.TaskError(f"AI-modellen er ikke klar: {str(e)[:200]}") from e
        posts = parse_generated(raw, p["platforms"])
        if not posts:
            raise R.PermanentError("Modellen svarede ikke med brugbare udkast – prøv igen med et tydeligere emne")
        ids = []
        times = suggest_times(len(posts), datetime.now(timezone.utc))
        for post, when in zip(posts, times):
            sp = SocialPost(title=post["title"], body=post["body"], platforms=p["platforms"], variants=post["variants"], media=[],
                            status="draft", profile=p["profile"])
            sp.variants = {**sp.variants, "_meta": {"image_concept": post.get("image_concept", ""), "suggested_at": when}}
            db.add(sp)
            await db.flush()
            ids.append(sp.id)
        await db.commit()
    return {"drafts": ids, "suggested_times": times}


def parse_generated(raw: str, platforms: list[str]) -> list[dict]:
    """Defensive JSON parsing of model output (pure)."""
    try:
        m = re.search(r"\{.*\}", raw or "", re.S)
        data = json.loads(m.group(0)) if m else {}
    except (ValueError, AttributeError):
        return []
    out = []
    for p in (data.get("posts") or [])[:5]:
        if not isinstance(p, dict) or not str(p.get("body", "")).strip():
            continue
        variants = {}
        for k in platforms:
            v = (p.get("variants") or {}).get(k) or {}
            tags = hashtags("", [str(t) for t in v.get("hashtags") or []])
            variants[k] = {"text": caption_for(k, str(v.get("text") or p["body"]), tags), "hashtags": tags}
        out.append({"title": str(p.get("title") or "")[:200], "body": str(p["body"])[:5000], "variants": variants,
                    "image_concept": str(p.get("image_concept") or "")[:500]})
    return out


@handler("social.metrics", worker="social", risk=R.LOW, description="Hent tal for udgivne opslag", timeout_s=120, max_attempts=3)
async def metrics(ctx: TaskContext) -> dict:
    """SocialAnalytics: engagement where the platform's API offers it for this kind of account; otherwise said so."""
    from sqlalchemy import select

    from app.db.models import SocialPublication
    from app.db.session import SessionLocal
    from app.db.tenant import user_session
    async with user_session(SessionLocal, ctx.user_id) as db:
        pubs = (await db.scalars(select(SocialPublication).where(SocialPublication.status == "published").order_by(SocialPublication.id.desc())
                                 .limit(50))).all()
        updated, unsupported = 0, set()
        for pub in pubs:
            try:
                acc = await account(ctx.user_id, pub.platform)
            except R.AuthError:
                continue
            m = None
            if pub.platform == "youtube" and pub.external_id:
                r = await _http("GET", "https://www.googleapis.com/youtube/v3/videos", token=acc["token"],
                                params={"part": "statistics", "id": pub.external_id})
                items = r.json().get("items") if r.status_code < 300 else None
                m = (items[0].get("statistics") if items else None)
            elif pub.platform == "facebook" and pub.external_id:
                r = await _http("GET", f"{GRAPH}/{pub.external_id}", params={"fields": "shares,reactions.summary(true),comments.summary(true)",
                                                                           "access_token": acc["token"]})
                if r.status_code < 300:
                    j = r.json()
                    m = {"reactions": ((j.get("reactions") or {}).get("summary") or {}).get("total_count"),
                         "comments": ((j.get("comments") or {}).get("summary") or {}).get("total_count"), "shares": (j.get("shares") or {}).get("count", 0)}
            elif pub.platform == "instagram" and pub.external_id:
                r = await _http("GET", f"{GRAPH}/{pub.external_id}", params={"fields": "like_count,comments_count", "access_token": acc["token"]})
                m = r.json() if r.status_code < 300 else None
            else:
                unsupported.add(pub.platform)
            if m:
                pub.metrics = {**m, "at": datetime.now(timezone.utc).isoformat()}
                updated += 1
        await db.commit()
    return {"updated": updated, "not_available_for": sorted(unsupported)}
