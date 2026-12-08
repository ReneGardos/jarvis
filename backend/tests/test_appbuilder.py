"""3.9: app-byggeren – sikre stier, AI-svar, valg af filer og hele flowet mod en simuleret GitHub."""
import json

import pytest

from app.services import appbuilder as ab

httpx = pytest.importorskip("httpx")


def test_slugify_handles_danish_and_junk():
    assert ab.slugify("Rengørings-booking ÆØÅ!") == "rengoerings-booking-aeoeaa"
    assert ab.slugify("  ") == "jarvis-app"
    assert len(ab.slugify("x" * 200)) == 60


@pytest.mark.parametrize("bad", ["", "/etc/passwd", "../x", "a/../../b", ".git/config", ".github/workflows/x.yml",
                                 "a\x00b", "x" * 201, None])
def test_safe_path_rejects_dangerous(bad):
    with pytest.raises(ab.AppError):
        ab.safe_path(bad)


def test_safe_path_accepts_normal():
    assert ab.safe_path("./src/App.jsx") == "src/App.jsx"
    assert ab.safe_path(".github/ISSUE_TEMPLATE.md") == ".github/ISSUE_TEMPLATE.md"


def test_parse_plan_from_fenced_json_and_dict_form():
    text = 'Her:\n```json\n{"files": {"index.html": "<h1>Hej</h1>"}, "delete": ["old.js", "index.html"], "summary": "Ny side"}\n```'
    p = ab.parse_plan(text)
    assert p["files"] == {"index.html": "<h1>Hej</h1>"}
    assert p["delete"] == ["old.js"]          # en fil der skrives, slettes ikke
    assert p["commit"] == "Ny side"


def test_parse_plan_validates():
    with pytest.raises(ab.AppError):
        ab.parse_plan("ikke json")
    with pytest.raises(ab.AppError):
        ab.parse_plan(json.dumps({"files": []}))
    assert ab.parse_plan(json.dumps({"files": []}), allow_empty=True)["files"] == {}
    with pytest.raises(ab.AppError):
        ab.parse_plan(json.dumps({"files": [{"path": "../x", "content": ""}]}))
    with pytest.raises(ab.AppError):
        ab.parse_plan(json.dumps({"files": [{"path": "a.js", "content": "x" * (ab.MAX_FILE + 1)}]}))


def test_select_context_prioritises_and_skips_junk():
    tree = [{"path": p, "type": "blob", "size": s} for p, s in [
        ("node_modules/x/index.js", 10), ("package-lock.json", 10), ("logo.png", 10), ("src/App.jsx", 50),
        ("index.html", 20), ("docs/notes.md", 30), ("big.js", 10_000)]]
    assert ab.select_context(tree, max_chars=150) == ["index.html", "src/App.jsx", "docs/notes.md"]


def test_detect_framework():
    assert ab.detect_framework({}) is None
    assert ab.detect_framework({"package.json": '{"dependencies": {"next": "15"}}'}) == "nextjs"
    assert ab.detect_framework({"package.json": '{"devDependencies": {"vite": "6"}}'}) == "vite"
    assert ab.detect_framework({"package.json": "{ødelagt"}) is None


