"""Finder det, brugeren bør vide: pligter, risici og muligheder. Faste regler på rigtige data, ingen AI.

Hver anbefaling siger, hvad der er fundet, hvorfor det betyder noget, hvad Jarvis foreslår, hvad det bygger på, og hvad man
får ud af det. `nature` skiller fakta fra det, der er sluttet eller forudsagt. `stamp` er situationen i kort form: er den
uændret, er det den samme anbefaling, og så forstyrres der ikke igen.

Det meste, som Din dag allerede viser (frister, vagter uden medarbejder), gentages ikke her."""
from __future__ import annotations

import hashlib
import re
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from app.personal import context as C
from app.personal import finance as F

URGENT, IMPORTANT, LOW = "urgent", "important", "low"
RANK = {URGENT: 0, IMPORTANT: 1, LOW: 2}
DUTY, RISK, CHANCE = "pligt", "risiko", "mulighed"
FACT, INFERRED, PREDICTION = "fact", "inferred", "prediction"

AUTO = re.compile(r"no-?reply|donotreply|do-not-reply|mailer-daemon|postmaster|notification|newsletter|nyhedsbrev|bounce|kampagne|marketing", re.I)
BULK = re.compile(r"afmeld|unsubscribe|nyhedsbrev|newsletter|rabatkode|% rabat|ugens tilbud", re.I)
ASK = re.compile(r"\?|kan du|kunne du|vil du|har du|hvornår|venter på|vend(er)? tilbage|giv (mig )?besked|bekræft|hører fra dig|lad mig vide|can you|could you|let me know|please", re.I)
ONLINE = re.compile(r"https?:|teams|zoom|meet\.|online|telefon", re.I)


def when(v, tz) -> datetime | None:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=tz)


def ev(label: str, source: str, ref: str = "", certainty: str = C.VERIFIED) -> dict:
    return {"label": str(label)[:200], "source": source, "ref": ref, "certainty": certainty}


def rec(kind: str, ref: str, title: str, *, area: str, priority: str, found: str, why: str, advice: str, benefit: str, evidence: list[dict],
        action: dict, stamp: str, source: str, nature: str = FACT, approval: bool = False, untrusted: bool = False) -> dict:
    """approval: følger der noget med, som først sker efter et ekstra ja (fx en mail, der skal sendes)?
    untrusted: indeholder title, found eller evidence noget, andre har skrevet? Så sendes det til agenten som data, og agenten arbejder
    under de skærpede regler. Andres tekst må aldrig stå i action["goal"], for det er selve ordren."""
    return {"key": f"{kind}:{ref}"[:180], "kind": kind, "area": area, "nature": nature, "priority": priority, "title": title[:200], "found": found[:600],
            "why": why[:400], "advice": advice[:400], "benefit": benefit[:300], "evidence": evidence[:8], "action": action, "approval": approval,
            "untrusted": untrusted, "source": source, "fingerprint": hashlib.sha256(f"{priority}|{stamp}".encode()).hexdigest()[:24]}


def ask_agent(goal: str, agent: str = "assistant") -> dict:
    return {"type": "job", "agent": agent, "goal": goal[:3000], "label": "Gør det klar"}


def go(page: str, label: str) -> dict:
    return {"type": "open", "go": page, "label": label}


def plural(n: int, en: str, flere: str) -> str:
    return f"{n} {en if n == 1 else flere}"


def dk(d: date) -> str:
    return f"{d.day}/{d.month}"


# ------------------------------------------------------------------ mail
def unanswered(mails, me: set[str], g: C.Graph, now: datetime, tz) -> list[dict]:
    """Mails fra mennesker, der har ventet 2 til 21 dage på svar. I Gmail kendes hele tråden, og den nyeste
    besked er deres, så det er sikkert. I andre konti kan et svar være sendt fra et andet program, og så siges det."""
    out = []
    for m in mails or ():
        f, text = C.addr(m.get("from")), f"{m.get('subject') or ''} {m.get('snippet') or ''}"
        d = when(m.get("date"), tz)
        if not f or f in me or m.get("answered") or AUTO.search(f.partition("@")[0]) or BULK.search(text) or not d:
            continue
        days = (now - d).days
        if not 2 <= days <= 21:
            continue
        nid = f"mail:{m.get('source')}|{m.get('uid')}"
        who = next((g.nodes[o] for o, e in g.around(nid) if e["rel"] == "fra"), None)
        asks = bool(ASK.search(text))
        if not who and not asks:
            continue
        sure = m.get("kind") == "gmail" and bool(m.get("count"))
        name = (who or {}).get("label") or m.get("from_name") or f
        out.append(rec("mail_ubesvaret", f"{m.get('source')}|{m.get('uid')}", f"{name} venter på svar", area=DUTY, nature=FACT if sure else INFERRED,
                       priority=IMPORTANT if who else LOW, source="mail", untrusted=True, approval=True,
                       found=f"“{str(m.get('subject') or 'Uden emne')[:120]}” kom for {plural(days, 'dag', 'dage')} siden"
                             + (", og du har ikke svaret." if sure else ". Jeg kan ikke se noget svar, men i den konto kan jeg tage fejl."),
                       why="Det er en, du kender fra " + {"kunde": "dine kunder", "lead": "dine leads", "ansoegning": "din jobsøgning"}.get(who["type"], "Jarvis") + "." if who
                           else "Mailen stiller et spørgsmål.",
                       advice="Jeg skriver et udkast til et svar. Det bliver ikke sendt, før du siger ja.", benefit="Ingen venter unødigt på dig.",
                       evidence=[ev(f"Mail fra {f}, {dk(d.astimezone(tz).date())}", f"Mail ({m.get('account') or 'indbakke'})", nid, C.EXTERNAL)]
                                + ([ev(f"{C.TYPES[who['type']]}: {who['label']}", who["source"], who["id"], who["certainty"])] if who else []),
                       action={**ask_agent(f"Læs mailen med mail_read (uid \"{m.get('source')}|{m.get('uid')}\"), og skriv et kort udkast til et svar med mail_draft. Send ikke noget."),
                               "label": "Skriv et udkast", "go": "indbakke"},
                       stamp=f"{m.get('uid')}|{m.get('count') or 1}"))
    out.sort(key=lambda r: RANK[r["priority"]])
    return out[:8]


