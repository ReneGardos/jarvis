"""Hjemmesiden: WordPress gennem dets officielle REST API (Application Password). Kun kald, brugeren har godkendt, skriver."""
from __future__ import annotations

import base64
import html
import re

from app.infra import runtime as R


async def wp(acc: dict, method: str, path: str, *, base: str = "wp/v2/", **kw):
    from app.core.netsafe import assert_public_url
    from app.infra.engines.social import _http
    await assert_public_url(acc["site_url"], schemes=("https",))
    cred = base64.b64encode(f"{acc['username']}:{acc['token']}".encode()).decode()
    return await _http(method, f"{acc['site_url']}/wp-json/{base}{path}", headers={"Authorization": f"Basic {cred}"}, **kw)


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


async def _find(acc: dict, url: str) -> tuple[str, dict]:
    """Den side eller det indlæg, der har netop denne adresse. → ("pages" eller "posts", {id, link})."""
    want = url.split("?")[0].rstrip("/")
    slug = want.rsplit("/", 1)[-1]
    for kind in ("pages", "posts"):
        r = await _ok(wp(acc, "GET", kind, params={"slug": slug, "_fields": "id,link"}))
        hit = next((x for x in r.json() if str(x.get("link", "")).rstrip("/") == want), None)
        if hit:
            return kind, hit
    raise R.PermanentError("Siden findes ikke i WordPress under den adresse")


async def _ok(call):
    r = await call
    if r.status_code >= 300:
        raise R.PermanentError(f"WordPress svarede {r.status_code}: {r.text[:200]}")
    return r


async def set_title(acc: dict, url: str, title: str) -> dict:
    kind, hit = await _find(acc, url)
    await _ok(wp(acc, "POST", f"{kind}/{hit['id']}", json={"title": title}))
    return {"id": hit["id"], "url": hit["link"], "message": "Titlen er rettet på hjemmesiden"}


async def _live_description(url: str) -> str:
    from app.services.seo import analyze_html, fetch_html
    page, _, _ = await fetch_html(url)
    return analyze_html(page, url).facts["description"]


NO_SEO_PLUGIN = ("WordPress har ikke selv et felt til beskrivelsen. Installér udvidelsen SEOPress på hjemmesiden (den er gratis), og prøv igen, "
                 "eller kopiér teksten ind i den SEO-udvidelse, siden bruger.")


async def set_description(acc: dict, url: str, text: str) -> dict:
    """Beskrivelsen til Google. WordPress har intet felt til den, så den skrives gennem sidens SEO-udvidelse. Bagefter læses siden, som Google ser den."""
    if url.split("?")[0].rstrip("/") == acc["site_url"].rstrip("/"):
        front = int((await _ok(wp(acc, "GET", "settings"))).json().get("page_on_front") or 0)
        if not front:
            raise R.PermanentError("Forsiden viser de seneste indlæg og er ikke en side i WordPress. Ret dens beskrivelse i SEO-udvidelsens egne indstillinger.")
        kind, hit = "pages", {"id": front, "link": url}
    else:
        kind, hit = await _find(acc, url)
    spaces = set((await _ok(wp(acc, "GET", "", base="", params={"_fields": "namespaces"}))).json().get("namespaces") or [])
    pid = hit["id"]
    if "seopress/v1" in spaces:
        await _ok(wp(acc, "PUT", f"posts/{pid}/title-description-metas", base="seopress/v1/", json={"description": text}))
    elif "rankmath/v1" in spaces:
        await _ok(wp(acc, "POST", "updateMeta", base="rankmath/v1/", json={"objectType": "post", "objectID": pid, "meta": {"rank_math_description": text}}))
    elif "yoast/v1" in spaces:
        r = await _ok(wp(acc, "POST", f"{kind}/{pid}", json={"meta": {"_yoast_wpseo_metadesc": text}}))
        meta = r.json().get("meta")                       # WordPress ignorerer i stilhed felter, som Yoast ikke har åbnet for
        if not isinstance(meta, dict) or meta.get("_yoast_wpseo_metadesc") != text:
            raise R.PermanentError("Yoast lader ikke andre programmer rette beskrivelsen. Kopiér teksten ind i Yoast-feltet under siden i WordPress.")
    else:
        raise R.PermanentError(NO_SEO_PLUGIN)
    try:
        live = " ".join((await _live_description(hit["link"])).split()) == " ".join(text.split())
    except Exception:  # noqa: BLE001 – rettelsen er gemt; vi ved bare ikke, om den kan ses endnu
        live = False
    return {"id": pid, "url": hit["link"], "live": live, "message": "Beskrivelsen er rettet og kan ses på siden" if live else
            "WordPress har gemt beskrivelsen, men siden viser den ikke endnu. Tøm hjemmesidens cache, og kør gennemgangen igen."}
