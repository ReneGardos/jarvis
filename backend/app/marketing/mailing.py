"""E-mailmarketing til modtagere med samtykke. Hver modtager får sin egen mail med sit eget afmeldingslink.

* En modtager kan ikke oprettes uden kilde og tidspunkt for samtykket, og en afmeldt kan kun tilmelde sig igen med et nyt samtykke.
* `mk_sends` er unik pr. mail og modtager: rækken gemmes FØR afsendelsen, så en genstart aldrig sender to gange.
* Åbninger måles ikke (sporingspixels kræver særskilt samtykke). Klik måles kun, når brugeren har slået det til for den enkelte mail.
"""
from __future__ import annotations

import os
import re
import secrets
from datetime import datetime, timedelta

from sqlalchemy import func, select

from app.infra import runtime as R
from app.marketing import approvals as AP
from app.marketing import policy as POL
from app.marketing.core import now
from app.marketing.models import MkMailing, MkSend, MkSubscriber

KINDS = {"newsletter": "Nyhedsbrev", "campaign": "Kampagnemail", "template": "Skabelon", "flow": "Automatisk flow"}
STATUS = {"draft": "Kladde", "awaiting": "Afventer dig", "scheduled": "Planlagt", "sending": "Sendes", "active": "Aktivt flow", "sent": "Sendt",
          "paused": "På pause"}
MAX_PER_DAY = 300                          # almindelige mailkonti spærres, hvis de sender mange på én gang
_LINK = re.compile(r"https?://[^\s<>()\"']+[^\s<>()\"'.,;:!?]")


def base_url() -> str:
    b = os.environ.get("PUBLIC_API_URL", "").rstrip("/")
    return b if b.startswith("https://") else ""


def compose(m: MkMailing, b, sub: MkSubscriber, send: MkSend, base: str) -> tuple[str, str]:
    """→ (emne, tekst) med afsenderoplysninger og afmelding. Ren funktion."""
    first = (sub.name or "").split(" ")[0]
    subject = m.subject_b if send.variant == "b" and m.subject_b else m.subject
    text = m.body
    for k, v in {"{navn}": first or "der", "{virksomhed}": b.name}.items():
        subject, text = subject.replace(k, v), text.replace(k, v)
    if m.track_clicks:
        links = list(dict.fromkeys(_LINK.findall(text)))[:30]
        send.links = links
        for i in sorted(range(len(links)), key=lambda i: -len(links[i])):
            text = text.replace(links[i], f"\x00{i}\x00")
        for i in range(len(links)):
            text = text.replace(f"\x00{i}\x00", f"{base}/api/marketing/public/c/{send.token}/{i}")
    foot = [b.name + (f" · CVR {b.cvr}" if b.cvr else ""), b.website or "",
            f"Du får denne mail, fordi du har sagt ja til at høre fra {b.name}.",
            f"Afmeld med ét klik: {base}/api/marketing/public/unsubscribe/{sub.token}"]
    return re.sub(r"[\r\n]+", " ", subject).strip()[:200], text.strip() + "\n\n--\n" + "\n".join(x for x in foot if x)


async def subscribe(db, email: str, name: str, consent_source: str, consent_at: datetime | None, tags=None) -> tuple[MkSubscriber, bool]:
    from app.services.email_service import is_valid
    email, consent_source = (email or "").strip().lower(), (consent_source or "").strip()
    if not is_valid(email):
        raise ValueError(f"Ugyldig e-mailadresse: {email[:80]}")
    if len(consent_source) < 5:
        raise ValueError("Skriv hvor og hvordan modtageren gav samtykke, fx 'Tilmelding på hjemmesiden'")
    at = consent_at or now()
    if at.tzinfo is None:
        from app.marketing.core import TZ
        at = at.replace(tzinfo=TZ)
    if at > now() + timedelta(minutes=5):
        raise ValueError("Samtykket kan ikke ligge i fremtiden")
    row = await db.scalar(select(MkSubscriber).where(MkSubscriber.email == email))
    new = row is None
    if row and row.status == "unsubscribed" and at <= (row.unsubscribed_at or at):
        raise ValueError(f"{email} har afmeldt sig og kan kun tilføjes med et nyt samtykke givet efter afmeldingen")
    if new:
        row = MkSubscriber(email=email, token=secrets.token_urlsafe(24), consent_source=consent_source[:300], consent_at=at)
        db.add(row)
    row.name, row.status, row.unsubscribed_at = (name or row.name or "").strip()[:160], "active", None
    row.consent_source, row.consent_at = consent_source[:300], at
    row.tags = sorted({str(t).strip().lower()[:40] for t in [*(row.tags or []), *(tags or [])] if str(t).strip()})[:20]
    await db.flush()
    return row, new


