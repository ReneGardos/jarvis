"""5.1: selvudvikling – rettelser, licenser, GitHub-links og hele flowet (gren → PR → CI → ret → udgiv) mod et simuleret GitHub."""
import base64
import json

import pytest

from app.services import github_app as gha
from app.services import selfdev as sd
from app.services.appbuilder import AppError


async def no_app(db):
    return ""


# ------------------------------------------------------------------ rene funktioner
def test_apply_edits_requires_exactly_one_match():
    files = {"a.js": "const x = 1;\nconst y = 2;\nconst y2 = 2;\n"}
    new, errs = sd.apply_edits(files, [{"path": "a.js", "find": "const x = 1;", "replace": "const x = 10;"}])
    assert not errs and new["a.js"].startswith("const x = 10;")
    _, errs = sd.apply_edits(files, [{"path": "a.js", "find": "= 2;", "replace": "= 3;"}])
    assert errs and "2 gange" in errs[0]
    _, errs = sd.apply_edits(files, [{"path": "a.js", "find": "findes ikke", "replace": ""}])
    assert errs and "findes ikke" in errs[0]
    _, errs = sd.apply_edits(files, [{"path": "b.js", "find": "x", "replace": "y"}])
    assert errs and "ikke læst" in errs[0]
    _, errs = sd.apply_edits(files, [{"path": "../etc/passwd", "find": "x", "replace": "y"}])
    assert errs


def test_apply_edits_chains_and_tolerates_outer_whitespace():
    files = {"a.py": "def f():\n    return 1\n"}
    new, errs = sd.apply_edits(files, [{"path": "a.py", "find": "\n    return 1\n\n", "replace": "    return 2"},
                                       {"path": "a.py", "find": "def f():", "replace": "def g():"}])
    assert not errs and new["a.py"] == "def g():\n    return 2\n"


def test_parse_change_and_plan():
    c = sd.parse_change('```json\n{"edits":[{"path":"lite/a.js","find":"a","replace":"b"}],"files":{"lite/n.js":"x"},'
                        '"delete":["lite/n.js","lite/old.js"],"summary":"Gjort","question":""}\n```')
    assert c["files"] == {"lite/n.js": "x"} and c["delete"] == ["lite/old.js"] and c["commit"] == "Gjort"
    with pytest.raises(AppError):
        sd.parse_change(json.dumps({"files": [{"path": ".github/workflows/x.yml", "content": "x"}]}))
    p = sd.parse_plan('{"plan":"1. gør","read":["a",3],"read_source":{"o/r":["x"],"bad":"y"}}')
    assert p["read"] == ["a"] and p["read_source"] == {"o/r": ["x"]}


def test_github_urls_and_licenses():
    urls = sd.parse_github_urls("Se https://github.com/openai/whisper og https://github.com/a/b/tree/dev/src/x.py "
                                "samt https://github.com/openai/whisper/ igen og https://github.com/settings/tokens")
    assert urls == [{"repo": "openai/whisper", "ref": None, "path": ""}, {"repo": "a/b", "ref": "dev", "path": "src/x.py"}]
    assert sd.license_ok("MIT") and sd.license_ok("Apache-2.0")
    assert not sd.license_ok("GPL-3.0") and not sd.license_ok("AGPL-3.0") and not sd.license_ok(None) and not sd.license_ok("NOASSERTION")


def test_branch_names_and_sensitive_paths():
    b = sd.new_branch("Gør knapperne GULD!", now=1)
    assert sd.is_dev_branch(b) and b.startswith("jarvis/selv-goer-knapperne-guld")
    assert not sd.is_dev_branch("main") and not sd.is_dev_branch("jarvis/selv-x; rm -rf /")
    assert sd.is_sensitive("backend/app/core/security.py") and sd.is_sensitive("api/_guard.js")
    assert not sd.is_sensitive("lite/app.js") and not sd.is_sensitive("lite/sw.js")   # SW-versionen hæves ved hver ændring


