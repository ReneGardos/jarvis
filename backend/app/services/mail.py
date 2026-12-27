"""Personlig mail over IMAP (læse) og SMTP (sende) med en app-adgangskode.

Hvorfor ikke Gmail-API med OAuth? Det kræver at René opretter et Google Cloud-projekt og får appen godkendt.
IMAP/SMTP med en app-adgangskode virker i dag med Gmail, iCloud, one.com, Simply m.fl., og adgangskoden kan
trækkes tilbage hos udbyderen når som helst.

Sikkerhed: værter skal være offentlige (ingen SSRF mod interne netværk), forbindelser er altid krypterede
(IMAP over TLS, SMTP med STARTTLS/TLS), mailindhold er ubetroet input for AI'en, og intet sendes uden godkendelse.
"""
from __future__ import annotations

import asyncio
import email
import email.policy
import html
import re
import socket
from email.header import decode_header, make_header
from email.message import EmailMessage
from email.utils import formataddr, getaddresses, make_msgid, parseaddr, parsedate_to_datetime

PRESETS = {
    "gmail": {"label": "Gmail", "imap": ("imap.gmail.com", 993), "smtp": ("smtp.gmail.com", 587),
              "help": "https://myaccount.google.com/apppasswords"},
    "icloud": {"label": "iCloud", "imap": ("imap.mail.me.com", 993), "smtp": ("smtp.mail.me.com", 587),
               "help": "https://account.apple.com (Log ind og sikkerhed → App-specifikke adgangskoder)"},
    "outlook": {"label": "Outlook / Hotmail", "imap": ("outlook.office365.com", 993), "smtp": ("smtp-mail.outlook.com", 587),
                "help": "Kræver at adgangskode-login (IMAP) er tilladt på kontoen – Microsoft har slået det fra for mange konti"},
    "onecom": {"label": "one.com", "imap": ("imap.one.com", 993), "smtp": ("send.one.com", 587), "help": ""},
    "simply": {"label": "Simply.com", "imap": ("mail.simply.com", 993), "smtp": ("smtp.simply.com", 587), "help": ""},
    "custom": {"label": "Anden udbyder", "imap": ("", 993), "smtp": ("", 587), "help": ""},
}
MAX_BODY = 20_000
TIMEOUT = 20


class MailError(Exception):
    """Fejl der vises ærligt til brugeren (fx forkert adgangskode)."""


# ------------------------------------------------------------------ rene funktioner
def dec(value: str | None) -> str:
    if not value:
        return ""
    try:
        return str(make_header(decode_header(value))).strip()
    except Exception:  # noqa: BLE001
        return str(value).strip()


def html_to_text(s: str) -> str:
    s = re.sub(r"(?is)<(script|style|head).*?</\1>", " ", s)
    s = re.sub(r"(?i)<br\s*/?>|</?p>|</?div>|</li>|</tr>|</h\d>|</?blockquote[^>]*>", "\n", s)
    s = re.sub(r"(?i)</?(b|strong|i|em|span|a|u|font)\b[^>]*>", "", s)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html.unescape(s)
    s = re.sub(r"[ \t\xa0]+", " ", s)
    s = "\n".join(ln.strip() for ln in s.splitlines())
    return re.sub(r"\n{3,}", "\n\n", s).strip()


def body_text(msg: email.message.Message) -> str:
    """Bedste tekstversion af en mail: text/plain foretrækkes, ellers html omsat til tekst. Vedhæftninger springes over."""
    plain, rich = [], []
    for part in (msg.walk() if msg.is_multipart() else [msg]):
        if part.get_content_maintype() == "multipart" or part.get_filename() or \
                (part.get("Content-Disposition") or "").lower().startswith("attachment"):
            continue
        ctype = part.get_content_type()
        if ctype not in ("text/plain", "text/html"):
            continue
        raw = part.get_payload(decode=True) or b""
        text = raw.decode(part.get_content_charset() or "utf-8", errors="replace")
        (plain if ctype == "text/plain" else rich).append(text)
    out = "\n".join(plain).strip() or html_to_text("\n".join(rich))
    return out[:MAX_BODY]


MAX_HTML = 400_000