def in_segment(sub: MkSubscriber, segment: list[str]) -> bool:
    return not segment or bool({t.lower() for t in segment} & set(sub.tags or []))


async def audience(db, m: MkMailing) -> list[MkSubscriber]:
    """Hvem mangler at få mailen lige nu? Kun aktive modtagere i segmentet, der ikke allerede har fået den."""
    done = select(MkSend.subscriber_id).where(MkSend.mailing_id == m.id)
    q = select(MkSubscriber).where(MkSubscriber.status == "active", MkSubscriber.id.not_in(done)).order_by(MkSubscriber.id)
    subs = [s for s in (await db.scalars(q)).all() if in_segment(s, m.segment or [])]
    if m.kind == "flow":                     # flow: x dage efter samtykket, og kun for dem, der kom til, efter flowet blev lavet
        d = timedelta(days=m.flow_delay_days or 0)
        subs = [s for s in subs if s.consent_at >= m.created_at - timedelta(days=1) and s.consent_at + d <= now()]
    return subs


def problem(m: MkMailing) -> str:
    if m.kind == "template":
        return "En skabelon sendes ikke. Lav et nyhedsbrev ud fra den."
    if not m.subject.strip() or not m.body.strip():
        return "Mailen mangler emne eller tekst"
    if not base_url():
        return "Afmeldingslinket kræver, at PUBLIC_API_URL er sat på serveren. Uden afmelding sendes der ikke."
    return ""


async def save(db, raw: dict, *, agent: str = "", campaign_id: int | None = None, mailing_id: int | None = None) -> MkMailing:
    kind = raw.get("kind") or "newsletter"
    if kind not in KINDS:
        raise ValueError(f"Ukendt type. Vælg en af: {', '.join(KINDS)}")
    m = await db.get(MkMailing, mailing_id) if mailing_id else None
    if mailing_id and m is None:
        raise LookupError("Mailen findes ikke")
    if m and m.status not in ("draft", "awaiting", "paused"):
        raise ValueError("Mailen er sendt eller i gang og kan ikke ændres")
    if m is None:
        m = MkMailing(campaign_id=campaign_id, agent=agent)
        db.add(m)
    m.kind, m.status = kind, "draft"
    for k, n in (("name", 200), ("subject", 200), ("subject_b", 200), ("body", 30000), ("from_account", 80)):
        if raw.get(k) is not None:
            setattr(m, k, str(raw[k]).strip()[:n])
    if not (m.body or "").strip():
        raise ValueError("Mailen er tom")
    m.name = m.name or m.subject or KINDS[kind]
    if raw.get("segment") is not None:
        m.segment = [str(t).strip().lower()[:40] for t in raw["segment"] if str(t).strip()][:20]
    if kind == "flow":
        m.flow_delay_days = max(0, min(int(raw.get("flow_delay_days") or 0), 365))
    if raw.get("track_clicks") is not None and not agent:          # sporing er brugerens valg
        m.track_clicks = bool(raw["track_clicks"])
    m.approval_ref = ""
    await db.commit()
    await AP.close(db, m.business_id, "mk_mailing_now", {"mailing_id": m.id}, "rejected")
    await db.commit()
    return m


