"""Internetadgang: søgning (SearXNG lokalt + Brave valgfrit) og sikker hentning af sider."""
from __future__ import annotations

import asyncio
import re
from html.parser import HTMLParser
from urllib.parse import urlparse

from app.core.config import get_settings
from app.core.netsafe import assert_public_url as _assert_public_url

_s = get_settings()
MAX_BYTES = 3_000_000
UA = "Mozilla/5.0 (compatible; JarvisAssistant/1.0)"


class _TextExtractor(HTMLParser):
    SKIP = {"script", "style", "noscript", "svg", "nav", "footer", "header", "form", "iframe"}
    BLOCK = {"p", "div", "br", "li", "h1", "h2", "h3", "h4", "h5", "tr", "section", "article"}

    def __init__(self):
        super().__init__()
        self.parts: list[str] = []
        self.skip = 0
        self.title = ""
        self._in_title = False
        self.links: list[str] = []

    def handle_starttag(self, tag, attrs):
        if tag in self.SKIP:
            self.skip += 1
        if tag == "title":
            self._in_title = True
        if tag in self.BLOCK:
            self.parts.append("\n")
        if tag == "a":
            href = dict(attrs).get("href")
            if href and href.startswith("http"):
                self.links.append(href)

    def handle_endtag(self, tag):
        if tag in self.SKIP and self.skip:
            self.skip -= 1
        if tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif not self.skip:
            self.parts.append(data)


def html_to_text(html: str) -> tuple[str, str]:
    p = _TextExtractor()
    p.feed(html)
    text = re.sub(r"[ \t]+", " ", "".join(p.parts))
    text = re.sub(r"\n\s*\n+", "\n\n", text).strip()
    return p.title.strip(), text


async def assert_public_url(url: str) -> None:
    """Beskytter mod SSRF: AI'en må ikke hente interne adresser (router, database, cloud-metadata)."""
    await _assert_public_url(url)


def parse_ddg(html: str, limit: int = 8) -> list[dict]:
    """Resultater fra DuckDuckGos HTML-side (kræver ingen nøgle). Ren funktion (testes)."""
    from urllib.parse import parse_qs, unquote, urlparse
    out: list[dict] = []
    snippets = re.findall(r'class="result__snippet"[^>]*>(.*?)</a>', html, re.S)
    for i, m in enumerate(re.finditer(r'class="result__a"[^>]*href="([^"]+)"[^>]*>(.*?)</a>', html, re.S)):
        href, title = m.group(1).replace("&amp;", "&"), re.sub("<[^>]+>", "", m.group(2))
        if "duckduckgo.com/l/" in href:
            href = unquote((parse_qs(urlparse(href if href.startswith("http") else "https:" + href).query).get("uddg") or [""])[0])
        if not href.startswith(("http://", "https://")) or "duckduckgo.com/y.js" in href:
            continue
        snip = re.sub("<[^>]+>", "", snippets[i]) if i < len(snippets) else ""
        out.append({"title": _unescape(title).strip()[:200], "url": href, "snippet": _unescape(snip).strip()[:400], "engine": "duckduckgo"})
        if len(out) >= limit:
            break
    return out


def _unescape(t: str) -> str:
    import html as _h
    return _h.unescape(t)


def _local(url: str) -> bool:
    return any(h in url for h in ("localhost", "127.0.0.1", "0.0.0.0"))


