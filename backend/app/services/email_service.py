"""Den fælles mailtjeneste. ALT i Jarvis, der sender eller laver kladder, går gennem `deliver()` herfra:
mail-siden, svar, faktura, leads, jobansøgninger, chatten og server-agenterne.

Ét sted for
* adressekontrol (gyldige, ingen dubletter, højst 50 modtagere, ingen header-indsprøjtning),
* udbydere: hovedkonto (IMAP/SMTP), ekstra IMAP-konti, Gmail (Googles API med brugerens eget login),
  Outlook / Microsoft 365 (Graph). Composio-konti kan kun læses,
* valg af afsenderkonto (`from_account`), CC/BCC, vedhæftninger, kladder og leveringsstatus,
* tilladelser: læse, analysere og lave kladder må alle; at sende, videresende og slette kræver godkendelse,
* audit: hver kladde og hver afsendelse logges med begrundelsen (`basis`).

`basis` – hvorfor en afsendelse er tilladt. Kun disse værdier accepteres:
  "user"                          brugeren trykkede Send og bekræftede (direkte i appen)
  "approval:<id>"                 brugeren godkendte en agents forslag i Godkendelser
  "standing:agent_known_contacts" agent i autonom tilstand, modtageren er kendt, under dagsloftet (sat af værktøjsrammen)
  "standing:mk_consented"         nyhedsbrev til en modtager med samtykke, frigivet af brugeren (marketing/mailing.py)
  "standing:jobs"                 jobsøgningens automatiske afsendelse – kun hvis brugeren har slået den til på serveren
Alt andet afvises – også fra agenter, der prøver at sende "selv".
"""
from __future__ import annotations

import base64
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from email.utils import getaddresses

from app.services import mail as M

# ------------------------------------------------------------------ tilladelser
ACTIONS = {"read": "allow", "analyze": "allow", "draft": "allow", "send": "approve", "forward": "approve", "delete": "approve"}
STANDING = {
    "jobs": "Jobsøgning må sende ansøgninger selv (højst dagens maksimum)",
    "agent_known_contacts": "Autonome agenter må skrive til kendte kontakter (dagsloft)",
    "mk_consented": "SUCCESS MARKETING må sende nyhedsbreve til modtagere med samtykke (niveau 3, frigivet af brugeren)",
    "auto_reply": "Jarvis må svare selv på mails fra kendte kontakter (kunder, medarbejdere, betroede) – kun svar, dagsloft",
}
CLIENT_STANDING = {"jobs", "auto_reply"}           # de stående tilladelser appen selv må påberåbe sig – resten sættes af serveren
JOBS_DAILY_MAX = 30
MAX_RECIPIENTS = 50


class EmailError(Exception):
    """Fejl, der vises ærligt til brugeren."""


class EmailPermissionError(EmailError):
    """Handlingen kræver en godkendelse, der ikke er givet."""


def needs_approval(action: str) -> bool:
    return ACTIONS.get(action, "approve") == "approve"


def check_basis(action: str, basis: str, *, granted: dict | None = None) -> str:
    """Returnerer den normaliserede begrundelse eller rejser EmailPermissionError. Ren funktion."""
    if not needs_approval(action):
        return basis or "allowed"
    b = (basis or "").strip()
    if b == "user" or re.fullmatch(r"approval:\d{1,12}", b):
        return b
    if b.startswith("standing:"):
        scope = b.split(":", 1)[1]
        if scope not in STANDING:
            raise EmailPermissionError(f"Ukendt stående tilladelse: {scope}")
        if scope in ("agent_known_contacts", "mk_consented"):
            return b                        # sættes kun af serveren: værktøjsrammen hhv. marketing/mailing.py (efter samtykkekontrol)
        if not (granted or {}).get(scope, {}).get("enabled"):
            raise EmailPermissionError("Automatisk afsendelse er ikke slået til – slå den til under Jobsøgning" if scope == "jobs"
                                       else "Automatiske svar er ikke slået til – slå dem til under Mail → Jarvis svarer")
        return b
    raise EmailPermissionError("Afsendelse kræver din godkendelse")