async def request_send(db, user_id: int, mailing_id: int, by: str) -> dict:
    m = await db.get(MkMailing, mailing_id)
    if m is None:
        raise LookupError("Mailen findes ikke")
    b = await POL.ensure_running(db, user_id, m.business_id)
    if why := problem(m):
        raise ValueError(why)
    if m.status not in ("draft", "awaiting"):
        return {"status": m.status, "message": "Mailen er allerede sat i gang"}
    # En mail har ikke et særskilt QA-trin; på niveau 3 er frigivelsen af "e-mail" brugerens stående ja
    v = POL.decide(b.level, b.policy, "send", "email", reviewed=True)
    if v.auto:
        return await start(db, user_id, m.id, basis="standing:mk_consented", actor=by)
    m.status = "awaiting"
    n = len(await audience(db, m))
    a = await AP.ask(db, b, "mk_mailing_now", {"mailing_id": m.id}, f"send \"{m.subject}\" til {n} modtagere med samtykke"
                     if m.kind != "flow" else f"start flowet \"{m.name}\"", v.why, by)
    return {"status": "awaiting", "approval_id": a.id, "message": f"Afventer brugerens godkendelse. {v.why}."}


async def start(db, user_id: int, mailing_id: int, *, basis: str, actor: str = "user", when: datetime | None = None, approval_id: int | None = None) -> dict:
    from app.infra.service import enqueue
    from app.services.audit import audit
    m = await db.scalar(select(MkMailing).where(MkMailing.id == mailing_id).with_for_update())
    if m is None:
        raise LookupError("Mailen findes ikke")
    b = await POL.ensure_running(db, user_id, m.business_id)
    if why := problem(m):
        raise ValueError(why)
    if m.status not in ("draft", "awaiting", "paused"):
        raise ValueError("Mailen er allerede sat i gang")
    n = len(await audience(db, m))
    if m.kind != "flow" and not n:
        raise ValueError("Der er ingen modtagere med samtykke i det valgte segment")
    m.approval_ref, m.scheduled_at = basis, when
    m.status = "active" if m.kind == "flow" else ("scheduled" if when else "sending")
    await AP.close(db, b.id, "mk_mailing_now", {"mailing_id": m.id}, keep=approval_id)
    await enqueue(db, user_id, "mk.mailing", {"business_id": b.id, "mailing_id": m.id}, title=f"{b.name}: {m.name}",
                  idempotency_key=f"mk-mail-{m.id}-{now():%Y%m%d%H%M%S}", run_after=when, approved=True)
    await db.commit()
    await audit(db, actor, "marketing.mailing", f"mk:{b.id} mailing:{m.id}", basis, details={"recipients": n})
    return {"status": m.status, "recipients": n, "message": f"Sendes til {n} modtagere" if m.kind != "flow" else "Flowet er i gang"}


async def sent_today(db) -> int:
    return await db.scalar(select(func.count()).select_from(MkSend).where(MkSend.created_at >= now() - timedelta(hours=24))) or 0