async def search(query: str, limit: int = 8, lang: str = "da", key: str | None = None) -> list[dict]:
    """Websøgning med flere kilder i rækkefølge: SearXNG (egen server) → Brave → Groq Compound → DuckDuckGo.
    key: Groq-nøgle hentet af kalderen (værktøjet har allerede en databasesession)."""
    import os

    import httpx
    results: list[dict] = []
    why: list[str] = []
    async with httpx.AsyncClient(timeout=20, headers={"User-Agent": UA}) as c:
        if not (_local(_s.searxng_url) and os.environ.get("VERCEL")):      # i skyen findes der ingen lokal SearXNG
            try:
                r = await c.get(f"{_s.searxng_url}/search", params={"q": query, "format": "json", "language": lang})
                r.raise_for_status()
                for x in r.json().get("results", [])[:limit]:
                    results.append({"title": x.get("title", ""), "url": x.get("url", ""),
                                    "snippet": x.get("content", ""), "engine": x.get("engine", "searxng")})
            except Exception as e:  # noqa: BLE001
                why.append(f"SearXNG: {type(e).__name__}")
        if len(results) < 3 and _s.brave_api_key:
            try:
                r = await c.get("https://api.search.brave.com/res/v1/web/search", params={"q": query, "count": limit},
                                headers={"X-Subscription-Token": _s.brave_api_key, "Accept": "application/json"})
                if r.status_code == 200:
                    for x in r.json().get("web", {}).get("results", [])[:limit]:
                        results.append({"title": x.get("title", ""), "url": x.get("url", ""),
                                        "snippet": re.sub("<[^>]+>", "", x.get("description", "")), "engine": "brave"})
                else:
                    why.append(f"Brave: HTTP {r.status_code}")
            except Exception as e:  # noqa: BLE001
                why.append(f"Brave: {type(e).__name__}")
    if len(results) < 3:
        try:
            g = await groq_search(query, lang, key=key)
            results += g["sources"][:limit]
            if g["answer"]:        # Compound svarer ofte uden strukturerede kilder – svaret er stadig resultatet
                results.insert(0, {"title": "Sammenfatning fra websøgning", "url": "", "snippet": g["answer"][:1800], "engine": "groq"})
        except Exception as e:  # noqa: BLE001
            why.append(f"Groq: {str(e)[:160]}")
    if len(results) < 3:
        try:
            async with httpx.AsyncClient(timeout=15, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
                                                                            "(KHTML, like Gecko) Chrome/126.0 Safari/537.36"}) as c:
                r = await c.post("https://html.duckduckgo.com/html/", data={"q": query, "kl": "dk-da" if lang == "da" else "us-en"})
                if r.status_code == 200:
                    results += parse_ddg(r.text, limit)
                else:
                    why.append(f"DuckDuckGo: HTTP {r.status_code}")
        except Exception as e:  # noqa: BLE001
            why.append(f"DuckDuckGo: {type(e).__name__}")
    if not results:
        raise RuntimeError("Websøgning gav intet (" + "; ".join(why or ["ingen kilder svarede"]) + ")")
    seen, uniq = set(), []
    for x in results:
        k = x["url"] or x["snippet"][:80]
        if k not in seen:
            seen.add(k)
            uniq.append(x)
    return uniq[:limit + 1]


async def _rendered(url: str, max_chars: int) -> dict | None:
    """Siden vist i serverbrowseren (Obscura, med JavaScript). None, når den ikke kan bruges her."""
    from app.tools import obscura as O
    if not O.enabled():
        return None
    try:
        r = await O.fetch(url, dump="text", max_chars=max_chars)
    except O.Unavailable:
        return None
    return {"url": r["url"], "title": r["title"], "text": r["text"][:max_chars], "type": "html", "engine": "obscura"}


async def fetch(url: str, max_chars: int = 15000, render: str = "auto") -> dict:
    """Hent en side. render: "auto" (vis i serverbrowseren, når siden kræver JavaScript eller afviser almindelig
    hentning), "always" eller "never"."""
    import httpx
    await assert_public_url(url)
    if render == "always":
        got = await _rendered(url, max_chars)
        if got:
            return got
    async with httpx.AsyncClient(timeout=25, follow_redirects=False, headers={"User-Agent": UA}) as c:
        for _ in range(5):  # følg redirects manuelt så hver destination SSRF-tjekkes
            r = await c.get(url)
            if r.is_redirect and "location" in r.headers:
                url = str(r.url.join(r.headers["location"]))
                await assert_public_url(url)
                continue
            break
        if r.status_code in (403, 429, 503) and render == "auto" and "html" in r.headers.get("content-type", "html"):
            try:
                got = await _rendered(url, max_chars)    # mange sider viser først indholdet til en rigtig browser
            except Exception:  # noqa: BLE001 – så gælder den oprindelige fejl
                got = None
            if got and got["text"]:
                return got
        r.raise_for_status()
        ctype = r.headers.get("content-type", "")
        content = r.content[:MAX_BYTES]
    if "pdf" in ctype or url.lower().endswith(".pdf"):
        from app.documents.parsers import parse_bytes
        text = parse_bytes(content, "application/pdf", "download.pdf")
        return {"url": url, "title": url.rsplit("/", 1)[-1], "text": text[:max_chars], "type": "pdf"}
    if "html" in ctype or not ctype:
        html = content.decode(r.encoding or "utf-8", errors="replace")
        title, text = html_to_text(html)
        from app.tools.obscura import needs_render
        if render == "auto" and needs_render(html, text):
            try:
                got = await _rendered(url, max_chars)
            except Exception:  # noqa: BLE001 – den almindelige tekst er bedre end ingenting
                got = None
            if got and len(got["text"]) > len(text):
                return {**got, "title": got["title"] or title}
    else:
        title, text = "", content.decode(errors="replace")
    return {"url": url, "title": title, "text": text[:max_chars], "type": "html"}


