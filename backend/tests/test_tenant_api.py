"""Multi-bruger: cross-tenant-sikkerhedstests mod den RIGTIGE FastAPI-app med rigtige HTTP-kald.

Kører mod Postgres (TEST_DATABASE_URL) – samme database som i drift (Neon) og selvhostet. SQLite understøttes ikke af
backenden (tidszone-løse tidspunkter), så uden TEST_DATABASE_URL springes testene over. Kræver FastAPI/SQLAlchemy/httpx/aiosqlite
(requirements.txt + requirements-test.txt); springes over hvis de mangler.
"""
import asyncio
import os

import pytest

pytest.importorskip("fastapi")
pytest.importorskip("sqlalchemy")
pytest.importorskip("httpx")
if not os.environ.get("TEST_DATABASE_URL"):
    pytest.skip("Kræver TEST_DATABASE_URL (Postgres)", allow_module_level=True)

import httpx  # noqa: E402
from sqlalchemy import event, func, select, update  # noqa: E402

from app.db.models import Base, Conversation, Project, Task, User  # noqa: E402
from app.db.session import SessionLocal, engine  # noqa: E402
from app.db.tenant import TenantViolation, system_session, user_session  # noqa: E402
from app.core.ratelimit import DEFAULT_WINDOW  # noqa: E402
from app.main import app, bootstrap  # noqa: E402

if engine.url.get_backend_name() == "sqlite":
    @event.listens_for(engine.sync_engine, "connect")
    def _fk_on(dbapi_conn, _):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

PW = "Sikker-adgangskode-42"


def run(coro):
    return asyncio.run(coro)


async def _reset():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    await bootstrap()


def client():
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