async def deliver_batch(user_id: int, business_id: int, mailing_id: int, *, limit: int = 40, cancelled=None) -> dict:
    """Send til de næste modtagere. Hver række gemmes før afsendelse; et uvist udfald gentages aldrig."""
    from app.db.session import SessionLocal
    from app.marketing.scope import business_session
    from app.services.email_service import EmailError, EmailPermissionError, EmailRequest, deliver
    out = {"sent": 0, "failed": 0, "left": 0}
    async with business_session(SessionLocal, user_id, business_id) as db:
        m = await db.get(MkMailing, mailing_id)
        if m is None or m.status not in ("scheduled", "sending", "active"):
            return out
        basis = m.approval_ref
        if not basis:
            raise R.PermanentError("Mailen er ikke godkendt")
        if m.status == "scheduled":
            m.status = "sending"
            await db.commit()
        todo = await audience(db, m)
        room = max(0, MAX_PER_DAY - await sent_today(db))
        for i, sub in enumerate(todo[:min(limit, room)]):
            if cancelled:
                await cancelled()
            b = await POL.ensure_running(db, user_id, business_id)       # nødstop virker midt i en udsendelse
            await db.refresh(sub)
            if sub.status != "active":
                continue
            s = MkSend(mailing_id=m.id, subscriber_id=sub.id, variant="b" if m.subject_b and sub.id % 2 else "a", token=secrets.token_urlsafe(24),
                       status="sending", links=[])
            subject, text = compose(m, b, sub, s, base_url())
            db.add(s)
            await db.commit()
            try:
                res = await deliver(db, user_id, EmailRequest(to=[sub.email], subject=subject, text=text, from_account=m.from_account),
                                    mode="send", basis=basis, actor="marketing")
                if res.get("status") == "draft":
                    s.status, s.error = "failed", "Mailkontoen kunne kun lægge mailen som kladde"
                else:
                    s.status, s.sent_at = "sent", now()
            except EmailPermissionError as e:
                await db.delete(s)
                await db.commit()
                raise R.PermanentError(str(e)) from e
            except (EmailError, LookupError) as e:
                s.status, s.error = "failed", str(e)[:500]
            except Exception as e:  # noqa: BLE001 – kan være nået frem: gentages ikke
                s.status, s.error = "uncertain", f"{type(e).__name__}: {e}"[:500]
            await db.commit()
            out["sent" if s.status == "sent" else "failed"] += 1
            if out["failed"] >= 5 and not out["sent"]:                    # noget er galt med kontoen: stop, før hele listen brændes af
                m.status = "paused"
                await db.commit()
                raise R.PermanentError(f"De første fem mails fejlede, så udsendelsen er sat på pause: {s.error}")
        out["left"] = len(await audience(db, m))
        if m.kind != "flow" and not out["left"]:
            m.status = "sent"
        await db.commit()
    return out


async def unsubscribe(token: str) -> str | None:
    """Offentligt link uden login: slår kun op på den hemmelige nøgle. → virksomhedens navn."""
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    from app.marketing.models import MkBusiness
    if not re.fullmatch(r"[A-Za-z0-9_-]{20,64}", token or ""):
        return None
    async with system_session(SessionLocal) as db:
        s = await db.scalar(select(MkSubscriber).where(MkSubscriber.token == token))
        if s is None:
            return None
        if s.status != "unsubscribed":
            s.status, s.unsubscribed_at = "unsubscribed", now()
            await db.commit()
        return (await db.get(MkBusiness, s.business_id)).name


async def click(token: str, i: int) -> str | None:
    """Klik på et målt link → den oprindelige adresse, som blev gemt ved afsendelsen (aldrig en adresse fra kaldet)."""
    from app.db.session import SessionLocal
    from app.db.tenant import system_session
    if not re.fullmatch(r"[A-Za-z0-9_-]{20,64}", token or ""):
        return None
    async with system_session(SessionLocal) as db:
        s = await db.scalar(select(MkSend).where(MkSend.token == token))
        if s is None or not 0 <= i < len(s.links or []):
            return None
        s.clicks += 1
        await db.commit()
        return s.links[i]


async def stats(db, m: MkMailing) -> dict:
    rows = (await db.execute(select(MkSend.variant, MkSend.status, func.count(), func.count().filter(MkSend.clicks > 0))
                             .where(MkSend.mailing_id == m.id).group_by(MkSend.variant, MkSend.status))).all()
    out = {"sent": 0, "failed": 0, "clicked": 0 if m.track_clicks else None, "variants": {}}
    for v, st, n, c in rows:
        out["sent" if st == "sent" else "failed"] += n
        if m.track_clicks:
            out["clicked"] += c
        if st == "sent":
            out["variants"][v] = {"sent": n, "clicked": c if m.track_clicks else None}
    return out


def public(m: MkMailing) -> dict:
    keys = ("id", "campaign_id", "kind", "name", "subject", "subject_b", "body", "segment", "flow_delay_days", "from_account", "track_clicks",
            "status", "scheduled_at", "agent", "created_at")
    return {k: getattr(m, k) for k in keys} | {"kind_name": KINDS.get(m.kind, m.kind), "status_name": STATUS.get(m.status, m.status), "problem": problem(m)}
