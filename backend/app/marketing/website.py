"""Hjemmesiden: WordPress gennem dets officielle REST API (Application Password). Kun kald, brugeren har godkendt, skriver."""
from __future__ import annotations

import base64
import html
import re

from app.infra import runtime as R


async def wp(acc: dict, method: str, path: str, **kw):
    from app.core.netsafe import assert_public_url
    from app.infra.engines.social import _http
    await assert_public_url(acc["site_url"], schemes=("https",))
    cred = base64.b64encode(f"{acc['username']}:{acc['token']}".encode()).decode()
    return await _http(method, f"{acc['site_url']}/wp-json/wp/v2/{path}", headers={"Authorization": f"Basic {cred}"}, **kw)


def to_html(text: str) -> str:
    """Simpel markdown → sikker HTML (overskrifter, punktlister, afsnit, fed). Al tekst escapes først."""
    out, items = [], []

    def flush() -> None:
        if items:
            out.append("<ul>" + "".join(f"<li>{i}</li>" for i in items) + "</ul>")
            items.clear()
    for block in re.split(r"\n", text or ""):
        s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", html.escape(block.strip(), quote=False))
        if m := re.match(r"[-*] (.+)", s):
            items.append(m.group(1))
            continue
        flush()
        if m := re.match(r"(#{1,4}) (.+)", s):
            n = max(2, len(m.group(1)))
            out.append(f"<h{n}>{m.group(2)}</h{n}>")
        elif s:
            out.append(f"<p>{s}</p>")
    flush()
    return "\n".join(out)


async def publish_article(acc: dict, title: str, body: str) -> dict:
    r = await wp(acc, "POST", "posts", json={"title": title, "content": to_html(body), "status": "publish"})
    if r.status_code >= 300:
        from app.infra.engines.social import publish_error
        raise publish_error(r.status_code, r.text, sent=True)
    j = r.json()
    return {"external_id": str(j.get("id", "")), "url": j.get("link", "")}


async def set_title(acc: dict, url: str, title: str) -> dict:
    """Ret titlen på den side eller det indlæg, der har netop denne adresse."""
    want = url.split("?")[0].rstrip("/")
    slug = want.rsplit("/", 1)[-1]
    for kind in ("pages", "posts"):
        r = await wp(acc, "GET", kind, params={"slug": slug, "_fields": "id,link"})
        if r.status_code >= 300:
            raise R.PermanentError(f"WordPress svarede {r.status_code}: {r.text[:200]}")
        hit = next((x for x in r.json() if str(x.get("link", "")).rstrip("/") == want), None)
        if hit:
            r = await wp(acc, "POST", f"{kind}/{hit['id']}", json={"title": title})
            if r.status_code >= 300:
                raise R.PermanentError(f"WordPress svarede {r.status_code}: {r.text[:200]}")
            return {"id": hit["id"], "url": hit["link"]}
    raise R.PermanentError("Siden findes ikke i WordPress under den adresse")
