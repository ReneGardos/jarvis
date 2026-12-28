"""Den fælles mailtjeneste: adressekontrol, tilladelser, CC/BCC og at der kun findes ÉN vej til at sende mail."""
import asyncio
import pathlib
import re

import pytest

from app.core.policy import PolicyConfig, Risk
from app.services import email_service as E
from app.services import mail as M
from app.tools.framework import Tool, ToolContext, ToolRegistry


def test_addresses_are_validated_and_normalized():
    for ok in ("rene@example.dk", "Lone.J+tag@firma.co.uk", "info@blåbær.dk", "x@ex-ample.dk"):
        assert E.is_valid(ok), ok
    for bad in ("", "a@b", "a@@b.dk", ".a@b.dk", "a..b@c.dk", "x@-bad.dk", "mellem rum@x.dk", "x@y.d"):
        assert not E.is_valid(bad), bad
    assert E.normalize("Lone@Firma.DK") == "Lone@firma.dk"
    assert E.parse_list("Lone <lone@x.dk>; ole@y.dk, ") == ["lone@x.dk", "ole@y.dk"]


def test_recipients_remove_duplicates_across_fields_and_reject_bad():
    r = E.recipients("Lone <lone@x.dk>; ole@Y.DK", ["ole@y.dk", "kim@z.dk"], "lone@x.dk")
    assert r["to"] == ["lone@x.dk", "ole@y.dk"] and r["cc"] == ["kim@z.dk"] and r["bcc"] == []
    assert set(r["duplicates"]) == {"ole@y.dk", "lone@x.dk"}
    with pytest.raises(E.EmailError, match="bad"):
        E.recipients(["x@y.dk", "bad"])
    with pytest.raises(E.EmailError, match="Mangler"):
        E.recipients([], ["kim@z.dk"])
    with pytest.raises(E.EmailError, match="Ugyldige tegn"):
        E.recipients(["x@y.dk\r\nBcc: alle@z.dk"])
    with pytest.raises(E.EmailError, match="Højst"):
        E.recipients([f"a{i}@x.dk" for i in range(51)])


def test_only_approved_reasons_may_send():
    assert E.ACTIONS == {"read": "allow", "analyze": "allow", "draft": "allow", "send": "approve", "forward": "approve", "delete": "approve"}
    assert E.check_basis("draft", "") == "allowed"
    assert E.check_basis("send", "user") == "user" and E.check_basis("send", "approval:7") == "approval:7"
    assert E.check_basis("send", "standing:agent_known_contacts") == "standing:agent_known_contacts"
    for bad in ("", "policy:allow", "policy:allow_auto", "approval:x", "standing:alt", "agent", "USER "):
        with pytest.raises(E.EmailPermissionError):
            E.check_basis("send", bad)
    for act in ("forward", "delete"):
        with pytest.raises(E.EmailPermissionError):
            E.check_basis(act, "")
    with pytest.raises(E.EmailPermissionError, match="ikke slået til"):
        E.check_basis("send", "standing:jobs", granted={})
    assert E.check_basis("send", "standing:jobs", granted={"jobs": {"enabled": True}}) == "standing:jobs"
    assert E.CLIENT_STANDING == {"jobs", "auto_reply"}   # appen kan aldrig selv påberåbe sig agent-tilladelsen
    with pytest.raises(E.EmailPermissionError, match="Automatiske svar"):
        E.check_basis("send", "standing:auto_reply", granted={"jobs": {"enabled": True}})


def test_message_has_cc_and_bcc():
    m = M.build_message(sender="a@b.dk", display_name="", to=["c@d.dk"], cc=["e@f.dk"], bcc=["g@h.dk"], subject="s", text="t")
    assert m["Cc"] == "e@f.dk" and m["Bcc"] == "g@h.dk"
    with pytest.raises(M.MailError):
        M.build_message(sender="a@b.dk", display_name="", to=["c@d.dk"], cc=["e@f.dk\nX: y"], subject="s", text="t")