# ------------------------------------------------------------------ adresser
_LOCAL = r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*"
_LABEL = r"[^\W_](?:[\w-]{0,61}[^\W_])?"
EMAIL_RE = re.compile(rf"^{_LOCAL}@(?:{_LABEL}\.)+[^\W\d_]{{2,24}}$", re.UNICODE)


def is_valid(addr: str) -> bool:
    a = (addr or "").strip()
    return 3 <= len(a) <= 254 and len(a.split("@")[0]) <= 64 and bool(EMAIL_RE.match(a))


def parse_list(value) -> list[str]:
    """'Lone <lone@x.dk>; ole@y.dk' eller en liste → rene adresser (rækkefølge bevaret). Ren funktion."""
    items = value if isinstance(value, (list, tuple)) else [value]
    raw: list[str] = []
    for it in items:
        s = str(it or "")
        if re.search(r"[\r\n]", s):
            raise EmailError("Ugyldige tegn i modtager")
        raw.append(s.replace(";", ","))
    return [a.strip() for _, a in getaddresses(raw) if a.strip()]


def normalize(addr: str) -> str:
    """Domænet med små bogstaver (lokaldelen bevares – den er teknisk forskel på store/små)."""
    a = addr.strip()
    if "@" not in a:
        return a
    local, dom = a.rsplit("@", 1)
    return f"{local}@{dom.lower()}"


def recipients(to, cc=None, bcc=None) -> dict:
    """Kontrol af alle modtagerfelter. Dubletter fjernes (også på tværs: står en i Til, fjernes den fra CC/BCC).
    Rejser EmailError med alle ugyldige adresser. Ren funktion."""
    out: dict[str, list[str]] = {"to": [], "cc": [], "bcc": []}
    seen: set[str] = set()
    bad: list[str] = []
    dupes: list[str] = []
    for key, val in (("to", to), ("cc", cc), ("bcc", bcc)):
        for a in parse_list(val or []):
            n = normalize(a)
            if not is_valid(n):
                bad.append(a)
                continue
            if n.lower() in seen:
                dupes.append(n)
                continue
            seen.add(n.lower())
            out[key].append(n)
    if bad:
        raise EmailError("Ugyldig mailadresse: " + ", ".join(bad[:5]))
    if not out["to"]:
        raise EmailError("Mangler modtager")
    if sum(len(v) for v in out.values()) > MAX_RECIPIENTS:
        raise EmailError(f"Højst {MAX_RECIPIENTS} modtagere i én mail")
    out["duplicates"] = dupes
    return out


# ------------------------------------------------------------------ anmodning og konti
@dataclass
class EmailRequest:
    to: list[str]
    subject: str = ""
    text: str = ""
    cc: list[str] = field(default_factory=list)
    bcc: list[str] = field(default_factory=list)
    attachments: list[dict] = field(default_factory=list)
    reply_to_uid: str = ""          # "kilde|id" (fra den samlede indbakke) eller et IMAP-uid på hovedkontoen
    from_account: str = ""          # kontoens id fra accounts(); tom = den konto, svaret hører til, ellers standard


async def accounts(db, user_id: int) -> list[dict]:
    """Konti der kan sende eller lave kladder. Første konto med can_send er standard."""
    from app.services import hub as H
    out: list[dict] = []
    main = await M.account_cfg(db)
    if main:
        out.append({"id": "main", "address": main["email"], "kind": "imap", "label": f"{main['email']} (hovedkonto)",
                    "can_send": True, "can_draft": True})
    for c in await H._conns(user_id):
        if c.get("status") not in (None, "ok"):
            continue
        kind, via = c.get("kind"), c.get("via")
        if kind not in ("imap", "gmail", "outlook"):
            continue
        addr = c.get("account") or ""
        ok = via != "composio"
        name = {"imap": "IMAP", "gmail": "Gmail", "outlook": "Outlook"}[kind]
        out.append({"id": c["id"], "address": addr, "kind": kind, "label": f"{addr or c.get('name', '')} ({name})",
                    "can_send": ok, "can_draft": ok})
    first = next((a for a in out if a["can_send"]), None)
    for a in out:
        a["default"] = a is first
    return out