def test_bump_sw_and_new_files():
    sw = 'const CACHE = "jarvis-lite-v83";\nconst SHELL = ["./", "app.js",\n  "llm-worker.js", "x"];'
    out = sd.bump_sw(sw, ["lite/dev-ui.js", "lite/app.js", "lite/notes.md"])
    assert '"jarvis-lite-v84"' in out and '"dev-ui.js", "llm-worker.js"' in out and out.count('"app.js"') == 1
    assert "notes.md" not in out


def test_checks_summary_states():
    assert sd.checks_summary([])["state"] == "none"
    assert sd.checks_summary([{"status": "in_progress"}])["state"] == "pending"
    assert sd.checks_summary([{"status": "completed", "conclusion": "success"},
                              {"status": "completed", "conclusion": "skipped"}])["state"] == "success"
    assert sd.checks_summary([{"status": "completed", "conclusion": "failure"}])["state"] == "failure"


def test_history_attachments_syntax_and_listing():
    h = sd.history_from_comments([{"body": f"{sd.MARK_USER}\n**René:** Hej"}, {"body": "fremmed"},
                                  {"body": f"{sd.MARK_BOT}\n**Jarvis:** Klar"}])
    assert [(x["role"], x["text"]) for x in h] == [("user", "Hej"), ("assistant", "Klar")]
    png = "data:image/png;base64," + base64.b64encode(b"\x89PNG data").decode()
    text, bins = sd.attachment_notes([{"name": "Logo guld.png", "data_url": png}, {"kind": "element", "text": "#knap"},
                                      {"name": "a.txt", "text": "indhold"}])
    assert bins == {"lite/assets/uploads/Logo-guld.png": b"\x89PNG data"} and "[element] #knap" in text and "indhold" in text
    assert sd.syntax_errors({"a.py": "def f(:\n", "b.json": "{", "c.py": "x = 1\n"}) and len(sd.syntax_errors({"c.py": "x=1"})) == 0
    lst = sd.tree_listing([{"path": "lite/app.js", "type": "blob", "size": 5000}, {"path": "lite/icons/a.png", "type": "blob"},
                           {"path": "node_modules/x.js", "type": "blob"}])
    assert lst == "lite/app.js (5 kB)"
    assert sd.pick_files(["b.js", "a.js", "zz.js", "a.js"], {"a.js": 10, "b.js": 50}, 55) == ["b.js"]