# ---------------- Søgning i skyen via Groq Compound (bruger Groq-nøglen, ingen ekstra tjeneste) ----------------
# Rækkefølge: GPT-OSS med Groqs indbyggede browser-søgning (følger med de modeller, kontoen allerede bruger),
# derefter Compound (kræver særskilt adgang – gav 404 på Renés konto).
GROQ_SEARCH_MODELS = ("openai/gpt-oss-20b", "openai/gpt-oss-120b", "groq/compound-mini", "groq/compound")


def groq_search_body(model: str, system: str, query: str) -> dict:
    """Forespørgsel til Groq-søgning. Ren funktion (testes)."""
    body = {"model": model, "messages": [{"role": "system", "content": system}, {"role": "user", "content": query[:1000]}]}
    if "gpt-oss" in model:
        body.update(tools=[{"type": "browser_search"}], tool_choice="required", max_completion_tokens=6000,
                    reasoning_effort="low")
    return body


def parse_compound(data: dict) -> dict:
    """Svar + kilder fra et Groq Compound-svar. Tåler at felterne mangler. Ren funktion (testes)."""
    msg = ((data.get("choices") or [{}])[0].get("message") or {})
    answer = (msg.get("content") or "").strip()
    sources: list[dict] = []
    for t in msg.get("executed_tools") or []:
        sr = t.get("search_results") or {}
        for x in (sr.get("results") if isinstance(sr, dict) else sr) or []:
            url = x.get("url") or ""
            if url.startswith(("http://", "https://")):
                sources.append({"title": (x.get("title") or url)[:200], "url": url,
                                "snippet": (x.get("content") or x.get("snippet") or "")[:400], "engine": "groq"})
    if not sources:   # nogle versioner har kun links i selve teksten
        for m in re.finditer(r"\[([^\]]{2,120})\]\((https?://[^)\s]+)\)|(https?://[^\s)\]]+)", answer):
            url = m.group(2) or m.group(3)
            sources.append({"title": m.group(1) or url, "url": url.rstrip(".,"), "snippet": "", "engine": "groq"})
    seen, uniq = set(), []
    for x in sources:
        if x["url"] not in seen:
            seen.add(x["url"])
            uniq.append(x)
    return {"answer": answer, "sources": uniq[:10]}


async def groq_search(query: str, lang: str = "da", key: str | None = None) -> dict:
    """Spørg Groq Compound (har indbygget websøgning). Returnerer {answer, sources}. Kaster ved fejl."""
    import httpx
    key = key or _s.groq_api_key
    if not key:
        from sqlalchemy import select

        from app.core.security import SecretVault
        from app.db.models import Secret
        from app.db.session import SessionLocal
        from app.db.tenant import system_session
        async with system_session(SessionLocal) as s:
            row = await s.scalar(select(Secret).where(Secret.name == "groq_api_key"))
            key = SecretVault(_s.master_key).decrypt(row.ciphertext) if row else ""
    if not key:
        raise RuntimeError("Ingen Groq-nøgle")
    sys = ("Søg på nettet og svar præcist på dansk med de konkrete fakta (navne, tal, priser, datoer). "
           "Angiv kilderne som fulde links (https://…) efter hvert punkt." if lang == "da"
           else "Search the web and answer precisely with concrete facts. Give sources as full https links.")
    last = None
    async with httpx.AsyncClient(timeout=45) as c:
        for model in GROQ_SEARCH_MODELS:
            r = await c.post("https://api.groq.com/openai/v1/chat/completions",
                             headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                             json=groq_search_body(model, sys, query))
            if r.status_code == 200:
                out = parse_compound(r.json())
                if out["answer"] or out["sources"]:
                    return out
            last = f"{model}: HTTP {r.status_code} {r.text[:160]}" if r.status_code != 200 else f"{model}: tomt svar"
    raise RuntimeError(f"Websøgning fejlede ({last})")