# ------------------------------------------------------------------ kalender
def _timed(events, tz) -> list[tuple[datetime, datetime, dict]]:
    out = []
    for e in events or ():
        a = when(e.get("start"), tz)
        if e.get("all_day") or not a:
            continue
        b = when(e.get("end"), tz)
        out.append((a, b if b and b > a else a + timedelta(hours=1), e))
    return sorted(out, key=lambda x: x[0])


def calendar(events, g: C.Graph, now: datetime, tz, trip=None) -> list[dict]:
    out, xs = [], _timed(events, tz)
    kl = lambda d: d.astimezone(tz).strftime("%H.%M")  # noqa: E731
    for i, (a, b, e) in enumerate(xs):
        for a2, b2, e2 in xs[i + 1:]:
            if b <= now or b2 <= now or C.norm(e.get("title")) == C.norm(e2.get("title")):
                continue
            dag = dk(a2.astimezone(tz).date())
            refs = sorted(f"{x.get('source')}|{x.get('id')}" for x in (e, e2))
            facts = [ev(f"{x.get('title')}, {dk(s.astimezone(tz).date())} kl. {kl(s)} til {kl(t)}", f"Kalender ({x.get('account') or 'egen'})", f"aftale:{x.get('source')}|{x.get('id')}", C.EXTERNAL)
                     for s, t, x in ((a, b, e), (a2, b2, e2))]
            stamp = f"{a.isoformat()}|{b.isoformat()}|{a2.isoformat()}|{b2.isoformat()}"
            if a2 < b:
                out.append(rec("aftale_konflikt", ":".join(refs), f"To aftaler på samme tid {dag}", area=RISK, priority=URGENT if a2 - now < timedelta(hours=48) else IMPORTANT,
                               source="kalender", untrusted=True, approval=True, evidence=facts, stamp=stamp,
                               found=f"“{e.get('title')}” og “{e2.get('title')}” overlapper fra kl. {kl(a2)}.", why="Du kan kun være ét af stederne.",
                               advice="Jeg finder ledige tider, der passer til den ene, og skriver et udkast til en besked. Jeg flytter ikke noget.",
                               benefit="Du når at give besked i god tid.",
                               action={**ask_agent(f"To aftaler overlapper (se dem under data). De starter {a.astimezone(tz).isoformat()} og {a2.astimezone(tz).isoformat()}. "
                                                   "Find tre ledige tider med calendar_free_slots, vurder hvilken der er lettest at flytte, og skriv en kort besked, jeg kan sende. Ret ikke noget i kalenderen.", "planning"),
                                       "label": "Find andre tider"}))
            elif a2 - b < timedelta(hours=3):
                s1, s2 = str(e.get("location") or ""), str(e2.get("location") or "")
                two = s1 and s2 and C.norm(s1) != C.norm(s2) and not ONLINE.search(s1) and not ONLINE.search(s2)
                need = trip(s1, s2) if two and trip else None                # kendes køretiden ikke, bruges en halv time som grænse
                if two and a2 - b < timedelta(minutes=need if need is not None else 30):
                    out.append(rec("aftale_transport", ":".join(refs), f"Kort tid mellem to steder {dag}", area=RISK, nature=PREDICTION, priority=IMPORTANT, source="kalender",
                                   untrusted=True, evidence=facts, stamp=stamp, found=f"Du slutter kl. {kl(b)} på {s1[:60]} og skal være på {s2[:60]} kl. {kl(a2)}.",
                                   why=f"Turen tager cirka {need} minutter, og du har {int((a2 - b).total_seconds() // 60)}. Det er et skøn." if need else "Der er under en halv time til transport. Jeg kender ikke køretiden.", advice="Tjek ruten, eller gå lidt før.", benefit="Du kommer ikke for sent.",
                                   action=go("indbakke", "Se kalenderen")))
        if timedelta(0) < a - now < timedelta(hours=48):                # aftale snart med en, der ligger noget åbent på
            nid = f"aftale:{e.get('source')}|{e.get('id')}"
            who = next((o for o, _ in g.around(nid) if g.nodes[o]["type"] in ("kunde", "lead", "ansoegning")), None)
            aabne = [x for x in C.neighbourhood(g, who, 1)["items"] if _open(x)] if who else []
            if aabne:
                w = g.nodes[who]
                out.append(rec("aftale_forbered", f"{e.get('source')}|{e.get('id')}", f"Forbered mødet med {w['label']}", area=DUTY, nature=INFERRED, priority=IMPORTANT, source="kalender",
                               untrusted=True, found=f"“{e.get('title')}” er {dk(a.astimezone(tz).date())} kl. {kl(a)}, og der er {plural(len(aabne), 'åben ting', 'åbne ting')} med {w['label']}.",
                               why="Det kommer sandsynligvis op på mødet.", advice="Jeg samler det hele på én side.", benefit="Du er klar på et minut.",
                               evidence=[ev(x["label"], x["source"], x["id"], x["link_certainty"]) for x in aabne[:6]],
                               stamp=f"{a.isoformat()}|" + ",".join(sorted(x["id"] for x in aabne)),
                               action={**ask_agent(f"Lav et kort mødebrief til aftalen {a.astimezone(tz).isoformat()} (se data). Slå {w['label']} op med context_lookup. "
                                                   "Skriv: hvem, hvad vi har åbent, hvad jeg bør spørge om. Højst en halv side, og kun det, der står i kilderne."), "label": "Lav et mødebrief"}))
    return out[:12]