# ------------------------------------------------------------------ simuleret GitHub
class Fake:
    """Jarvis-repo + kilde-repoer i hukommelsen: grene, commits, træer, PR'er, kommentarer og check-runs."""

    def __init__(self):
        self.n = 0
        self.commits, self.trees, self.blobs = {}, {}, {}
        self.repos = {}            # full → {refs, meta}
        self.pulls, self.comments, self.checks, self.merged = {}, {}, {}, []
        self.add_repo("ReneGardos/jarvis", {
            "lite/app.js": "const RENDER = { home: 1 };\nexport function go(p) { return p; }\n",
            "lite/sw.js": 'const CACHE = "jarvis-lite-v83";\nconst SHELL = ["./", "app.js",\n  "llm-worker.js"];\n',
            "lite/style.css": ":root { --accent: #3fa; }\n",
            "backend/app/core/security.py": "SECRET = 1\n",
            "README.md": "# Jarvis\n"}, push=True)

    def _id(self):
        self.n += 1
        return f"{self.n:040x}"

    def add_repo(self, full, files, push=False, license_id=None):
        t = self._id()
        self.trees[t] = dict(files)
        c = self._id()
        self.commits[c] = {"tree": t, "parents": [], "message": "init"}
        self.repos[full] = {"refs": {"main": c}, "meta": {
            "full_name": full, "html_url": f"https://github.com/{full}", "default_branch": "main",
            "permissions": {"push": push}, "license": {"spdx_id": license_id} if license_id else None,
            "stargazers_count": 1234, "description": "kilde"}}

    def files(self, full, branch="main"):
        return dict(self.trees[self.commits[self.repos[full]["refs"][branch]]["tree"]])

    async def req(self, gh, method, path, *, ok404=False, raw=False, json=None, params=None, **_):
        params = params or {}
        body = json or {}
        nf = (lambda: None) if ok404 else (lambda: (_ for _ in ()).throw(AppError("GitHub 404: Not Found")))
        if path == "/user":
            return {"login": "ReneGardos"}
        parts = path.split("/")
        full, rest = "/".join(parts[2:4]), "/".join(parts[4:])
        if full not in self.repos:
            return nf()
        R = self.repos[full]
        if rest == "" and method == "GET":
            return R["meta"]
        if rest.startswith("git/ref/heads/"):
            b = rest.removeprefix("git/ref/heads/")
            return {"object": {"sha": R["refs"][b]}} if b in R["refs"] else nf()
        if rest == "git/refs" and method == "POST":
            R["refs"][body["ref"].removeprefix("refs/heads/")] = body["sha"]
            return {}
        if rest.startswith("git/refs/heads/"):
            b = rest.removeprefix("git/refs/heads/")
            if method == "DELETE":
                return {} if R["refs"].pop(b, None) else nf()
            R["refs"][b] = body["sha"]
            return {}
        if rest.startswith("git/commits/"):
            c = self.commits[parts[-1]]
            return {"sha": parts[-1], "tree": {"sha": c["tree"]}, "message": c["message"], "parents": [{"sha": s} for s in c["parents"]]}
        if rest == "git/commits":
            c = self._id()
            self.commits[c] = {"tree": body["tree"], "parents": body["parents"], "message": body["message"]}
            return {"sha": c}
        if rest == "git/blobs":
            s = self._id()
            self.blobs[s] = base64.b64decode(body["content"])
            return {"sha": s}
        if rest == "git/trees":
            files = dict(self.trees[body["base_tree"]])
            for e in body["tree"]:
                if "content" in e:
                    files[e["path"]] = e["content"]
                elif e["sha"] is None:
                    files.pop(e["path"], None)
                else:
                    files[e["path"]] = self.blobs[e["sha"]]
            t = self._id()
            self.trees[t] = files
            return {"sha": t}
        if rest.startswith("git/trees/"):
            return {"tree": [{"path": k, "type": "blob", "size": len(v)} for k, v in self.trees[parts[-1]].items()]}
        if rest.startswith("contents/"):
            ref = params.get("ref", "main")
            sha = R["refs"].get(ref, ref)
            return self.trees[self.commits[sha]["tree"]][rest.removeprefix("contents/")]
        if rest.startswith("commits/") and rest.endswith("/check-runs"):
            return {"check_runs": self.checks.get(parts[-2], [])}
        if rest.startswith("commits/"):
            ref = rest.removeprefix("commits/")
            sha = R["refs"].get(ref, ref if ref in self.commits else None)
            return {"sha": sha, "commit": {"tree": {"sha": self.commits[sha]["tree"]}}} if sha else nf()
        if rest == "pulls" and method == "POST":
            num = len(self.pulls) + 1
            self.pulls[num] = {"number": num, "title": body["title"], "head": {"ref": body["head"]}, "base": body["base"],
                               "state": "open", "html_url": f"https://github.com/{full}/pull/{num}", "merged": False}
            self.comments[num] = []
            return self.pulls[num]
        if rest == "pulls":
            out = [p for p in self.pulls.values() if params.get("state", "open") in ("all", p["state"])]
            if "head" in params:
                out = [p for p in out if p["head"]["ref"] == params["head"].split(":", 1)[1]]
            return [self._pr(full, p) for p in out]
        if rest.startswith("pulls/"):
            num = int(parts[5])
            p = self.pulls[num]
            sub = "/".join(parts[6:])
            if sub == "files":
                base, head = self.files(full, "main"), self.files(full, p["head"]["ref"]) if p["head"]["ref"] in R["refs"] else {}
                return [{"filename": k, "status": "modified" if k in base else "added", "additions": 1, "deletions": 0, "patch": "@@"}
                        for k in sorted(set(base) | set(head)) if base.get(k) != head.get(k)]
            if sub == "merge":
                R["refs"]["main"] = R["refs"][p["head"]["ref"]]
                p.update(state="closed", merged=True)
                self.merged.append(num)
                return {"merged": True, "sha": R["refs"]["main"]}
            if method == "PATCH":
                p.update(body)
                return p
            return self._pr(full, p)
        if rest.startswith("issues/") and rest.endswith("/comments"):
            num = int(parts[5])
            if method == "POST":
                self.comments[num].append({"body": body["body"], "created_at": "2026-12-06"})
                return {}
            return self.comments[num]
        if rest.startswith("check-runs/") and rest.endswith("/annotations"):
            return [{"path": "lite/app.js", "start_line": 1, "message": "ReferenceError: x is not defined"}]
        if rest.startswith("actions/jobs/"):
            return "FAIL lite/tests/x.test.js\nexpected 2 got 1"
        raise AssertionError(f"uventet {method} {path}")

    def _pr(self, full, p):
        b = p["head"]["ref"]
        sha = self.repos[full]["refs"].get(b, "0")
        n, c = 0, sha
        while c in self.commits and c != self.repos[full]["refs"]["main"] and self.commits[c]["parents"]:
            n, c = n + 1, self.commits[c]["parents"][0]
        return {**p, "head": {"ref": b, "sha": sha}, "mergeable": True, "commits": n}