def clean_html(s: str) -> str:
    """Mailens HTML til visning i en lukket ramme (sandbox uden scripts). Fjerner det, der aldrig skal med: scripts,
    iframes, objekter, formularer, meta-refresh og on*-håndtag. Ren funktion."""
    s = re.sub(r"(?is)<(script|iframe|object|embed|applet|frame|frameset|noscript)\b.*?</\1\s*>", "", s or "")
    s = re.sub(r"(?is)<(script|iframe|object|embed|applet|frame|frameset|base|link\b[^>]*rel=[\"']?import)[^>]*>", "", s)
    s = re.sub(r"(?is)<meta[^>]+http-equiv[^>]*>", "", s)
    s = re.sub(r"(?is)</?form\b[^>]*>", "", s)
    s = re.sub(r"(?i)\s+on[a-z]+\s*=\s*(\"[^\"]*\"|'[^']*'|[^\s>]+)", "", s)
    s = re.sub(r"(?i)(href|src)\s*=\s*([\"'])\s*(javascript|vbscript|data:text/html)[^\"']*\2", r'\1="#"', s)
    return s[:MAX_HTML]


def body_html(msg: email.message.Message) -> str:
    """HTML-versionen af en mail (renset), hvis den har én."""
    for part in (msg.walk() if msg.is_multipart() else [msg]):
        if part.get_content_type() == "text/html" and not part.get_filename():
            raw = part.get_payload(decode=True) or b""
            return clean_html(raw.decode(part.get_content_charset() or "utf-8", errors="replace"))
    return ""


def strip_quoted(text: str) -> str:
    """Fjerner citeret tidligere korrespondance ("Den … skrev:", "> …"), så AI'en ser selve beskeden."""
    lines, out = text.splitlines(), []
    for ln in lines:
        if re.match(r"^\s*(Den|On|Am|Le)\b.{5,200}(skrev|wrote|schrieb|a écrit)\b.{0,80}:\s*$", ln) or \
                re.match(r"^-{2,}\s*(Original|Oprindelig|Videresendt|Forwarded)", ln, re.I):
            break
        if ln.startswith(">"):
            continue
        out.append(ln)
    return "\n".join(out).strip()


def summary(msg: email.message.Message, uid: str, flags: str = "") -> dict:
    name, addr = parseaddr(dec(msg.get("From")))
    try:
        when = parsedate_to_datetime(msg.get("Date")).isoformat() if msg.get("Date") else None
    except Exception:  # noqa: BLE001
        when = None
    return {"uid": str(uid), "from_name": name, "from": addr, "subject": dec(msg.get("Subject")) or "(intet emne)",
            "date": when, "message_id": (msg.get("Message-ID") or "").strip(), "unread": "\\Seen" not in flags, "answered": "\\Answered" in flags}


BILAG_MAX = 3            # højst så mange bilag læses pr. mail
BILAG_CHARS = 20_000     # og højst så mange tegn i alt


def attachment_texts(msg: email.message.Message) -> list[dict]:
    """Teksten i mailens PDF- og tekstbilag (regninger, policer, terminsopkrævninger). Billeder springes over. Ren funktion."""
    out, used = [], 0
    for part in msg.walk():
        name = dec(part.get_filename()) if part.get_filename() else ""
        if not name or len(out) >= BILAG_MAX or used >= BILAG_CHARS:
            continue
        ctype = part.get_content_type()
        raw = part.get_payload(decode=True) or b""
        if not raw or len(raw) > MAX_ATTACH:
            continue
        text = ""
        try:
            if ctype == "application/pdf" or name.lower().endswith(".pdf"):
                import io
                from pypdf import PdfReader
                reader = PdfReader(io.BytesIO(raw))
                text = "\n".join((pg.extract_text() or "") for pg in reader.pages[:15])
            elif ctype in ("text/plain", "text/csv") or name.lower().endswith((".txt", ".csv")):
                text = raw.decode(part.get_content_charset() or "utf-8", errors="replace")
        except Exception:  # noqa: BLE001 – et ødelagt bilag må ikke vælte mailen
            text = ""
        text = re.sub(r"[ \t]+", " ", text).strip()[: BILAG_CHARS - used]
        if text:
            out.append({"navn": name[:120], "tekst": text})
            used += len(text)
    return out


def full(msg: email.message.Message, uid: str, bilag: bool = False) -> dict:
    d = summary(msg, uid)
    text = body_text(msg)
    d.update(to=[a for _, a in getaddresses([dec(msg.get("To"))]) if a], cc=[a for _, a in getaddresses([dec(msg.get("Cc"))]) if a],
             text=text, html=body_html(msg), message=strip_quoted(text) or text, references=(msg.get("References") or "").strip(),
             attachments=[dec(p.get_filename()) for p in msg.walk() if p.get_filename()][:20])
    if bilag:
        d["bilag"] = attachment_texts(msg)
    return d


ATTACH_MIME = {"application/pdf", "image/png", "image/jpeg", "text/plain", "text/csv"}
MAX_ATTACH = 8_000_000