def _open(x: dict) -> bool:
    st = x["data"].get("status")
    return {"faktura": st == "sendt", "tilbud": st == "sendt", "opgave": not x["data"].get("done"), "mail": False}.get(x["type"], False)


# ------------------------------------------------------------------ penge
def money(docs: dict, today: date) -> list[dict]:
    bills, out = [b for b in docs.get("bills") or [] if isinstance(b, dict)], []
    line = lambda b: ev(f"{b.get('kreditor')}: {F.kr(F.num(b.get('beloeb')))}, forfald {b.get('forfald')}" + (" (betalt)" if b.get("status") == "betalt" else ""),  # noqa: E731
                        "Regninger", f"regning:{b.get('id')}", C.USER)
    for b in bills:
        d = F.day(b.get("forfald"))
        if b.get("status") != "betalt" and d and d < today:
            out.append(rec("regning_forfalden", str(b.get("id")), f"{b.get('kreditor')}: {F.kr(F.num(b.get('beloeb')))} er ikke betalt", area=DUTY, priority=URGENT, source="app",
                           found=f"Regningen forfaldt {dk(d)} og står som ubetalt.", why="Der kan komme gebyr og renter.", advice="Betal den i din bankapp, eller markér den som betalt. Jeg betaler aldrig selv.",
                           benefit="Du undgår en rykker.", evidence=[line(b)], action=go("bills", "Se regningen"), stamp=f"{b.get('id')}|{b.get('forfald')}|{b.get('beloeb')}"))
    for a, b in F.duplicates(bills):
        out.append(rec("regning_dobbelt", ":".join(sorted((str(a.get("id")), str(b.get("id"))))), f"Er regningen fra {a.get('kreditor')} kommet to gange?", area=RISK, nature=INFERRED, priority=IMPORTANT,
                       source="app", found=f"To regninger på {F.kr(F.num(a.get('beloeb')))} fra samme kreditor ligger tæt på hinanden.", why="Det kan være den samme regning, som både er kommet på mail og i e-Boks.",
                       advice="Sammenlign dem, og slet den ene, hvis de er ens.", benefit=f"Du undgår at betale {F.kr(F.num(a.get('beloeb')))} for meget.", evidence=[line(a), line(b)],
                       action=go("bills", "Sammenlign dem"), stamp=f"{a.get('beloeb')}|{a.get('forfald')}|{b.get('forfald')}"))
    for s in F.recurring(bills):
        facts = [ev(f"{s['antal']} regninger, en hver {s['hver']}. Seneste {s['seneste']}", "Regninger", f"kreditor:{s['key']}", C.INFERRED)]
        if s["foer"] > 0 and s["beloeb"] >= s["foer"] * 1.1 and s["beloeb"] - s["foer"] >= 20 and (today - F.day(s["seneste"])).days <= 45:
            out.append(rec("regning_steget", f"{s['key']}:{s['seneste']}", f"{s['kreditor']} er blevet dyrere", area=CHANCE, priority=LOW, source="app",
                           found=f"Fra {F.kr(s['foer'])} til {F.kr(s['beloeb'])} hver {s['hver']}.", why="Det er en fast betaling, så stigningen gentager sig.", advice="Jeg undersøger, hvad alternativerne koster.",
                           benefit=f"Forskellen er cirka {F.kr((s['beloeb'] - s['foer']) / max(1, round(s['beloeb'] / s['pr_maaned'])) * 12)} om året.",
                           evidence=facts, stamp=f"{s['foer']}|{s['beloeb']}",
                           action={**ask_agent(f"{s['kreditor']} er steget fra {F.kr(s['foer'])} til {F.kr(s['beloeb'])} hver {s['hver']}. Find højst tre danske alternativer med pris og kilde. "
                                               "Skriv, hvad der er usikkert. Opsig og bestil ikke noget.", "research"), "label": "Undersøg alternativer"}))
        nxt = F.day(s["naeste"])
        near = [b for b in bills if C.name_key(b.get("kreditor")) == s["key"] and (d := F.day(b.get("forfald"))) and abs((d - nxt).days) <= 10]
        if not near and 0 <= (nxt - today).days <= 7:
            out.append(rec("regning_ventes", f"{s['key']}:{s['naeste']}", f"{s['kreditor']} plejer at komme nu", area=DUTY, nature=PREDICTION, priority=LOW, source="app",
                           found=f"Den næste ventes omkring {dk(nxt)}, cirka {F.kr(s['beloeb'])}, men den er ikke registreret.", why="Den er kommet med faste mellemrum indtil nu.",
                           advice="Tjek mail og e-Boks, eller sæt pengene af.", benefit="Den kommer ikke bag på dig.", evidence=facts, action=go("bills", "Se regninger"), stamp=s["naeste"]))
    return out