class Spec:
    context_window = 200_000
    label = "Testmodel"


@pytest.fixture
def fake(monkeypatch):
    f = Fake()

    def init(self, token, transport=None):
        assert token == "ghp_test"
        self._login = None
    monkeypatch.setattr(sd.DevGitHub, "__init__", init)

    async def aclose(self):
        return None
    monkeypatch.setattr(sd.DevGitHub, "aclose", aclose)

    async def req(self, method, path, **kw):
        return await f.req(self, method, path, **kw)
    monkeypatch.setattr(sd.DevGitHub, "req", req)

    async def merge_main(self, full, branch, base):
        return None
    monkeypatch.setattr(sd.DevGitHub, "merge_main", merge_main)

    async def secret(db, name):
        return {"github_token": "ghp_test"}.get(name, "")
    monkeypatch.setattr(sd, "secret", secret)
    monkeypatch.setattr(gha, "installation_token", no_app)

    async def model(db):
        return Spec()
    monkeypatch.setattr(sd, "_model", model)
    f.replies, f.prompts = [], []

    async def ai(db, spec, messages, max_tokens):
        f.prompts.append(messages)
        r = f.replies.pop(0)
        return r if isinstance(r, str) else json.dumps(r)
    monkeypatch.setattr(sd, "_ai_json", ai)

    async def sleep(_):
        return None
    monkeypatch.setattr(sd.asyncio, "sleep", sleep)
    return f


J = "ReneGardos/jarvis"