class FakeGitHub:
    """Minimal GitHub i hukommelsen: repos, refs, commits, træer, emner og Pages."""

    def __init__(self):
        self.repos, self.refs, self.commits, self.trees, self.topics, self.pages = {}, {}, {}, {}, {}, {}
        self.blobs = {}
        self.n = 0

    def _id(self):
        self.n += 1
        return f"{self.n:040d}"

    def files_at(self, full):
        return dict(self.trees[self.commits[self.refs[full]]["tree"]])

    def __call__(self, req: "httpx.Request"):
        m, p = req.method, req.url.path
        body = json.loads(req.content) if req.content else {}
        j = lambda d, s=200: httpx.Response(s, json=d)  # noqa: E731
        if p == "/user":
            return j({"login": "rene"})
        if p == "/user/repos" and m == "POST":
            full = f"rene/{body['name']}"
            tree = self._id()
            self.trees[tree] = {"README.md": "# x"}
            c = self._id()
            self.commits[c] = {"tree": tree, "parents": [], "message": "Initial commit"}
            self.refs[full] = c
            self.topics[full] = []
            self.repos[full] = {"full_name": full, "name": body["name"], "html_url": f"https://github.com/{full}",
                                "private": body["private"], "default_branch": "main", "description": body["description"]}
            return j(self.repos[full], 201)
        if p == "/user/repos":
            return j([{**r, "topics": self.topics[k]} for k, r in self.repos.items()])
        parts = p.split("/")
        full = "/".join(parts[2:4])
        rest = "/".join(parts[4:])
        if full not in self.repos:
            return j({"message": "Not Found"}, 404)
        if rest == "" and m == "GET":
            return j({**self.repos[full], "topics": self.topics[full]})
        if rest == "" and m == "PATCH":
            self.repos[full].update(body)
            return j(self.repos[full])
        if rest == "topics":
            if m == "PUT":
                self.topics[full] = body["names"]
            return j({"names": self.topics[full]})
        if rest == "git/ref/heads/main":
            return j({"object": {"sha": self.refs[full]}})
        if rest == "git/refs/heads/main":
            self.refs[full] = body["sha"]
            return j({})
        if rest.startswith("git/commits/"):
            c = self.commits[parts[-1]]
            return j({"sha": parts[-1], "tree": {"sha": c["tree"]}, "message": c["message"],
                      "parents": [{"sha": s} for s in c["parents"]]})
        if rest == "git/commits":
            c = self._id()
            self.commits[c] = {"tree": body["tree"], "parents": body["parents"], "message": body["message"]}
            return j({"sha": c}, 201)
        if rest.startswith("git/trees/"):
            return j({"tree": [{"path": k, "type": "blob", "size": len(v)} for k, v in self.trees[parts[-1]].items()]})
        if rest == "git/trees":
            files = dict(self.trees[body["base_tree"]])
            for e in body["tree"]:
                if e.get("sha", "x") is None:
                    files.pop(e["path"], None)
                elif "content" in e:
                    files[e["path"]] = e["content"]
                else:
                    files[e["path"]] = self.blobs[e["sha"]]
            if files == self.trees[body["base_tree"]]:
                return j({"sha": body["base_tree"]}, 201)
            t = self._id()
            self.trees[t] = files
            return j({"sha": t}, 201)
        if rest == "git/blobs":
            import base64
            sha = self._id()
            self.blobs[sha] = "BIN:" + base64.b64decode(body["content"]).decode("latin1")
            return j({"sha": sha}, 201)
        if rest.startswith("contents/"):
            v = self.files_at(full)[rest.removeprefix("contents/")]
            if "raw" not in req.headers.get("accept", ""):
                import base64
                return j({"content": base64.b64encode(v.removeprefix("BIN:").encode("latin1")).decode() + "\n", "encoding": "base64"})
            return httpx.Response(200, text=v)
        if rest == "pages":
            if m == "POST":
                self.pages[full] = {"html_url": f"https://rene.github.io/{self.repos[full]['name']}/", "status": "building"}
            return j(self.pages[full], 201) if full in self.pages else j({"message": "Not Found"}, 404)
        if rest == "commits":
            out, sha = [], self.refs[full]
            while sha:
                c = self.commits[sha]
                out.append({"sha": sha, "html_url": "u", "commit": {"message": c["message"], "author": {"date": "2026-12-05"}}})
                sha = c["parents"][0] if c["parents"] else None
            return j(out)
        return j({"message": f"uventet {m} {p}"}, 500)


@pytest.fixture
def fake(monkeypatch):
    gh = FakeGitHub()
    orig = ab.GitHub.__init__

    def init(self, token, transport=None):
        orig(self, token, transport=httpx.MockTransport(gh))
    monkeypatch.setattr(ab.GitHub, "__init__", init)

    async def secret(db, name):
        return {"github_token": "ghp_test"}.get(name, "")
    monkeypatch.setattr(ab, "secret", secret)
    replies = []

    async def ask(db, messages, *, allow_empty=False, max_tokens=0):
        gh.last_prompt = messages
        return ab.parse_plan(replies.pop(0), allow_empty=allow_empty)
    monkeypatch.setattr(ab, "ask_ai", ask)
    gh.replies = replies
    return gh