# ------------------------------------------------------------------ firma og job
def business(docs: dict, today: date, frist: int = 8) -> list[dict]:
    out = []
    kunder = {c.get("id"): c for c in docs.get("business.customers") or [] if isinstance(c, dict)}
    navn = lambda i: (kunder.get(i) or {}).get("navn") or "ukendt kunde"  # noqa: E731
    late: dict = {}
    for i in docs.get("business.invoices") or []:
        d = F.day(i.get("dato"))
        if i.get("status") == "sendt" and d and d + timedelta(days=frist) < today:
            late.setdefault(i.get("kunde"), []).append(i)
    for kid, xs in late.items():
        total = sum(F.invoice_total(i) for i in xs)
        nr = ", ".join(str(i.get("nr")) for i in xs)
        out.append(rec("faktura_forfalden", str(kid), f"{navn(kid)} skylder {F.kr(total)}", area=RISK, priority=IMPORTANT, source="app", approval=True,
                       found=f"{plural(len(xs), 'faktura', 'fakturaer')} ({nr}) er over betalingsfristen.", why="Pengene er tjent, men ikke kommet ind.",
                       advice="Jeg skriver en venlig rykker som udkast.", benefit=f"Op til {F.kr(total)} ind på kontoen.",
                       evidence=[ev(f"Faktura {i.get('nr')}, {i.get('dato')}, {F.kr(F.invoice_total(i))} inkl. moms", "Firma", f"faktura:{i.get('id') or i.get('nr')}") for i in xs],
                       action={**ask_agent(f"Skriv en kort, venlig rykker til {navn(kid)} for faktura {nr} på i alt {F.kr(total)} Læg den som udkast med mail_draft"
                                           + (f" til {kunder[kid]['email']}" if (kunder.get(kid) or {}).get("email") else ", eller vis teksten, hvis der ikke er en mailadresse") + ". Send ikke noget.", "bookkeeping"),
                               "label": "Skriv en rykker", "go": "company"}, stamp=",".join(sorted(str(i.get("nr")) for i in xs))))
    for q in docs.get("business.quotes") or []:
        d, slut = F.day(q.get("dato")), F.day(q.get("gyldig"))
        if q.get("status") != "sendt" or not d or (slut and slut < today):
            continue
        soon = slut and (slut - today).days <= 5
        if not soon and (today - d).days < 7:
            continue
        out.append(rec("tilbud_opfoelgning", str(q.get("id") or q.get("nr")), f"Følg op på tilbuddet til {navn(q.get('kunde'))}", area=CHANCE, priority=IMPORTANT if soon else LOW, source="app", approval=True,
                       found=f"Tilbud {q.get('nr')} blev sendt {dk(d)}" + (f" og udløber {dk(slut)}." if soon else ", og der er ikke sket mere."), why="Uden et svar bliver det sjældent til en ordre.",
                       advice="Jeg skriver en kort opfølgning som udkast.", benefit=f"En ordre på {F.kr(F.invoice_total(q))} inkl. moms." if F.invoice_total(q) else "En chance for ordren.",
                       evidence=[ev(f"Tilbud {q.get('nr')}, {q.get('dato')}, gyldigt til {q.get('gyldig') or 'ukendt'}", "Firma", f"tilbud:{q.get('id') or q.get('nr')}")],
                       action={**ask_agent(f"Skriv en kort og venlig opfølgning på tilbud {q.get('nr')} til {navn(q.get('kunde'))}. Lov ingen rabat. Læg den som udkast med mail_draft. Send ikke noget.", "sales"),
                               "label": "Skriv en opfølgning", "go": "company"}, stamp=f"{q.get('nr')}|{bool(soon)}"))
    visits: dict = {}
    for j in docs.get("business.jobs") or []:
        if j.get("status") != "aflyst" and F.day(j.get("dato")):
            visits.setdefault(j.get("kunde"), []).append(F.day(j["dato"]))
    for kid, ds in visits.items():
        last = max(ds)
        if kid in kunder and len(ds) >= 3 and 45 <= (today - last).days <= 365:
            out.append(rec("kunde_stille", str(kid), f"{navn(kid)} er blevet stille", area=CHANCE, nature=PREDICTION, priority=LOW, source="app", approval=True,
                           found=f"{len(ds)} vagter før, men ingen siden {dk(last)} og ingen planlagt.", why="En kunde, der kender dig, er lettere at få igen end en ny.", advice="Jeg skriver en kort hilsen som udkast.",
                           benefit="Måske flere vagter hos en kunde, du kender.", evidence=[ev(f"{len(ds)} vagter, seneste {last.isoformat()}", "Vagtplanen", f"kunde:{kid}")],
                           action={**ask_agent(f"Skriv en kort, venlig mail til {navn(kid)}, som ikke har haft besøg siden {last.isoformat()}. Spørg, om de har brug for hjælp. Læg den som udkast. Send ikke noget.", "sales"),
                                   "label": "Skriv en hilsen"}, stamp=last.isoformat()))
    waiting = [a for a in docs.get("ansog") or [] if isinstance(a, dict) and a.get("status") in ("kraever", "klar") and not ((d := F.day(a.get("frist"))) and d < today)]
    if waiting:
        soon = [a for a in waiting if (d := F.day(a.get("frist"))) and (d - today).days <= 5]
        out.append(rec("ansoegning_mangler", "alle", f"{plural(len(waiting), 'ansøgning venter', 'ansøgninger venter')} på dig", area=CHANCE, priority=IMPORTANT if soon else LOW, source="app",
                       found="De er skrevet, men ikke sendt" + (f". {plural(len(soon), 'frist er', 'frister er')} inden for fem dage." if soon else "."), why="Jarvis kunne ikke sende dem uden dig.",
                       advice="Åbn dem, og gør dem færdige.", benefit="Ansøgningerne når frem.", evidence=[ev(f"{a.get('titel')}, {a.get('virksomhed')}" + (f", frist {a['frist']}" if a.get("frist") else "")
                       + (f". {a['grund']}" if a.get("grund") else ""), "Jobsøgning", f"ansoegning:{a.get('id')}", C.USER) for a in waiting[:6]],
                       action=go("job", "Åbn ansøgningerne"), stamp=f"{bool(soon)}|" + ",".join(sorted(str(a.get("id")) for a in waiting))))
    return out