@pytest.mark.asyncio
async def test_full_session_start_change_ci_fix_merge(fake):
    fake.replies += [
        {"plan": "1. Tilføj side", "read": ["lite/app.js", "lite/style.css"]},
        {"edits": [{"path": "lite/app.js", "find": "home: 1", "replace": "home: 1, dev: 2"}],
         "files": [{"path": "lite/dev-ui.js", "content": "export const dev = 1;\n"}],
         "summary": "Ny udviklingsside", "commit": "Tilføj udviklingsside"},
    ]
    r = await sd.start(None, "Lav en udviklingsside", attachments=[{"kind": "element", "text": "#hjem .kort"}])
    b = r["branch"]
    assert sd.is_dev_branch(b) and r["pr"] == 1 and r["changed"] == ["lite/app.js", "lite/dev-ui.js", "lite/sw.js"]
    files = fake.files(J, b)
    assert "dev: 2" in files["lite/app.js"] and files["lite/dev-ui.js"].startswith("export")
    assert '"jarvis-lite-v84"' in files["lite/sw.js"] and '"dev-ui.js", "llm-worker.js"' in files["lite/sw.js"]
    assert "dev" not in fake.files(J)["lite/app.js"]                      # main er urørt
    assert "lite/app.js (" in fake.prompts[0][1]["content"]               # AI'en så filtræet
    assert "=== lite/app.js ===" in fake.prompts[1][1]["content"] and "#hjem .kort" in fake.prompts[1][1]["content"]
    assert [c["body"].split("\n")[0] for c in fake.comments[1]] == [sd.MARK_USER, sd.MARK_BOT]

    # næste besked: AI'en rammer forkert første gang og retter sig selv
    fake.replies += [
        {"plan": "farve", "read": ["lite/style.css"]},
        {"edits": [{"path": "lite/style.css", "find": "--accent: #000", "replace": "--accent: #D4AF37"}], "summary": "Guld"},
        {"edits": [{"path": "lite/style.css", "find": "--accent: #3fa", "replace": "--accent: #D4AF37"}], "summary": "Guld"},
    ]
    m = await sd.message(None, b, "Gør accentfarven guld")
    assert m["changed"] == ["lite/style.css", "lite/sw.js"] and "#D4AF37" in fake.files(J, b)["lite/style.css"]
    assert "findes ikke" in fake.prompts[-1][-1]["content"]
    assert "Lav en udviklingsside" in fake.prompts[-3][1]["content"]       # historikken fra PR'en følger med

    s = await sd.session(None, b)
    assert s["checks"]["state"] == "none" and s["preview"]["lite"] and not s["sensitive"]
    assert [x["role"] for x in s["messages"]] == ["user", "assistant", "user", "assistant"]

    with pytest.raises(AppError, match="ikke startet"):
        await sd.merge(None, b)
    sha = fake.repos[J]["refs"][b]
    fake.checks[sha] = [{"id": 7, "name": "js", "status": "completed", "conclusion": "failure"}]
    with pytest.raises(AppError, match="Ret fejlene"):
        await sd.merge(None, b)

    fake.replies += [{"plan": "ret", "read": ["lite/app.js"]},
                     {"edits": [{"path": "lite/app.js", "find": "return p;", "replace": "return String(p);"}], "summary": "Rettet"}]
    fx = await sd.fix_checks(None, b)
    assert fx["changed"] == ["lite/app.js", "lite/sw.js"]
    assert "ReferenceError" in fake.prompts[-2][1]["content"] and "expected 2 got 1" in fake.prompts[-2][1]["content"]

    fake.checks[fake.repos[J]["refs"][b]] = [{"id": 8, "name": "js", "status": "completed", "conclusion": "success"}]
    u = await sd.undo(None, b)
    assert u["undone"] == "Rettet"
    fake.checks[fake.repos[J]["refs"][b]] = [{"id": 9, "name": "js", "status": "completed", "conclusion": "success"}]
    out = await sd.merge(None, b)
    assert out["merged"] and fake.merged == [1] and b not in fake.repos[J]["refs"]
    assert "#D4AF37" in fake.files(J)["lite/style.css"] and any("GitHub Pages" in d for d in out["deploy"])
    assert (await sd.list_sessions(None))["sessions"] == []


@pytest.mark.asyncio
async def test_question_creates_nothing(fake):
    fake.replies.append({"plan": "", "read": [], "question": "Hvilken side mener du?"})
    r = await sd.start(None, "Gør den pænere")
    assert r == {"branch": None, "question": "Hvilken side mener du?", "plan": ""}
    assert list(fake.repos[J]["refs"]) == ["main"] and not fake.pulls