async def login(c, email, pw=PW):
    r = await c.post("/api/auth/login", json={"email": email, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


async def make_users():
    async with client() as c:
        admin = await login(c, "ejer@jarvis.test", "Ejer-adgangskode-123")
        for e in ("a@jarvis.test", "b@jarvis.test"):
            r = await c.post("/api/admin/users", json={"email": e, "password": PW}, headers=admin)
            assert r.status_code == 200, r.text
        return admin, await login(c, "a@jarvis.test"), await login(c, "b@jarvis.test")


@pytest.fixture()
def users():
    DEFAULT_WINDOW.hits.clear()  # rate limiteren er aktiv i testene; hvert scenarie starter med et tomt vindue
    run(_reset())
    return run(make_users())


# ------------------------------------------------------------------ HTTP: isolation
def test_users_never_see_each_others_data(users):
    _, A, B = users

    async def scenario():
        async with client() as c:
            conv = (await c.post("/api/conversations", json={"title": "A's hemmelige samtale"}, headers=A)).json()
            task = (await c.post("/api/tasks", json={"title": "A's opgave"}, headers=A)).json()
            proj = (await c.post("/api/projects", json={"name": "A's projekt"}, headers=A)).json()
            mem = await c.post("/api/memory", json={"content": "A kan lide kaffe", "kind": "preference"}, headers=A)
            assert mem.status_code == 200, mem.text
            mem = mem.json()

            # B's lister er tomme
            for path in ("/api/conversations", "/api/tasks", "/api/projects", "/api/memory"):
                r = await c.get(path, headers=B)
                assert r.status_code == 200, (path, r.text)
                body = r.json()
                items = body.get("items", body) if isinstance(body, dict) else body
                assert "A's" not in str(items) and "kaffe" not in str(items), (path, items)

            # B kan hverken læse, ændre eller slette via id-gæt
            assert (await c.get(f"/api/conversations/{conv['id']}", headers=B)).status_code == 404
            await c.patch(f"/api/conversations/{conv['id']}", json={"title": "kapret"}, headers=B)
            await c.delete(f"/api/conversations/{conv['id']}", headers=B)
            await c.patch(f"/api/tasks/{task['id']}", json={"title": "kapret"}, headers=B)
            await c.delete(f"/api/tasks/{task['id']}", headers=B)
            await c.delete(f"/api/projects/{proj['id']}", headers=B)
            await c.delete(f"/api/memory/{mem['id']}", headers=B)

            # A's data er uberørt
            r = await c.get(f"/api/conversations/{conv['id']}", headers=A)
            assert r.status_code == 200 and r.json()["title"] == "A's hemmelige samtale"
            assert "A's opgave" in str((await c.get("/api/tasks", headers=A)).json())
            assert "A's projekt" in str((await c.get("/api/projects", headers=A)).json())
            assert "kaffe" in str((await c.get("/api/memory", headers=A)).json())

            # Overblikket tæller kun egne data
            ov_b = (await c.get("/api/overview", headers=B)).json()
            assert ov_b["open_tasks"] == 0 and ov_b["memories"] == 0
            ov_a = (await c.get("/api/overview", headers=A)).json()
            assert ov_a["open_tasks"] == 1

            # B kan ikke koble sin samtale til A's projekt
            r = await c.post("/api/conversations", json={"title": "x", "project_id": proj["id"]}, headers=B)
            assert r.status_code == 403
    run(scenario())


def test_platform_endpoints_require_super_admin(users):
    admin, A, _ = users

    async def scenario():
        async with client() as c:
            for method, path in [("get", "/api/secrets"), ("get", "/api/security/audit"), ("get", "/api/security/policy"),
                                 ("get", "/api/backups"), ("post", "/api/models"), ("get", "/api/admin/users")]:
                r = await getattr(c, method)(path, headers=A, **({"json": {}} if method == "post" else {}))
                assert r.status_code == 403, (path, r.status_code)
            assert (await c.get("/api/admin/users", headers=admin)).status_code == 200
    run(scenario())


def test_assistant_identity_is_per_user(users):
    _, A, B = users

    async def scenario():
        async with client() as c:
            r = await c.put("/api/auth/assistant", json={"name": "Friday", "personality": "venlig"}, headers=A)
            assert r.status_code == 200 and r.json()["name"] == "Friday"
            assert (await c.get("/api/auth/assistant", headers=A)).json()["name"] == "Friday"
            assert (await c.get("/api/auth/assistant", headers=B)).json()["name"] == "Jarvis"
            assert (await c.put("/api/auth/assistant", json={"enabled_agents": ["hacker"]}, headers=A)).status_code == 400
    run(scenario())


def test_registration_requires_approval_and_hides_existing_emails(users):
    admin, _, _ = users

    async def scenario():
        async with client() as c:
            r1 = await c.post("/api/auth/register", json={"email": "ny@jarvis.test", "password": PW, "assistant_name": "Atlas"})
            r2 = await c.post("/api/auth/register", json={"email": "a@jarvis.test", "password": PW})
            assert r1.status_code == r2.status_code == 200 and r1.json() == r2.json()   # samme svar → ingen afsløring
            assert (await c.post("/api/auth/register", json={"email": "x@jarvis.test", "password": "kort"})).status_code == 400
            r = await c.post("/api/auth/login", json={"email": "ny@jarvis.test", "password": PW})
            assert r.status_code == 403 and "afventer" in r.json()["detail"]
            pending = (await c.get("/api/admin/users?status=pending", headers=admin)).json()
            uid = next(u["id"] for u in pending if u["email"] == "ny@jarvis.test")
            assert (await c.patch(f"/api/admin/users/{uid}", json={"status": "active"}, headers=admin)).status_code == 200
            ny = await login(c, "ny@jarvis.test")
            assert (await c.get("/api/auth/assistant", headers=ny)).json()["name"] == "Atlas"
    run(scenario())


def test_suspension_logs_user_out_immediately(users):
    admin, A, _ = users

    async def scenario():
        async with client() as c:
            assert (await c.get("/api/auth/me", headers=A)).status_code == 200
            uid = (await c.get("/api/auth/me", headers=A)).json()["id"]
            assert (await c.patch(f"/api/admin/users/{uid}", json={"status": "suspended"}, headers=admin)).status_code == 200
            assert (await c.get("/api/auth/me", headers=A)).status_code in (401, 403)
            assert (await c.post("/api/auth/login", json={"email": "a@jarvis.test", "password": PW})).status_code == 403
    run(scenario())


def test_admin_cannot_demote_self_or_last_super_admin(users):
    admin, A, _ = users

    async def scenario():
        async with client() as c:
            me = (await c.get("/api/auth/me", headers=admin)).json()
            assert (await c.patch(f"/api/admin/users/{me['id']}", json={"role": "user"}, headers=admin)).status_code == 403
            a_id = (await c.get("/api/auth/me", headers=A)).json()["id"]
            assert (await c.patch(f"/api/admin/users/{a_id}", json={"role": "super_admin"}, headers=A)).status_code == 403
    run(scenario())


def test_account_deletion_removes_only_own_data(users):
    _, A, B = users

    async def scenario():
        async with client() as c:
            await c.post("/api/tasks", json={"title": "A beholder"}, headers=A)
            await c.post("/api/tasks", json={"title": "B sletter"}, headers=B)
            assert (await c.request("DELETE", "/api/auth/me", json={"password": "forkert-adgangskode"}, headers=B)).status_code == 400
            assert (await c.request("DELETE", "/api/auth/me", json={"password": PW}, headers=B)).status_code == 200
            assert (await c.post("/api/auth/login", json={"email": "b@jarvis.test", "password": PW})).status_code == 401
            assert "A beholder" in str((await c.get("/api/tasks", headers=A)).json())
        async with system_session(SessionLocal) as s:
            titles = [t.title for t in (await s.scalars(select(Task))).all()]
            assert titles == ["A beholder"]
    run(scenario())


def test_login_does_not_reveal_whether_email_exists(users):
    async def scenario():
        async with client() as c:
            r1 = await c.post("/api/auth/login", json={"email": "findes-ikke@jarvis.test", "password": "Forkert-123456"})
            r2 = await c.post("/api/auth/login", json={"email": "a@jarvis.test", "password": "Forkert-123456"})
            assert r1.status_code == r2.status_code == 401 and r1.json() == r2.json()
    run(scenario())


# ------------------------------------------------------------------ Datalaget direkte
def test_orm_layer_scopes_get_count_bulk_and_blocks_foreign_writes(users):
    async def scenario():
        async with system_session(SessionLocal) as s:
            a = await s.scalar(select(User).where(User.email == "a@jarvis.test"))
            b = await s.scalar(select(User).where(User.email == "b@jarvis.test"))
        async with user_session(SessionLocal, a.id) as sa:
            sa.add_all([Task(title="a1"), Task(title="a2"), Conversation(title="a-samtale")])
            await sa.commit()
            a_task = await sa.scalar(select(Task).where(Task.title == "a1"))
        async with user_session(SessionLocal, b.id) as sb:
            sb.add(Task(title="b1"))
            await sb.commit()
            assert await sb.get(Task, a_task.id) is None                                     # session.get
            assert await sb.scalar(select(func.count()).select_from(Task)) == 1               # count via select_from
            await sb.execute(update(Task).values(title="overskrevet"))                       # bulk update
            await sb.commit()
            with pytest.raises(TenantViolation):                                             # oprette for en anden
                sb.add(Task(title="snyd", user_id=a.id))
                await sb.flush()
            await sb.rollback()
        async with user_session(SessionLocal, a.id) as sa:
            assert sorted(t.title for t in (await sa.scalars(select(Task))).all()) == ["a1", "a2"]  # bulk ramte ikke A
        async with SessionLocal() as anon:                                                    # lukket som standard
            for stmt in (select(Task), select(func.count()).select_from(Task), select(Task.title),
                         select(func.count(Task.id)), update(Task).values(title="x"),
                         select(Conversation.id).join(Task, Task.user_id == Conversation.user_id),
                         select(User.id).where(User.id.in_(select(Task.user_id)))):
                with pytest.raises(TenantViolation):
                    await anon.execute(stmt)
            assert await anon.scalar(select(func.count()).select_from(User)) >= 3          # ikke-ejede tabeller er åbne
        async with system_session(SessionLocal) as s:
            assert await s.scalar(select(func.count()).select_from(Task)) == 3
    run(scenario())


def test_ownership_cannot_be_transferred(users):
    async def scenario():
        async with system_session(SessionLocal) as s:
            a = await s.scalar(select(User).where(User.email == "a@jarvis.test"))
            b = await s.scalar(select(User).where(User.email == "b@jarvis.test"))
        async with user_session(SessionLocal, a.id) as sa:
            p = Project(name="flyt mig")
            sa.add(p)
            await sa.commit()
            p.user_id = b.id
            with pytest.raises(TenantViolation):
                await sa.flush()
    run(scenario())


def test_login_rate_limit_is_active(users):
    async def scenario():
        DEFAULT_WINDOW.hits.clear()
        async with client() as c:
            # Forskellige e-mails, så det er IP-loftet der måles – ikke kontolåsen (5 forsøg pr. konto)
            codes = [(await c.post("/api/auth/login", json={"email": f"x{i}@jarvis.test", "password": "Forkert-123456"})).status_code
                     for i in range(11)]
            assert codes[:10] == [401] * 10 and codes[10] == 429
    run(scenario())


def test_super_admin_manages_users_and_each_gets_own_assistant(users):
    admin, A, B = users

    async def scenario():
        async with client() as c:
            r = await c.post("/api/admin/users", json={"email": "lise@jarvis.test", "password": PW, "display_name": "Lise",
                                                       "assistant_name": "Nova"}, headers=admin)
            assert r.status_code == 200 and r.json()["status"] == "active"
            uid = r.json()["id"]
            lise = await login(c, "lise@jarvis.test")
            assert (await c.get("/api/auth/assistant", headers=lise)).json()["name"] == "Nova"
            assert (await c.get("/api/auth/assistant", headers=A)).json()["name"] == "Jarvis"
            # navn og rolle kan ændres; listen viser sidste login
            r = await c.patch(f"/api/admin/users/{uid}", json={"display_name": "  Lise H. ", "role": "org_admin"}, headers=admin)
            assert r.status_code == 200 and r.json()["name"] == "Lise H." and r.json()["role"] == "org_admin"
            assert (await c.patch(f"/api/admin/users/{uid}", json={"display_name": " "}, headers=admin)).status_code == 400
            row = next(u for u in (await c.get("/api/admin/users", headers=admin)).json() if u["id"] == uid)
            assert row["last_login"]
            # kun ejeren kan slette – ikke en almindelig bruger, ikke sig selv
            assert (await c.delete(f"/api/admin/users/{uid}", headers=A)).status_code == 403
            me = (await c.get("/api/auth/me", headers=admin)).json()
            assert (await c.delete(f"/api/admin/users/{me['id']}", headers=admin)).status_code == 403
            await c.post("/api/tasks", json={"title": "Lises opgave"}, headers=lise)
            assert (await c.delete(f"/api/admin/users/{uid}", headers=admin)).status_code == 200
            assert (await c.get("/api/auth/me", headers=lise)).status_code in (401, 403)
            assert (await c.post("/api/auth/login", json={"email": "lise@jarvis.test", "password": PW})).status_code == 401
            assert (await c.delete(f"/api/admin/users/{uid}", headers=admin)).status_code == 404
        async with system_session(SessionLocal) as db:
            assert not (await db.scalars(select(Task).where(Task.title == "Lises opgave"))).all()
    run(scenario())


def test_owner_can_read_user_data_and_user_sees_it_was_read(users):
    admin, A, B = users

    async def scenario():
        async with client() as c:
            await c.put("/api/sync/conversations", json={"base_rev": 0, "data": [{"id": "k1", "title": "A's samtale"}]}, headers=A)
            await c.post("/api/tasks", json={"title": "A's opgave"}, headers=A)
            await c.post("/api/tasks", json={"title": "B's opgave"}, headers=B)
            a_id = (await c.get("/api/auth/me", headers=A)).json()["id"]
            assert (await c.get("/api/auth/data-access", headers=A)).json() == []
            # kun ejeren – ikke andre brugere
            assert (await c.get(f"/api/admin/users/{a_id}/data", headers=B)).status_code == 403
            r = await c.get(f"/api/admin/users/{a_id}/data", headers=admin)
            assert r.status_code == 200, r.text
            d = r.json()
            assert d["account"]["email"] == "a@jarvis.test"
            titles = [t["title"] for t in d["data"]["tasks"]]
            assert "A's opgave" in titles and "B's opgave" not in titles
            assert any(x["collection"] == "conversations" and x["data"][0]["title"] == "A's samtale" for x in d["data"]["sync_docs"])
            assert "password_hash" not in str(d)
            seen = (await c.get("/api/auth/data-access", headers=A)).json()
            assert len(seen) == 1 and seen[0]["by"].startswith("admin:")
            assert (await c.get("/api/auth/data-access", headers=B)).json() == []
            assert (await c.get("/api/admin/users/999999/data", headers=admin)).status_code == 404
    run(scenario())


def test_invite_link_lets_user_choose_password_and_logs_in(users):
    admin, A, _ = users

    async def scenario():
        async with client() as c:
            r = await c.post("/api/admin/users", json={"email": "kim@jarvis.test", "display_name": "Kim"}, headers=admin)
            assert r.status_code == 200, r.text
            tok, uid = r.json()["invite_token"], r.json()["id"]
            # uden adgangskode kan man ikke logge ind endnu
            assert (await c.post("/api/auth/login", json={"email": "kim@jarvis.test", "password": PW})).status_code == 401
            chk = await c.post("/api/auth/invite/check", json={"token": tok})
            assert chk.json() == {"email": "kim@jarvis.test", "name": "Kim"}
            assert (await c.post("/api/auth/invite/accept", json={"token": tok, "new_password": "kort"})).status_code == 400
            ok = await c.post("/api/auth/invite/accept", json={"token": tok, "new_password": PW})
            assert ok.status_code == 200 and ok.json()["user"]["email"] == "kim@jarvis.test"
            kim = {"Authorization": f"Bearer {ok.json()['access_token']}"}
            assert (await c.get("/api/auth/me", headers=kim)).status_code == 200
            # brugt link virker ikke igen; nyt link annullerer det gamle
            assert (await c.post("/api/auth/invite/accept", json={"token": tok, "new_password": PW})).status_code == 400
            t1 = (await c.post(f"/api/admin/users/{uid}/invite", headers=admin)).json()["invite_token"]
            t2 = (await c.post(f"/api/admin/users/{uid}/invite", headers=admin)).json()["invite_token"]
            assert (await c.post("/api/auth/invite/check", json={"token": t1})).status_code == 400
            assert (await c.post("/api/auth/invite/check", json={"token": t2})).status_code == 200
            assert (await c.post(f"/api/admin/users/{uid}/invite", headers=A)).status_code == 403
            # nyt link brugt som "glemt adgangskode": gamle sessioner logges ud
            assert (await c.post("/api/auth/invite/accept", json={"token": t2, "new_password": "Endnu-en-kode-123"})).status_code == 200
            assert (await c.get("/api/auth/me", headers=kim)).status_code == 401
            assert (await c.post("/api/auth/login", json={"email": "kim@jarvis.test", "password": "Endnu-en-kode-123"})).status_code == 200
    run(scenario())


def test_owner_controls_features_per_user_and_server_enforces_them(users):
    admin, A, _ = users

    async def scenario():
        async with client() as c:
            a_id = (await c.get("/api/auth/me", headers=A)).json()["id"]
            assert (await c.get("/api/auth/me", headers=A)).json()["features"] is None        # alt som standard
            assert (await c.get("/api/jobs", headers=A)).status_code == 200
            feats = [f["key"] for f in (await c.get("/api/admin/features", headers=admin)).json()]
            assert "agents" in feats and "mail" in feats
            assert (await c.patch(f"/api/admin/users/{a_id}", json={"features": ["hacker"]}, headers=admin)).status_code == 400
            r = await c.patch(f"/api/admin/users/{a_id}", json={"features": ["firma", "byggeri"]}, headers=admin)
            assert r.status_code == 200 and r.json()["features"] == ["byggeri", "firma"]
            assert (await c.get("/api/auth/me", headers=A)).json()["features"] == ["byggeri", "firma"]
            r = await c.get("/api/jobs", headers=A)
            assert r.status_code == 403 and "agenter" in r.json()["detail"]
            assert (await c.get("/api/company", headers=A)).status_code == 403
            assert (await c.get("/api/mail/account", headers=A)).status_code == 403
            assert (await c.get("/api/sync", headers=A)).status_code == 200                  # egne data virker altid
            assert (await c.get("/api/jobs", headers=admin)).status_code == 200               # ejeren har altid alt
            # brugeren kan ikke selv give sig adgang
            await c.patch("/api/auth/me", json={"preferences": {"x": 1}, "features": None}, headers=A)
            assert (await c.get("/api/auth/me", headers=A)).json()["features"] == ["byggeri", "firma"]
            r = await c.patch(f"/api/admin/users/{a_id}", json={"all_features": True}, headers=admin)
            assert r.json()["features"] is None
            assert (await c.get("/api/jobs", headers=A)).status_code == 200
    run(scenario())


def test_usage_overview_and_logout_everywhere(users):
    admin, A, B = users

    async def scenario():
        async with client() as c:
            await c.put("/api/sync/conversations", json={"base_rev": 0, "data": [
                {"id": "k1", "title": "x", "messages": [{"role": "user", "content": "hej"}, {"role": "assistant", "content": "hej"},
                                                       {"role": "user", "content": "igen"}]}]}, headers=A)
            a_id = (await c.get("/api/auth/me", headers=A)).json()["id"]
            u = (await c.get(f"/api/admin/users/{a_id}/usage", headers=admin)).json()
            assert u["counts"]["conversations"] == 1 and u["messages"] == 2
            assert u["devices"] and u["last_login"] and u["ai_30d"]["calls"] == 0
            assert "hej" not in str(u)                                                          # ingen indhold
            assert (await c.get(f"/api/admin/users/{a_id}/usage", headers=B)).status_code == 403
            assert (await c.post(f"/api/admin/users/{a_id}/logout", headers=admin)).status_code == 200
            assert (await c.get("/api/auth/me", headers=A)).status_code == 401
    run(scenario())


def test_business_and_markets_follow_the_firma_feature(users):
    admin, A, _ = users

    async def scenario():
        async with client() as c:
            a_id = (await c.get("/api/auth/me", headers=A)).json()["id"]
            await c.patch(f"/api/admin/users/{a_id}", json={"features": ["byggeri"]}, headers=admin)
            assert (await c.post("/api/business/idea", json={"ide": "x"}, headers=A)).status_code == 403
            assert (await c.get("/api/markets/analyze?symbol=AAPL", headers=A)).status_code == 403
    run(scenario())