@pytest.mark.asyncio
async def test_create_change_undo_flow(fake):
    fake.replies.append(json.dumps({"files": [{"path": "index.html", "content": "<h1>Booking</h1>"},
                                              {"path": "app.js", "content": "console.log(1)"}],
                                    "summary": "En booking-app", "commit": "Første version"}))
    r = await ab.create_app(None, "Rengøring Booking", "Kunder kan booke vinduespudsning")
    assert r["repo"] == "rene/rengoering-booking" and r["target"] == "pages"
    assert r["live"] == "https://rene.github.io/rengoering-booking/"
    assert fake.topics["rene/rengoering-booking"] == [ab.TOPIC]
    assert fake.repos["rene/rengoering-booking"]["private"] is False          # Pages kræver offentligt repo
    files = fake.files_at("rene/rengoering-booking")
    assert files["index.html"] == "<h1>Booking</h1>" and ".nojekyll" in files and "README.md" in files

    with pytest.raises(ab.AppError, match="allerede"):
        await ab.create_app(None, "rengoering booking", "igen")

    fake.replies.append(json.dumps({"files": [{"path": "index.html", "content": "<h1>Book nu</h1>"},
                                              {"path": "app.js", "content": "console.log(1)"}],
                                    "delete": ["README.md"], "summary": "Ny overskrift"}))
    c = await ab.change_app(None, "rene/rengoering-booking", "Skift overskriften til Book nu og fjern README")
    assert c["changed"] == ["index.html"] and c["deleted"] == ["README.md"]   # uændrede filer committes ikke
    prompt = fake.last_prompt[1]["content"]
    assert "=== index.html ===" in prompt and "<h1>Booking</h1>" in prompt
    after = fake.files_at("rene/rengoering-booking")
    assert after["index.html"] == "<h1>Book nu</h1>" and "README.md" not in after

    u = await ab.undo_app(None, "rene/rengoering-booking")
    assert u["undone"] == "Ny overskrift"
    assert fake.files_at("rene/rengoering-booking")["index.html"] == "<h1>Booking</h1>"

    st = await ab.app_status(None, "rene/rengoering-booking")
    assert st["deploy"]["url"].endswith("/rengoering-booking/") and st["commits"][0]["message"].startswith("Fortryd")
    assert [a["repo"] for a in await ab.list_apps(None)] == ["rene/rengoering-booking"]


@pytest.mark.asyncio
async def test_only_own_jarvis_apps_can_be_changed(fake):
    with pytest.raises(ab.AppError, match="egne"):
        await ab.change_app(None, "andre/repo", "ret noget")
    fake.replies.append(json.dumps({"files": [{"path": "index.html", "content": "x"}], "summary": "s"}))
    await ab.create_app(None, "test", "en testapp")
    fake.topics["rene/test"] = []
    with pytest.raises(ab.AppError, match="ikke en Jarvis-app"):
        await ab.change_app(None, "rene/test", "ret noget")
    await ab.adopt_app(None, "rene/test")
    assert ab.TOPIC in fake.topics["rene/test"]


@pytest.mark.asyncio
async def test_publish_from_code_workshop_skips_ai(fake):
    r = await ab.create_app(None, "Min side", "", files={"index.html": "<p>hej</p>", "style.css": "p{}"})
    assert set(r["files"]) == {"index.html", "style.css", ".nojekyll"}
    assert not fake.replies


@pytest.mark.asyncio
async def test_missing_token_is_friendly(monkeypatch):
    async def secret(db, name):
        return ""
    monkeypatch.setattr(ab, "secret", secret)
    with pytest.raises(ab.AppError, match="GitHub-nøgle"):
        await ab.list_apps(None)


@pytest.mark.asyncio
async def test_webstudie_setup_import_and_push(fake):
    st = await ab.setup_status(None)
    assert st["github"] == {"ok": True, "login": "rene", "error": None} and st["vercel"]["ok"] is False

    png = "data:image/png;base64,iVBORw0KGgo="
    r = await ab.create_app(None, "Studie", "", files={"index.html": "<img src='logo.png'>", "logo.png": png})
    files = fake.files_at(r["repo"])
    assert files["logo.png"] == "BIN:\x89PNG\r\n\x1a\n"              # billedet ligger som rigtig binær fil

    got = await ab.read_files(None, "rene/studie")
    assert got["files"]["index.html"] == "<img src='logo.png'>"
    assert got["files"]["logo.png"] == png and got["branch"] == "main"

    p = await ab.push_files(None, "rene/studie", {"index.html": "<h1>Ny</h1>"}, ["README.md"], "Ny forside")
    assert not p["unchanged"] and p["deleted"] == ["README.md"]
    assert fake.files_at("rene/studie")["index.html"] == "<h1>Ny</h1>"
    n = len(fake.commits)
    again = await ab.push_files(None, "rene/studie", {"index.html": "<h1>Ny</h1>"}, [], "igen")
    assert again["unchanged"] and len(fake.commits) == n                  # intet tomt commit

    with pytest.raises(ab.AppError, match="egne"):
        await ab.read_files(None, "andre/x")
    with pytest.raises(ab.AppError):
        await ab.push_files(None, "rene/studie", {"../ud.txt": "x"}, [], "farlig")


@pytest.mark.asyncio
async def test_setup_without_token_explains(monkeypatch):
    async def secret(db, name):
        return ""
    monkeypatch.setattr(ab, "secret", secret)
    st = await ab.setup_status(None)
    assert st["github"]["ok"] is False and "GitHub-nøgle" in st["github"]["error"]


def test_data_url_base64():
    assert ab.data_url_base64("data:image/png;base64,QUJD\n") == "QUJD"
    assert ab.data_url_base64("<p>data:x</p>") is None
    assert ab.data_url_base64("data:text/plain,hej") is None
    assert ab.mime_of("a/B.JPG") == "image/jpeg"