def build_message(*, sender: str, display_name: str, to: list[str], subject: str, text: str,
                  in_reply_to: str = "", references: str = "", attachments: list[dict] | None = None,
                  cc: list[str] | None = None, bcc: list[str] | None = None) -> EmailMessage:
    to = [a.strip() for a in to if a and "@" in a]
    cc = [a.strip() for a in (cc or []) if a and "@" in a]
    bcc = [a.strip() for a in (bcc or []) if a and "@" in a]
    if not to:
        raise MailError("Mangler modtager")
    if any(re.search(r"[\r\n]", x) for x in [subject, *to, *cc, *bcc]):
        raise MailError("Ugyldige tegn i modtager eller emne")
    m = EmailMessage()
    m["From"] = formataddr((display_name, sender)) if display_name else sender
    m["To"] = ", ".join(to)
    if cc:
        m["Cc"] = ", ".join(cc)
    if bcc:   # smtplib og Gmail fjerner Bcc-linjen ved afsendelse; i en kladde bliver den stående (det er meningen)
        m["Bcc"] = ", ".join(bcc)
    m["Subject"] = subject[:300]
    m["Message-ID"] = make_msgid(domain=sender.split("@")[-1])
    if in_reply_to:
        m["In-Reply-To"] = in_reply_to
        m["References"] = f"{references} {in_reply_to}".strip()
    m.set_content(text)
    total = 0
    for a in (attachments or [])[:5]:
        import base64
        mime = str(a.get("mime") or "application/pdf")
        if mime not in ATTACH_MIME:
            raise MailError(f"Vedhæftning af typen {mime} er ikke tilladt")
        name = re.sub(r"[^\w.\- æøåÆØÅ]", "_", str(a.get("filename") or "bilag"))[:100] or "bilag"
        try:
            data = base64.b64decode(str(a.get("content_b64") or ""), validate=True)
        except Exception:  # noqa: BLE001
            raise MailError("Vedhæftningen er ødelagt") from None
        total += len(data)
        if not data or total > MAX_ATTACH:
            raise MailError("Vedhæftningerne er tomme eller for store (maks. 8 MB)")
        main, sub = mime.split("/", 1)
        m.add_attachment(data, maintype=main, subtype=sub, filename=name)
    return m


def reply_subject(subject: str) -> str:
    return subject if re.match(r"^\s*(re|sv|aw)\s*:", subject or "", re.I) else f"Sv: {subject or ''}".strip()


def check_host(host: str) -> str:
    """Kun offentlige værter (ingen adgang til interne netværk via mailindstillinger)."""
    from app.core.netsafe import is_public_ip
    host = (host or "").strip().lower()
    if not re.fullmatch(r"[a-z0-9.-]{3,200}", host) or "." not in host:
        raise MailError(f"Ugyldig server: {host or 'tom'}")
    try:
        ips = {i[4][0] for i in socket.getaddrinfo(host, None)}
    except OSError:
        raise MailError(f"Serveren {host} findes ikke") from None
    if not ips or not all(is_public_ip(ip) for ip in ips):
        raise MailError("Serveren skal være på internettet")
    return host


# ------------------------------------------------------------------ IMAP/SMTP (kører i en tråd)
def _imap(cfg: dict):
    import imaplib
    try:
        c = imaplib.IMAP4_SSL(cfg["imap_host"], int(cfg["imap_port"]), timeout=TIMEOUT)
        c.login(cfg["username"], cfg["password"])
    except imaplib.IMAP4.error:
        raise MailError("Login afvist – tjek mailadresse og app-adgangskode") from None
    except OSError as e:
        raise MailError(f"Kan ikke forbinde til {cfg['imap_host']}: {e}") from None
    return c


def _inbox(cfg: dict, limit: int, unread_only: bool, query: str) -> list[dict]:
    c = _imap(cfg)
    try:
        c.select("INBOX", readonly=True)
        crit = ["UNSEEN"] if unread_only else ["ALL"]
        if query:
            safe = query.replace('"', "").replace("\\", "")[:80]
            crit = ["OR", "SUBJECT", f'"{safe}"', "FROM", f'"{safe}"']
            if unread_only:
                crit = ["UNSEEN", *crit]
        typ, data = c.uid("SEARCH", "CHARSET", "UTF-8", *crit) if query else c.uid("SEARCH", *crit)
        uids = (data[0] or b"").split()[-limit:][::-1]
        if not uids:
            return []
        typ, rows = c.uid("FETCH", b",".join(uids).decode(),
                          "(FLAGS BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID)])")
        out = {}
        for r in rows:
            if not isinstance(r, tuple):
                continue
            meta = r[0].decode(errors="replace")
            uid = re.search(r"UID (\d+)", meta)
            flags = re.search(r"FLAGS \(([^)]*)\)", meta)
            if uid:
                msg = email.message_from_bytes(r[1], policy=email.policy.compat32)
                out[uid.group(1)] = summary(msg, uid.group(1), flags.group(1) if flags else "")
        return [out[u.decode()] for u in uids if u.decode() in out]
    finally:
        try:
            c.logout()
        except Exception:  # noqa: BLE001
            pass