# ------------------------------------------------------------------ opgaver og agenter
def own_work(docs: dict, jobs: list[dict], approvals: list[dict], now: datetime, tz) -> list[dict]:
    out, today = [], now.astimezone(tz).date()
    late = [t for t in docs.get("tasks") or [] if isinstance(t, dict) and not t.get("done") and (d := when(t.get("due"), tz)) and (today - d.astimezone(tz).date()).days >= 3]
    if late:
        out.append(rec("opgaver_hober_sig_op", "alle", f"{plural(len(late), 'opgave', 'opgaver')} er mere end tre dage over tiden", area=RISK, priority=IMPORTANT if len(late) >= 3 else LOW, source="app",
                       found="De er ikke blevet klaret, og datoen er ikke flyttet.", why="Når listen ikke passer, holder man op med at bruge den.", advice="Jeg lægger en ny plan med realistiske datoer, som du kan sige ja til.",
                       benefit="En liste, du kan stole på.", evidence=[ev(f"{t.get('title') or t.get('text')}, frist {str(t.get('due'))[:10]}", "Opgaver", f"opgave:{t.get('id')}", C.USER) for t in late[:8]],
                       stamp=",".join(sorted(str(t.get("id")) for t in late)),
                       action={**ask_agent("De her opgaver er langt over tiden:\n" + "\n".join(f"- {str(t.get('title') or t.get('text'))[:120]} (frist {str(t.get('due'))[:10]})" for t in late[:12])
                                           + "\nSe i kalenderen, hvornår der er plads. Foreslå en ny dato til hver, og sig, hvilke der bør droppes. Ret ikke noget.", "planning"), "label": "Lav en ny plan"}))
    for j in jobs or []:
        d = when(j.get("finished_at"), timezone.utc)
        if j.get("status") in ("failed", "review_failed", "timed_out") and d and now - d < timedelta(days=3):
            out.append(rec("opgave_fejlet", str(j["id"]), f"En agent blev ikke færdig: {str(j.get('goal') or '')[:80]}", area=RISK, priority=IMPORTANT, source="agenter", found=str(j.get("error") or "Resultatet blev ikke godkendt i kontrollen.")[:300],
                           why="Opgaven er ikke løst, selvom den er sat i gang.", advice="Se, hvad der gik galt, og prøv igen.", benefit="Intet bliver glemt i stilhed.",
                           evidence=[ev(f"Opgave #{j['id']}: {j['status']}", "Agenter", f"job:{j['id']}")], action=go("live", "Se opgaven"), stamp=f"{j['id']}|{j['status']}"))
    old = [a for a in approvals or [] if (d := when(a.get("created_at"), timezone.utc)) and now - d > timedelta(hours=24)]
    if old:
        out.append(rec("godkendelse_venter", "alle", f"{plural(len(old), 'handling har', 'handlinger har')} ventet på dit ja i over et døgn", area=DUTY, priority=IMPORTANT, source="agenter",
                       found="Agenterne kan ikke komme videre, før du siger ja eller nej.", why="Arbejdet bag dem står stille.", advice="Tag stilling til dem.", benefit="Agenterne kan gøre deres arbejde færdigt.",
                       evidence=[ev(str(a.get("summary") or a.get("tool")), f"Agent: {a.get('agent')}", f"godkendelse:{a.get('id')}") for a in old[:6]], action=go("agents", "Tag stilling"),
                       stamp=",".join(sorted(str(a.get("id")) for a in old))))
    return out