def test_framework_sets_basis_that_the_model_cannot_choose():
    seen = []

    async def handler(ctx, a):
        seen.append(ctx.basis)
        return "ok"

    async def guard_ok(ctx, a):
        return True, "kendt"

    async def ask(ctx, tool, args, reason):
        return 99
    reg = ToolRegistry()
    reg.register(Tool("send_x", "", {}, Risk.EXTERNAL, handler, auto_ok=guard_ok))
    reg.register(Tool("note_x", "", {}, Risk.WRITE_LOCAL, handler))

    async def go():
        # agent: venter på godkendelse – handleren kører ikke
        r = await reg.execute(ToolContext(actor="agent", request_approval=ask), "send_x", {"basis": "user"})
        assert r["pending_approval"] == 99 and not seen
        # godkendt af brugeren
        await reg.execute(ToolContext(actor="user", approval_id=99), "send_x", {})
        # autonom agent med vagt
        await reg.execute(ToolContext(actor="agent", policy=PolicyConfig(autonomy="auto")), "send_x", {})
        # almindelig lokal skrivning
        await reg.execute(ToolContext(actor="agent"), "note_x", {"basis": "user"})
    asyncio.run(go())
    assert seen == ["approval:99", "standing:agent_known_contacts", "policy:allow"]
    with pytest.raises(E.EmailPermissionError):
        E.check_basis("send", seen[-1])            # en "tilladt" lokal handling kan ikke sende mail


ROOT = pathlib.Path(__file__).resolve().parents[2]


def _hits(rx: str, base: str, glob: str) -> set[str]:
    pat = re.compile(rx)
    return {str(p.relative_to(ROOT)) for p in (ROOT / base).rglob(glob)
            if "tests" not in p.parts and "node_modules" not in p.parts and pat.search(p.read_text(errors="ignore"))}


def test_second_scan_one_email_path():
    """Global verifikation: ingen skjulte eller dobbelte afsendelsesveje."""
    # SMTP kun i den fælles transport (mail.py) og Jarvis' egen systemafsender (notify.py – dokumenteret undtagelse)
    assert _hits(r"smtplib", "backend/app", "*.py") == {"backend/app/services/mail.py", "backend/app/services/notify.py"}
    # Udbydernes send-/kladde-API'er kun i email_service
    assert _hits(r"messages/send|/sendMail|/drafts\"|create_draft", "backend/app", "*.py") == {"backend/app/services/email_service.py"}
    # SMTP-afsendelse af brugerens konti og deliver() bruges kun af den fælles tjeneste, mail-ruten og agent-værktøjerne
    assert _hits(r"\bM\.send\(|\bM\.save_draft\(", "backend/app", "*.py") == {"backend/app/services/email_service.py"}
    assert _hits(r"\bE\.deliver\(", "backend/app", "*.py") == {"backend/app/api/routes/mail.py", "backend/app/tools/builtin.py",
                                                                   "backend/app/services/jobagent.py"}      # jobsøgning, se testen nedenfor
    # appen: kun account.js kalder /api/mail/send og /api/mail/draft
    assert _hits(r"[\"'`]/api/mail/(send|draft)", "lite", "*.js") == {"lite/account.js"}


def test_jobagent_only_sends_with_the_job_permission():
    """Jobagenten sender selv, men kun med brugerens stående tilladelse til jobsøgning – eller når brugeren selv trykker Send."""
    src = (ROOT / "backend/app/services/jobagent.py").read_text()
    assert set(re.findall(r"basis(?:: str)?\s*=\s*[\"']([^\"']+)[\"']", src)) == {"standing:jobs"}
    assert len(re.findall(r"\bE\.deliver\(", src)) == len(re.findall(r"E\.deliver\(db, uid, req, mode=\"(?:send|draft)\"", src)) == 3
    route = (ROOT / "backend/app/api/routes/jobagent.py").read_text()
    assert re.findall(r"basis\s*=\s*[\"']([^\"']+)[\"']", route) == ["user"] and "if not body.confirm" in route
    with pytest.raises(E.EmailPermissionError):
        E.check_basis("send", "standing:jobs", granted={})
    assert E.check_basis("send", "standing:jobs", granted={"jobs": {"enabled": True}}) == "standing:jobs"
