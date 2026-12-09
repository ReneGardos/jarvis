"""GitHub Intelligence: analysér et repo (arkitektur, sprog, afhængigheder, licens, aktivitet) og foreslå integration i Jarvis.

Læser kun offentlige metadata og filer via GitHub REST API. Kører aldrig kode fra repoet og installerer intet.
Licensen vurderes, så Jarvis aldrig foreslår at kopiere kode, der ikke må kopieres.
"""
from __future__ import annotations

import base64
import json
import re

from app.core.injection import SYSTEM_GUARD, wrap_untrusted

PERMISSIVE = {"MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "0BSD", "Unlicense", "CC0-1.0", "Zlib", "BSL-1.0", "MPL-2.0"}
COPYLEFT = {"GPL-2.0", "GPL-3.0", "AGPL-3.0", "LGPL-2.1", "LGPL-3.0", "GPL-2.0-only", "GPL-3.0-only", "AGPL-3.0-only", "EUPL-1.2"}
MANIFESTS = ("package.json", "requirements.txt", "pyproject.toml", "go.mod", "Cargo.toml", "pom.xml", "build.gradle", "Gemfile",
             "composer.json", "Dockerfile", "docker-compose.yml", "setup.py")


def license_advice(spdx: str | None) -> dict:
    s = (spdx or "").strip()
    if not s or s == "NOASSERTION":
        return {"spdx": s or None, "type": "ingen", "advice": "Ingen (genkendt) licens: alle rettigheder forbeholdt. Kopiér ikke kode – brug kun som inspiration eller via repoets officielle API/pakke, eller spørg ejeren."}
    if s in PERMISSIVE:
        return {"spdx": s, "type": "tilladende", "advice": f"{s}: kode må genbruges, også kommercielt, når copyright- og licensteksten bevares."}
    if s in COPYLEFT or s.startswith(("GPL", "AGPL", "LGPL")):
        return {"spdx": s, "type": "copyleft", "advice": f"{s}: genbrug forpligter dig til at frigive din egen kode under samme licens (AGPL også ved netværksbrug). Brug helst som separat tjeneste."}
    return {"spdx": s, "type": "anden", "advice": f"{s}: læs licensen før genbrug."}


def parse_dependencies(name: str, text: str) -> list[str]:
    """Afhængigheder fra almindelige manifester. Ren funktion (testes)."""
    deps: list[str] = []
    try:
        if name in ("package.json", "composer.json"):
            j = json.loads(text)
            for k in ("dependencies", "devDependencies", "peerDependencies", "require"):
                deps += list((j.get(k) or {}).keys())
        elif name == "requirements.txt":
            deps = [re.split(r"[<>=!~\[; ]", ln.strip(), maxsplit=1)[0] for ln in text.splitlines() if ln.strip() and not ln.strip().startswith(("#", "-"))]
        elif name == "pyproject.toml":
            block = re.search(r"dependencies\s*=\s*\[(.*?)\]", text, re.S)
            if block:
                deps = [re.split(r"[<>=!~\[; ]", d.strip().strip("\"'"), maxsplit=1)[0] for d in block.group(1).split(",") if d.strip().strip("\"'")]
            deps += re.findall(r"^\s*([A-Za-z0-9_.-]+)\s*=\s*[\"{^]", (re.search(r"\[tool\.poetry\.dependencies\](.*?)(\n\[|$)", text, re.S) or [None, ""])[1], re.M)
        elif name == "go.mod":
            deps = re.findall(r"^\s*([\w./-]+\.[\w./-]+)\s+v[\d.]+", text, re.M)
        elif name == "Cargo.toml":
            block = re.search(r"\[dependencies\](.*?)(\n\[|$)", text, re.S)
            deps = re.findall(r"^\s*([A-Za-z0-9_-]+)\s*=", block.group(1), re.M) if block else []
    except (ValueError, AttributeError):
        return []
    return [d for d in dict.fromkeys(x.strip() for x in deps) if d and d.lower() != "python"][:80]


def architecture(tree: list[str]) -> dict:
    """Groft billede af opbygningen ud fra filtræet. Ren funktion."""
    top = sorted({p.split("/", 1)[0] for p in tree})
    signals = {
        "frontend": any(re.search(r"(^|/)(src/components|app/page|pages/|frontend/|web/|ui/)", p) for p in tree),
        "backend/server": any(re.search(r"(^|/)(server|api|backend|routes|controllers)/", p) for p in tree),
        "tests": any(re.search(r"(^|/)(tests?|__tests__|spec)/|_test\.|\.test\.|\.spec\.", p) for p in tree),
        "docker": any(p.endswith(("Dockerfile", "docker-compose.yml", "compose.yaml")) for p in tree),
        "ci": any(p.startswith(".github/workflows/") for p in tree),
        "docs": any(re.search(r"(^|/)docs?/", p) for p in tree),
        "agents/llm": any(re.search(r"agent|llm|prompt|tool", p, re.I) for p in tree),
    }
    ext: dict[str, int] = {}
    for p in tree:
        m = re.search(r"\.([a-z0-9]{1,6})$", p.lower())
        if m:
            ext[m.group(1)] = ext.get(m.group(1), 0) + 1
    return {"top_level": top[:40], "signals": [k for k, v in signals.items() if v], "files": len(tree),
            "file_types": dict(sorted(ext.items(), key=lambda t: -t[1])[:10])}


async def analyze(repo: str, *, keys: dict | None = None, llm=None, client=None) -> dict:
    import httpx

    from app.intel.providers import UA
    keys = keys or {}
    h = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": UA}
    if keys.get("github_token"):
        h["Authorization"] = f"Bearer {keys['github_token']}"
    own = client is None
    c = client or httpx.AsyncClient(timeout=20, headers=h)
    base = f"https://api.github.com/repos/{repo}"
    try:
        r = await c.get(base, headers=h)
        if r.status_code == 404:
            raise LookupError("Repoet findes ikke eller er privat")
        r.raise_for_status()
        meta = r.json()
        branch = meta.get("default_branch", "main")
        langs = (await c.get(base + "/languages", headers=h)).json()
        tr = await c.get(f"{base}/git/trees/{branch}", params={"recursive": "1"}, headers=h)
        tree = [x["path"] for x in (tr.json().get("tree") or []) if x.get("type") == "blob"] if tr.status_code == 200 else []
        readme = ""
        rr = await c.get(base + "/readme", headers=h)
        if rr.status_code == 200:
            readme = base64.b64decode(rr.json().get("content", "")).decode("utf-8", "replace")[:12000]
        deps: dict[str, list[str]] = {}
        for name in MANIFESTS:
            if name in tree and name not in ("Dockerfile", "docker-compose.yml", "setup.py", "pom.xml", "build.gradle", "Gemfile"):
                fr = await c.get(f"{base}/contents/{name}", params={"ref": branch}, headers=h)
                if fr.status_code == 200:
                    deps[name] = parse_dependencies(name, base64.b64decode(fr.json().get("content", "")).decode("utf-8", "replace"))
        rel = await c.get(base + "/releases/latest", headers=h)
        latest = rel.json() if rel.status_code == 200 else {}
    finally:
        if own:
            await c.aclose()
    lic = license_advice((meta.get("license") or {}).get("spdx_id"))
    out = {
        "repo": meta.get("full_name"), "url": meta.get("html_url"), "description": meta.get("description") or "",
        "stars": meta.get("stargazers_count", 0), "forks": meta.get("forks_count", 0), "open_issues": meta.get("open_issues_count", 0),
        "archived": meta.get("archived", False), "pushed_at": meta.get("pushed_at"), "created_at": meta.get("created_at"),
        "topics": meta.get("topics", []), "languages": langs, "license": lic, "latest_release": {"tag": latest.get("tag_name"), "date": latest.get("published_at")},
        "architecture": architecture(tree), "dependencies": deps, "manifests": [m for m in MANIFESTS if m in tree],
        "readme_excerpt": readme[:1500], "suggestion": "",
        "safety": "Jarvis har kun læst metadata og tekstfiler. Ingen kode er kørt eller installeret.",
    }
    if llm:
        wrapped, _ = wrap_untrusted(readme[:7000], f"README fra {repo}")
        prompt = (f"Jarvis er en personlig AI-assistent: PWA-app (vanilla JS) + FastAPI-server på Vercel (Python, Postgres/Neon, Groq-modeller), "
                  f"med agenter, research, CAD, stemme og automatisering. Vurder kort på dansk, om repoet {repo} kan bruges i Jarvis: "
                  f"hvad det gør, hvilken konkret funktion det kunne give, hvordan det bedst integreres (pakke, API eller separat tjeneste), "
                  f"risici, og hvad licensen ({lic['spdx'] or 'ingen'}: {lic['type']}) betyder. Højst 10 punkter. Foreslå aldrig at kopiere kode, "
                  f"som licensen ikke tillader.\n\nData: {json.dumps({k: out[k] for k in ('description', 'stars', 'pushed_at', 'archived', 'topics', 'languages', 'architecture', 'dependencies')}, ensure_ascii=False)[:4000]}\n\n{wrapped}")
        try:
            out["suggestion"] = (await llm([{"role": "system", "content": SYSTEM_GUARD}, {"role": "user", "content": prompt}], None, False)).strip()
        except Exception as e:  # noqa: BLE001
            out["suggestion"] = f"(AI-vurdering ikke tilgængelig: {str(e)[:120]})"
    return out