# ------------------------------------------------------------------ dokumenter og hjem
def documents(found: list[dict]) -> list[dict]:
    """found = deadlines.upcoming(...)"""
    out = []
    for x in found:
        d = date.fromisoformat(x["date"])
        out.append(rec("dokument_frist", f"{x['doc_id']}:{x['kind']}:{x['date']}", f"{x['label']} {dk(d)}: {x['doc']}", area=DUTY, nature=INFERRED if x["inferred"] else FACT, source="dokumenter", untrusted=True,
                       priority=URGENT if x["days"] <= 3 else IMPORTANT if x["days"] <= 14 else LOW, found=("Jeg har regnet datoen ud af varslet og udløbsdatoen i dokumentet." if x["inferred"] else f"Datoen står i dokumentet {x['doc']}."),
                       why={"opsigelse": "Efter den dag er du bundet videre.", "udloeb": "Aftalen eller dokumentet gælder ikke længere bagefter.", "fornyelse": "Den fortsætter af sig selv, hvis du ikke gør noget."}.get(x["kind"], "En frist, der bliver overskredet, kan koste penge."),
                       advice="Læs stedet i dokumentet, før du handler. Jeg er ikke advokat.", benefit="Du bestemmer selv, om det skal fortsætte.", evidence=[ev(f"“{x['quote']}”", x["doc"], f"dokument:{x['doc_id']}", C.EXTERNAL)],
                       action=go("docs", "Åbn dokumenter"), stamp=f"{x['date']}|{x['days'] <= 3}|{x['days'] <= 14}"))
    return out


def new_versions(docs: list[dict], today: date) -> list[dict]:
    """En ny udgave af et dokument, der er lagt ind den seneste måned: hvad er ændret siden den forrige?"""
    from app.personal import versions as V
    out = []
    for old, new in V.pairs(docs):
        d = F.day(new.get("at"))
        if not d or (today - d).days > 30:
            continue
        cs = V.changes(old["text"], new["text"])
        if not cs:
            continue
        big = [c for c in cs if c["kind"] in ("beloeb", "dato")]
        out.append(rec("dokument_aendret", str(new["id"]), f"{plural(len(cs), 'ændring', 'ændringer')} i {str(new['name'])[:90]}", area=RISK if big else DUTY, priority=IMPORTANT if big else LOW, source="dokumenter", untrusted=True,
                       found=f"Sammenlignet med {str(old['name'])[:90]}." + (f" {plural(len(big), 'ændring handler', 'ændringer handler')} om beløb eller datoer." if big else ""),
                       why="En ændring i en aftale kan være let at overse.", advice="Læs ændringerne, før du siger ja til den nye udgave. Jeg er ikke advokat.", benefit="Du ved, hvad du siger ja til.",
                       evidence=[ev(V.as_text(c), V.NAMES[c["kind"]], f"dokument:{new['id']}", C.EXTERNAL) for c in cs[:8]], action=go("docs", "Åbn dokumenter"), stamp=f"{old['id']}|{new['id']}"))
    return out