def _read(cfg: dict, uid: str, bilag: bool = False) -> dict:
    if not re.fullmatch(r"\d{1,12}", str(uid)):
        raise MailError("Ugyldig mail")
    c = _imap(cfg)
    try:
        c.select("INBOX", readonly=True)
        typ, rows = c.uid("FETCH", str(uid), "(BODY.PEEK[]<0.3000000>)")
        raw = next((r[1] for r in rows if isinstance(r, tuple)), None)
        if not raw:
            raise MailError("Mailen findes ikke længere")
        return full(email.message_from_bytes(raw, policy=email.policy.compat32), str(uid), bilag)
    finally:
        try:
            c.logout()
        except Exception:  # noqa: BLE001
            pass


def _send(cfg: dict, msg: EmailMessage) -> None:
    import smtplib
    try:
        if int(cfg["smtp_port"]) == 465:
            s = smtplib.SMTP_SSL(cfg["smtp_host"], 465, timeout=TIMEOUT)
        else:
            s = smtplib.SMTP(cfg["smtp_host"], int(cfg["smtp_port"]), timeout=TIMEOUT)
            s.starttls()
        with s:
            s.login(cfg["username"], cfg["password"])
            s.send_message(msg)
    except smtplib.SMTPAuthenticationError:
        raise MailError("Afsendelse afvist – tjek app-adgangskoden") from None
    except (smtplib.SMTPException, OSError) as e:
        raise MailError(f"Kunne ikke sende: {e}") from None


DRAFT_FOLDERS = ("Drafts", "[Gmail]/Drafts", "[Gmail]/Kladder", "Kladder", "INBOX.Drafts", "Draft")


def _append_draft(cfg: dict, msg: EmailMessage) -> str:
    """Læg mailen i kontoens kladdemappe (IMAP APPEND). Mappen findes via \\Drafts-mærket, ellers de gængse navne."""
    import imaplib
    import time
    c = _imap(cfg)
    try:
        typ, rows = c.list()
        names = []
        for r in rows or []:
            line = r.decode(errors="replace") if isinstance(r, bytes) else str(r)
            mm = re.search(r'\(([^)]*)\) "[^"]*" (.+)$', line)
            if mm:
                names.append((mm.group(1), mm.group(2).strip().strip('"')))
        folder = next((n for f, n in names if "\\drafts" in f.lower()), "") or next(
            (n for want in DRAFT_FOLDERS for _, n in names if n.lower() == want.lower()), "")
        if not folder:
            raise MailError("Kontoen har ingen kladdemappe")
        typ, _ = c.append(f'"{folder}"', "(\\Draft \\Seen)", imaplib.Time2Internaldate(time.time()), msg.as_bytes())
        if typ != "OK":
            raise MailError("Kladden kunne ikke gemmes")
        return folder
    except imaplib.IMAP4.error as e:
        raise MailError(f"Kladden kunne ikke gemmes: {e}") from None
    finally:
        try:
            c.logout()
        except Exception:  # noqa: BLE001
            pass


async def save_draft(cfg: dict, msg: EmailMessage) -> str:
    return await asyncio.to_thread(_append_draft, cfg, msg)


async def test_login(cfg: dict) -> None:
    def run():
        c = _imap(cfg)
        c.logout()
    await asyncio.to_thread(run)


async def inbox(cfg: dict, limit: int = 20, unread_only: bool = False, query: str = "") -> list[dict]:
    return await asyncio.to_thread(_inbox, cfg, max(1, min(limit, 50)), unread_only, query)


async def read(cfg: dict, uid: str, bilag: bool = False) -> dict:
    return await asyncio.to_thread(_read, cfg, uid, bilag)


async def send(cfg: dict, msg: EmailMessage) -> None:
    await asyncio.to_thread(_send, cfg, msg)


# ------------------------------------------------------------------ konto fra databasen
async def account_cfg(db) -> dict | None:
    from sqlalchemy import select

    from app.core.config import get_settings
    from app.core.security import SecretVault
    from app.db.models import MailAccount
    a = await db.scalar(select(MailAccount).limit(1))
    if not a:
        return None
    pw = SecretVault(get_settings().master_key).decrypt(a.password_cipher)
    return {"email": a.email, "display_name": a.display_name, "imap_host": a.imap_host, "imap_port": a.imap_port,
            "smtp_host": a.smtp_host, "smtp_port": a.smtp_port, "username": a.username, "password": pw}