def _pick(accts: list[dict], req: EmailRequest, reply_source: str) -> dict:
    if req.from_account:
        a = next((x for x in accts if x["id"] == req.from_account), None)
        if not a:
            raise EmailError("Afsenderkontoen findes ikke længere")
        return a
    if reply_source:
        a = next((x for x in accts if x["id"] == reply_source), None)
        if a:
            return a
    a = next((x for x in accts if x.get("default")), None)
    if not a:
        raise LookupError("Ingen mailkonto forbundet, der kan sende")
    return a


# ------------------------------------------------------------------ udbydere (kan erstattes i test)
async def _conn(user_id: int, cid: str) -> dict:
    from app.services import hub as H
    c = next((x for x in await H._conns(user_id) if x["id"] == cid), None)
    if not c:
        raise EmailError("Kontoen findes ikke længere")
    return c


async def _token(user_id: int, conn: dict) -> str:
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    from app.services import connect as C
    async with system_session(SessionLocal) as db:
        return await C.fresh_token(db, user_id, conn)


async def http_post(url: str, token: str, body: dict) -> tuple[int, dict]:
    """POST med brugerens eget login (Google/Microsoft). Erstattes i test."""
    from app.services import connect as C
    async with await C._http() as client:
        r = await client.post(url, json=body, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
    try:
        data = r.json() if r.content else {}
    except ValueError:
        data = {}
    return r.status_code, data if isinstance(data, dict) else {}


GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me"
GRAPH = "https://graph.microsoft.com/v1.0/me"


async def _gmail(user_id: int, conn: dict, msg, thread_id: str, draft: bool) -> dict:
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode().rstrip("=")
    body = {"raw": raw, **({"threadId": thread_id} if thread_id else {})}
    url, payload = (f"{GMAIL}/drafts", {"message": body}) if draft else (f"{GMAIL}/messages/send", body)
    status, data = await http_post(url, await _token(user_id, conn), payload)
    if status in (401, 403):
        raise PermissionError("Google gav ikke lov – log ind med Google igen under Forbindelser")
    if status >= 400:
        raise EmailError(f"Gmail svarede {status}: {str((data.get('error') or {}).get('message') or '')[:120]}")
    mid = str((data.get("message") or {}).get("id") or data.get("id") or "")
    url = f"https://mail.google.com/mail/#drafts/{mid}" if draft and mid else (f"https://mail.google.com/mail/#all/{mid}" if mid else "")
    return {"message_id": mid, "url": url}


async def _gmail_mcp_draft(db, user_id: int, conn: dict, req: EmailRequest, rc: dict, subject: str, src: str, ruid: str) -> dict:
    """Reserve: kladde gennem Googles Gmail-MCP (virker med det login, Jarvis altid har haft)."""
    from app.services import hub as H
    args: dict = {"to": rc["to"], "subject": subject, "body": req.text}
    if rc["cc"]:
        args["cc"] = rc["cc"]
    if rc["bcc"]:
        args["bcc"] = rc["bcc"]
    if ruid and conn["id"] == src:
        orig = await H.read(db, user_id, src, ruid)
        if orig.get("gmail_message_id"):
            args["replyToMessageId"] = orig["gmail_message_id"]
    files = [{"filename": str(a.get("filename") or "bilag")[:100], "mimeType": str(a.get("mime") or "application/pdf"),
              "content": str(a.get("content_b64") or "")} for a in req.attachments[:5] if a.get("content_b64")]
    if files:
        args["attachments"] = files
    data = await H._mcp_call(user_id, conn, "create_draft", args)
    return {"message_id": str(data.get("id") or ""), "url": str(data.get("viewUrl") or "")}


def _graph_msg(req: EmailRequest, rc: dict, subject: str) -> dict:
    addr = lambda xs: [{"emailAddress": {"address": a}} for a in xs]  # noqa: E731
    m = {"subject": subject, "body": {"contentType": "Text", "content": req.text},
         "toRecipients": addr(rc["to"]), "ccRecipients": addr(rc["cc"]), "bccRecipients": addr(rc["bcc"])}
    if req.attachments:
        m["attachments"] = [{"@odata.type": "#microsoft.graph.fileAttachment", "name": str(a.get("filename") or "bilag")[:100],
                             "contentType": str(a.get("mime") or "application/pdf"), "contentBytes": str(a.get("content_b64") or "")}
                            for a in req.attachments[:5] if a.get("content_b64")]
    return m


async def _outlook(user_id: int, conn: dict, req: EmailRequest, rc: dict, subject: str, reply_id: str, draft: bool) -> dict:
    token = await _token(user_id, conn)
    msg = _graph_msg(req, rc, subject)
    if draft:
        status, data = await http_post(f"{GRAPH}/messages", token, msg)
    elif reply_id and not req.attachments:
        status, data = await http_post(f"{GRAPH}/messages/{reply_id}/reply", token,
                                       {"message": {k: msg[k] for k in ("toRecipients", "ccRecipients", "bccRecipients")}, "comment": req.text})
    else:
        status, data = await http_post(f"{GRAPH}/sendMail", token, {"message": msg, "saveToSentItems": True})
    if status in (401, 403):
        raise PermissionError("Microsoft gav ikke lov til at sende – log ind med Microsoft igen under Forbindelser")
    if status >= 400:
        raise EmailError(f"Microsoft svarede {status}")
    return {"message_id": str(data.get("id") or ""), "url": str(data.get("webLink") or "")}


# ------------------------------------------------------------------ hovedindgangen
async def granted(db, user_id: int) -> dict:
    from app.db.models import User
    u = await db.get(User, user_id)
    return dict(((u.preferences or {}).get("mail_permissions") or {}) if u else {})


async def set_standing(db, user_id: int, scope: str, enabled: bool, daily_max: int | None = None) -> dict:
    from sqlalchemy.orm.attributes import flag_modified

    from app.db.models import User
    if scope not in CLIENT_STANDING:
        raise EmailPermissionError("Den tilladelse kan ikke slås til herfra")
    u = await db.get(User, user_id)
    prefs = dict(u.preferences or {})
    perms = dict(prefs.get("mail_permissions") or {})
    perms[scope] = {"enabled": bool(enabled), "daily_max": max(1, min(int(daily_max or 5), JOBS_DAILY_MAX)),
                    "at": datetime.now(timezone.utc).isoformat()}
    prefs["mail_permissions"] = perms
    u.preferences = prefs
    flag_modified(u, "preferences")
    await db.commit()
    return perms


async def _sent_today(db, user_id: int, basis: str) -> int:
    from sqlalchemy import func, select

    from app.db.models import AuditLog
    start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    return int(await db.scalar(select(func.count(AuditLog.id)).where(
        AuditLog.user_id == user_id, AuditLog.action == "mail.send", AuditLog.decision == basis, AuditLog.ts >= start)) or 0)


async def deliver(db, user_id: int, req: EmailRequest, *, mode: str = "send", basis: str = "", actor: str = "user") -> dict:
    """Send eller gem som kladde. Returnerer {ok, status: sent|draft, draft, subject, account, provider, message_id, url,
    duplicates, note}. Rejser EmailError / EmailPermissionError / LookupError."""
    from app.services import hub as H
    from app.services.audit import audit
    if mode not in ("send", "draft"):
        raise EmailError("Ukendt handling")
    perms = await granted(db, user_id) if mode == "send" else {}
    why = check_basis(mode, basis, granted=perms)
    if mode == "send" and why in ("standing:jobs", "standing:auto_reply"):
        scope = why.split(":", 1)[1]
        cap = int((perms.get(scope) or {}).get("daily_max") or 5)
        if await _sent_today(db, user_id, why) >= cap:
            raise EmailPermissionError(f"Dagens maksimum på {cap} automatiske {'ansøgninger' if scope == 'jobs' else 'svar'} er nået")
    rc = recipients(req.to, req.cc, req.bcc)
    if mode == "send" and why == "standing:auto_reply":
        # Automatiske svar: KUN som svar på en mail, og KUN til kendte kontakter (alle modtagere, også CC/BCC)
        if not req.reply_to_uid:
            raise EmailPermissionError("Automatiske svar må kun svare på en mail")
        from app.services import company as C
        known = await C.known_contacts(db)
        unknown = [a for a in rc["to"] + rc["cc"] + rc["bcc"] if C.norm_contact(a) not in known]
        if unknown:
            raise EmailPermissionError(f"Ukendt modtager – svaret er ikke sendt automatisk: {', '.join(unknown)[:120]}")
    text = (req.text or "").strip()
    if not text:
        raise EmailError("Mailen er tom")
    if len(req.subject or "") > 300 or re.search(r"[\r\n]", req.subject or ""):
        raise EmailError("Emnet er for langt eller har ugyldige tegn")
    src, ruid = req.reply_to_uid.split("|", 1) if "|" in req.reply_to_uid else (("main", req.reply_to_uid) if req.reply_to_uid else ("", ""))
    acct = _pick(await accounts(db, user_id), req, src)
    if not acct["can_send" if mode == "send" else "can_draft"]:
        raise EmailError("Denne konto kan kun læses – vælg en anden afsender")
    subject = req.subject or ""
    in_reply_to = refs = thread = ""
    if ruid and acct["id"] == src:
        orig = await (M.read(await M.account_cfg(db), ruid) if src == "main" else H.read(db, user_id, src, ruid))
        in_reply_to, refs = orig.get("message_id") or "", orig.get("references") or ""
        subject = subject or M.reply_subject(orig.get("subject") or "")
        thread = ruid if acct["kind"] == "gmail" else ""
    note, draft = "", mode == "draft"
    kind = acct["kind"]
    if kind in ("imap", "gmail"):
        if acct["id"] == "main":
            cfg = await M.account_cfg(db)
        elif kind == "imap":
            cfg = H.imap_cfg(await _conn(user_id, acct["id"]))
        else:
            cfg = {"email": acct["address"], "display_name": ""}
        msg = M.build_message(sender=cfg.get("email") or acct["address"], display_name=cfg.get("display_name", ""), to=rc["to"],
                              cc=rc["cc"], bcc=rc["bcc"], subject=subject, text=text, in_reply_to=in_reply_to, references=refs,
                              attachments=req.attachments)
        if kind == "imap":
            if draft:
                folder = await M.save_draft(cfg, msg)
                res = {"message_id": str(msg["Message-ID"]), "url": "", }
                note = f"Gemt i {folder}"
            else:
                await M.send(cfg, msg)
                res = {"message_id": str(msg["Message-ID"]), "url": ""}
        else:
            conn = await _conn(user_id, acct["id"])
            try:
                res = await _gmail(user_id, conn, msg, thread, draft)
            except PermissionError:
                # Google gav ikke lov via API'et: læg mailen som kladde via Googles Gmail-forbindelse, og sig det ærligt
                res = await _gmail_mcp_draft(db, user_id, conn, req, rc, subject, src, ruid)
                if not draft:
                    note = "Google gav ikke lov til at sende – mailen ligger som kladde i Gmail, tryk Send dér"
                draft = True
    else:
        conn = await _conn(user_id, acct["id"])
        res = await _outlook(user_id, conn, req, rc, subject, ruid if acct["id"] == src else "", draft)
    status = "draft" if draft else "sent"
    await audit(db, actor, "mail.draft" if draft else "mail.send", ", ".join(rc["to"])[:200], decision=why if not draft else "allowed",
                details={"subject": subject[:200], "account": acct["address"], "provider": kind, "cc": len(rc["cc"]), "bcc": len(rc["bcc"]),
                         "attachments": [str(a.get("filename", ""))[:100] for a in req.attachments]}, user_id=user_id)
    return {"ok": True, "status": status, "draft": draft, "subject": subject, "account": acct["address"], "provider": kind,
            "message_id": res.get("message_id", ""), "url": res.get("url", ""), "duplicates": rc["duplicates"], "note": note}