def home(docs: dict, today: date) -> list[dict]:
    """Faste pligter i hjemmet og rejser, der nærmer sig, med noget, der mangler på listen."""
    out, rows = [], [x for x in docs.get("hjem") or [] if isinstance(x, dict)]
    for x in rows:
        if x.get("type") == "fast" and F.day(x.get("sidst")) and int(F.num(x.get("dage"))) > 0:
            nxt = F.day(x["sidst"]) + timedelta(days=int(F.num(x["dage"])))
            if nxt <= today:
                out.append(rec("hjem_fast", str(x.get("id")), f"Tid til: {x.get('navn')}", area=DUTY, priority=LOW, source="app", found=f"Sidst gjort {dk(F.day(x['sidst']))}. Det skal gøres hver {int(F.num(x['dage']))}. dag.",
                               why="Du har selv sat det op.", advice="Gør det, og sæt hak ved det under Hjem.", benefit="Det bliver ikke glemt.", evidence=[ev(str(x.get("navn")), "Hjem", f"hjem:{x.get('id')}", C.USER)], action=go("stab", "Åbn Hjem"), stamp=str(x["sidst"])))
        if x.get("type") == "rejse" and (d := F.day(x.get("fra"))) and 0 <= (d - today).days <= 7:
            left = [str(p.get("navn")) for p in x.get("liste") or [] if isinstance(p, dict) and not p.get("done")]
            if left:
                out.append(rec("rejse_mangler", str(x.get("id")), f"{x.get('navn')}: {plural(len(left), 'ting', 'ting')} mangler", area=DUTY, priority=URGENT if (d - today).days <= 1 else IMPORTANT, source="app", found=f"Du rejser {dk(d)}. Mangler: {', '.join(left[:6])}.",
                               why="Noget, der er glemt, er svært at ordne undervejs.", advice="Gå listen igennem.", benefit="En rolig afrejse.", evidence=[ev(n, "Hjem", f"hjem:{x.get('id')}", C.USER) for n in left[:6]], action=go("stab", "Åbn listen"), stamp=f"{x['fra']}|{len(left)}|{(d - today).days <= 1}"))
    return out


def waiting(docs: dict, mails, now: datetime, tz) -> list[dict]:
    """Det, brugeren venter på fra andre. Har de skrevet, siges det. Ellers foreslås en opfølgning, når dagen er der."""
    out, today = [], now.astimezone(tz).date()
    for x in docs.get("hjem") or []:
        if not isinstance(x, dict) or x.get("type") != "venter" or x.get("done") or not x.get("navn"):
            continue
        navn, om, since = str(x["navn"])[:80], str(x.get("om") or "").strip()[:160], F.num(x.get("createdAt")) / 1000
        key = C.norm(navn)
        came = next((m for m in mails or () if len(key) >= 3 and re.search(rf"(?<!\w){re.escape(key)}(?!\w)", C.norm(f"{m.get('from_name') or ''} {m.get('from') or ''}"))
                     and (d := when(m.get("date"), tz)) and d.timestamp() > since), None)
        sag = f"{navn}, {om}" if om else navn
        if came:
            out.append(rec("venter_svar", f"kom:{x.get('id')}", f"{navn} har skrevet", area=DUTY, nature=INFERRED, priority=IMPORTANT, source="mail", untrusted=True, found=f"Du venter på {sag}. Der er kommet en mail: “{str(came.get('subject') or 'Uden emne')[:120]}”.",
                           why="Det kan være svaret.", advice="Læs den, og sæt hak ved det, du ventede på.", benefit="Sagen kan komme videre.", evidence=[ev(f"Mail fra {came.get('from')}", f"Mail ({came.get('account') or 'indbakke'})", f"mail:{came.get('source')}|{came.get('uid')}", C.EXTERNAL)],
                           action=go("indbakke", "Læs mailen"), stamp=str(came.get("uid"))))
        elif (d := F.day(x.get("dato"))) and d <= today:
            out.append(rec("venter_svar", str(x.get("id")), f"Du venter stadig på {navn}", area=RISK, priority=IMPORTANT if (today - d).days < 14 else LOW, source="app", approval=True, found=(f"Det handler om: {om}. " if om else "") + f"Du ville følge op {dk(d)}.",
                           why="Uden en opfølgning går sagen let i stå.", advice="Jeg skriver en kort, venlig opfølgning som udkast.", benefit="Du får et svar, eller ved, at du skal videre.", evidence=[ev(sag, "Du venter på", f"hjem:{x.get('id')}", C.USER)],
                           action={**ask_agent(f"Jeg venter på svar fra {navn}" + (f" om {om}" if om else "") + ". Find den seneste mail med mail_inbox eller context_lookup, og skriv en kort, venlig opfølgning som udkast med mail_draft. Findes adressen ikke, så vis teksten. Send ikke noget."), "label": "Skriv en opfølgning"},
                           stamp=str(x.get("dato"))))
    return out[:8]