@pytest.mark.asyncio
async def test_failed_ai_cleans_up_branch(fake):
    fake.replies += [{"plan": "x", "read": ["lite/app.js"]}] + [{"edits": [{"path": "lite/app.js", "find": "nej", "replace": "x"}]}] * 3
    with pytest.raises(AppError, match="passer i koden"):
        await sd.start(None, "Noget umuligt")
    assert list(fake.repos[J]["refs"]) == ["main"]


@pytest.mark.asyncio
async def test_import_from_github_checks_license_and_credits(fake):
    fake.add_repo("someone/fastlib", {"README.md": "# Fast", "src/fast.js": "export const fast = () => 42;\n"}, license_id="MIT")
    fake.add_repo("other/gpl-thing", {"x.js": "1"}, license_id="GPL-3.0")
    fake.replies += [{"plan": "brug fast", "read": ["lite/app.js"], "read_source": {"someone/fastlib": ["src/fast.js"]}},
                     {"files": [{"path": "lite/fast.js", "content": "// Kilde: someone/fastlib (MIT)\nexport const fast = () => 42;\n"}],
                      "summary": "Fast indbygget"}]
    r = await sd.start(None, "Byg https://github.com/someone/fastlib ind i Jarvis")
    assert r["sources"] == [{"repo": "someone/fastlib", "license": "MIT"}]
    assert "someone/fastlib:src/fast.js" in fake.prompts[1][1]["content"]
    notice = fake.files(J, r["branch"])["THIRD_PARTY_NOTICES.md"]
    assert "someone/fastlib" in notice and "MIT" in notice

    with pytest.raises(AppError, match="GPL-3.0"):
        await sd.message(None, r["branch"], "Brug også https://github.com/other/gpl-thing")


@pytest.mark.asyncio
async def test_sensitive_files_need_extra_confirmation_and_binary_upload(fake):
    png = "data:image/png;base64," + base64.b64encode(b"PNGDATA").decode()
    fake.replies += [{"plan": "x", "read": ["backend/app/core/security.py"]},
                     {"edits": [{"path": "backend/app/core/security.py", "find": "SECRET = 1", "replace": "SECRET = 2"}], "summary": "s"}]
    r = await sd.start(None, "Ret sikkerheden og brug logoet", attachments=[{"name": "logo.png", "data_url": png}])
    assert r["sensitive"] == ["backend/app/core/security.py"]
    assert fake.files(J, r["branch"])["lite/assets/uploads/logo.png"] == b"PNGDATA"
    fake.checks[fake.repos[J]["refs"][r["branch"]]] = [{"id": 1, "name": "t", "status": "completed", "conclusion": "success"}]
    with pytest.raises(AppError, match="SENSITIVE"):
        await sd.merge(None, r["branch"])
    assert (await sd.merge(None, r["branch"], confirm_sensitive=True))["merged"]


@pytest.mark.asyncio
async def test_guards(fake):
    with pytest.raises(AppError, match="Ukendt"):
        await sd.message(None, "main", "ret")
    fake.repos[J]["meta"]["permissions"]["push"] = False
    with pytest.raises(AppError, match="skriveadgang"):
        await sd.list_sessions(None)


@pytest.mark.asyncio
async def test_missing_token_is_friendly(monkeypatch):
    async def secret(db, name):
        return ""
    monkeypatch.setattr(sd, "secret", secret)
    monkeypatch.setattr(gha, "installation_token", no_app)
    with pytest.raises(AppError, match="Forbind GitHub"):
        await sd.list_sessions(None)


@pytest.mark.asyncio
async def test_github_app_token_is_preferred(fake, monkeypatch):
    seen = []

    def init(self, token, transport=None):
        seen.append(token)
        self._login = None
    monkeypatch.setattr(sd.DevGitHub, "__init__", init)

    async def app_token(db):
        return "ghs_app"
    monkeypatch.setattr(gha, "installation_token", app_token)
    fake.repos[J]["meta"].pop("permissions")          # app-nøgler viser ikke permissions
    assert (await sd.list_sessions(None))["sessions"] == [] and seen == ["ghs_app"]