def _moves_text(r: dict | None) -> str:
    if not r or not r["moves"]:
        return "Se planen, og vælg, hvad der skal vente eller droppes."
    m = " og ".join(f"“{x['title'][:60]}” til {dk(date.fromisoformat(x['to']))}" for x in r["moves"][:3])
    return f"Flyt {m}" + (", så går det op." if r["solved"] else ". Det hjælper, men løser ikke det hele.") + " Du kan gøre det med ét tryk under Lige nu."


def pressure(docs: dict, events, now: datetime, tz, hours: dict | None = None) -> list[dict]:
    """Går de næste to uger op? Siges, mens der stadig er tid til at flytte noget."""
    from app.personal import planner as PL
    cap = PL.capacity(docs.get("tasks") or [], events, now, tz, hours=hours)
    s = cap["short"]
    if not s:
        return []
    d, today = date.fromisoformat(s["date"]), now.astimezone(tz).date()
    n = round(s["minutes"] / 60 * 2) / 2
    timer = f"{n:g}".replace(".", ",") + (" time" if n == 1 else " timer") if n >= 1 else f"{s['minutes']} minutter"
    dag = "i dag" if d == today else "i morgen" if (d - today).days == 1 else dk(d)
    return [rec("uge_presset", "alle", f"Du mangler {timer} {'' if d == today else 'inden '}{dag}".replace("  ", " "), area=RISK, nature=PREDICTION, priority=URGENT if (d - today).days <= 1 else IMPORTANT, source="kalender",
                found=f"Det, der har frist senest {dag}, tager længere tid, end der er ledig i kalenderen." + (f" {plural(s['guessed'], 'varighed er', 'varigheder er')} et skøn." if s["guessed"] else ""),
                why="Noget når ikke at blive færdigt, medmindre du flytter eller dropper det.", advice=_moves_text(PL.rebalance(docs.get("tasks") or [], events, now, tz, hours=hours)), benefit="Du bestemmer selv, hvad der må vente.",
                evidence=[ev(f"{t['title']}: {t['minutes']} min.", "Opgaver", f"opgave:{t['id']}", C.USER) for t in s["tasks"][:8]], action=go("stab", "Se planen"), stamp=f"{s['date']}|{n:g}|{(d - today).days <= 1}")]


def low_balance(docs: dict, balance: dict | None, today: date) -> list[dict]:
    """Ud fra den saldo, brugeren selv har skrevet. Er den over to uger gammel, siges der ikke noget."""
    at = F.day((balance or {}).get("at"))
    if not at or (today - at).days > 14:
        return []
    flow = F.cashflow(docs.get("bills") or [], today, F.num(balance.get("amount")), days=45)
    low = flow["lavest"]
    if low["saldo"] >= 0:
        return []
    d = F.day(low["dato"])
    return [rec("saldo_lav", "privat", f"Pengene slipper op omkring {dk(d)}", area=RISK, nature=PREDICTION, priority=URGENT if (d - today).days <= 5 else IMPORTANT, source="app", found=f"Med de regninger, jeg kender, mangler der {F.kr(-low['saldo'])}. Saldoen er den, du skrev {dk(at)}.",
                why="En regning, der ikke kan betales, giver gebyr.", advice="Se kurven under Økonomi, og flyt eller aftal en ny frist i god tid.", benefit="Du når at handle, før det koster.",
                evidence=[ev(f"{p['hvem']}: {F.kr(-p['beloeb'])}, {p['dato']}" + (" (forventet)" if p["slags"] == "forventet" else ""), "Regninger", "", C.USER) for p in flow["poster"] if p["beloeb"] < 0][:8], action=go("stab", "Se økonomien"), stamp=f"{low['dato']}|{round(low['saldo'], -2)}")]


def all_insights(docs: dict, *, mails=(), events=(), me=(), jobs=(), approvals=(), deadlines=(), files=(), hours: dict | None = None, trip=None, balance: dict | None = None, graph: C.Graph, now: datetime, timezone_name: str = "Europe/Copenhagen", frist: int = 8) -> list[dict]:
    tz = ZoneInfo(timezone_name)
    today = now.astimezone(tz).date()
    found = [*unanswered(mails, {C.addr(x) for x in me}, graph, now, tz), *calendar(events, graph, now, tz, trip), *money(docs, today), *business(docs, today, frist), *documents(list(deadlines)), *new_versions(list(files), today), *home(docs, today),
             *waiting(docs, mails, now, tz), *pressure(docs, events, now, tz, hours), *low_balance(docs, balance, today), *own_work(docs, list(jobs), list(approvals), now, tz)]
    uniq = {r["key"]: r for r in found}
    return sorted(uniq.values(), key=lambda r: (RANK[r["priority"]], r["kind"]))
