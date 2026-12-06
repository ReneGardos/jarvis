"""Forretningsplaner: research → idétest → plan → finansiel model → komplet mappe (Word, Excel, PowerPoint, billeder).

Regnestykkerne (finansiel model, idé-score, scenarier) er rene funktioner i kode – AI'en skriver tekst og antagelser,
men regner aldrig selv. Excel-modellen har rigtige formler, så antagelserne kan ændres i arket.
"""
from __future__ import annotations

import io
import json
import math
import re
import zipfile
from datetime import date

SKAT = 0.22          # selskabsskat 2026
MONTHS = 36

DEFAULTS = {
    "model": "abonnement",        # abonnement | engangs
    "pris": 499.0,                # kr ekskl. moms pr. kunde pr. måned (abonnement) eller pr. salg (engangs)
    "start_kunder": 0,
    "nye_kunder_md": 10,          # nye kunder/salg i måned 1
    "vaekst_pct_md": 8.0,         # vækst i antal nye kunder pr. måned
    "max_nye_kunder_md": 400,
    "churn_pct_md": 3.0,          # abonnement: andel kunder der stopper pr. måned
    "vareforbrug_pct": 20.0,      # direkte omkostninger i % af omsætning
    "cac": 400.0,                 # markedsføring pr. ny kunde
    "marketing_fast_md": 5000.0,
    "loen_md": 0.0,               # løn i alt pr. måned fra start
    "loen_efter_md": [],          # [{"maaned": 7, "beloeb": 38000}] – nye stillinger
    "faste_md": 6000.0,           # husleje, software, forsikring, revisor …
    "startinvestering": 50000.0,
    "egenkapital": 100000.0,
    "laan": 0.0,
    "rente_pct": 7.0,
}

CRITERIA = [  # (nøgle, navn, vægt)
    ("problem", "Problemets størrelse og smerte", 15),
    ("marked", "Markedsstørrelse og vækst", 15),
    ("betalingsvilje", "Betalingsvilje", 15),
    ("konkurrence", "Konkurrencesituation / differentiering", 10),
    ("oekonomi", "Enhedsøkonomi (margin, CAC, LTV)", 15),
    ("skalerbarhed", "Skalerbarhed og automatisering", 10),
    ("eksekvering", "Evne til at eksekvere (dig, ressourcer, timing)", 10),
    ("risiko", "Risiko (regulering, afhængigheder) – høj = lav risiko", 10),
]


# ---------------- Rene beregninger ----------------
def _num(v, d=0.0) -> float:
    try:
        if isinstance(v, str):
            v = v.replace(".", "").replace(",", ".") if re.match(r"^\d{1,3}(\.\d{3})+(,\d+)?$", v.strip()) else v.replace(",", ".")
        x = float(v)
        return x if math.isfinite(x) else d
    except (TypeError, ValueError):
        return d


def clean_assumptions(a: dict | None) -> dict:
    out = dict(DEFAULTS)
    for k, v in (a or {}).items():
        if k not in DEFAULTS or v is None or v == "":
            continue
        if k == "model":
            out[k] = "engangs" if str(v).lower().startswith(("eng", "salg", "one")) else "abonnement"
        elif k == "loen_efter_md":
            out[k] = [{"maaned": int(_num(x.get("maaned"), 1)), "beloeb": _num(x.get("beloeb"))} for x in (v or []) if isinstance(x, dict)][:12]
        else:
            out[k] = max(0.0, _num(v, DEFAULTS[k]))
    out["churn_pct_md"] = min(out["churn_pct_md"], 60.0)
    out["vareforbrug_pct"] = min(out["vareforbrug_pct"], 100.0)
    return out


def financial_model(assumptions: dict | None = None, months: int = MONTHS) -> dict:
    """Månedlig model over 36 måneder + nøgletal. Samme logik som formlerne i Excel-arket. Ren funktion."""
    a = clean_assumptions(assumptions)
    abo = a["model"] == "abonnement"
    kunder = a["start_kunder"]
    akk_ebitda = 0.0
    kasse = a["egenkapital"] + a["laan"] - a["startinvestering"]
    laan_rest = a["laan"]
    rows = []
    for m in range(1, months + 1):
        nye = min(a["nye_kunder_md"] * (1 + a["vaekst_pct_md"] / 100) ** (m - 1), a["max_nye_kunder_md"])
        if abo:
            kunder = kunder * (1 - a["churn_pct_md"] / 100) + nye
            oms = kunder * a["pris"]
        else:
            kunder = nye
            oms = nye * a["pris"]
        vare = oms * a["vareforbrug_pct"] / 100
        db = oms - vare
        mkt = nye * a["cac"] + a["marketing_fast_md"]
        loen = a["loen_md"] + sum(x["beloeb"] for x in a["loen_efter_md"] if m >= x["maaned"])
        ebitda = db - mkt - loen - a["faste_md"]
        prev = akk_ebitda
        akk_ebitda += ebitda
        skat = SKAT * max(0.0, max(0.0, akk_ebitda) - max(0.0, prev))
        rente = laan_rest * a["rente_pct"] / 100 / 12
        afdrag = min(laan_rest, a["laan"] / 60) if a["laan"] else 0.0
        laan_rest -= afdrag
        kasse += ebitda - skat - rente - afdrag
        rows.append({"maaned": m, "nye": round(nye, 1), "kunder": round(kunder, 1), "omsaetning": round(oms), "vareforbrug": round(vare),
                     "daekningsbidrag": round(db), "marketing": round(mkt), "loen": round(loen), "faste": round(a["faste_md"]),
                     "ebitda": round(ebitda), "skat": round(skat), "renter": round(rente), "afdrag": round(afdrag), "likviditet": round(kasse)})
    yr = lambda k, y: round(sum(r[k] for r in rows[(y - 1) * 12: y * 12]))  # noqa: E731
    be = next((r["maaned"] for r in rows if r["ebitda"] > 0), None)
    lav = min(rows, key=lambda r: r["likviditet"])
    gm = 1 - a["vareforbrug_pct"] / 100
    ltv = (a["pris"] * gm / (a["churn_pct_md"] / 100)) if abo and a["churn_pct_md"] > 0 else a["pris"] * gm
    payback = (a["cac"] / (a["pris"] * gm)) if abo and a["pris"] * gm > 0 else None
    summary = {
        "aar": [{"aar": y, "omsaetning": yr("omsaetning", y), "daekningsbidrag": yr("daekningsbidrag", y), "ebitda": yr("ebitda", y),
                 "resultat_efter_skat": yr("ebitda", y) - yr("skat", y), "kunder_ultimo": round(rows[y * 12 - 1]["kunder"])} for y in (1, 2, 3)],
        "break_even_maaned": be,
        "laveste_likviditet": lav["likviditet"], "laveste_likviditet_maaned": lav["maaned"],
        "kapitalbehov": max(0, -lav["likviditet"]),
        "bruttomargin_pct": round(gm * 100, 1),
        "ltv": round(ltv), "cac": round(a["cac"]), "ltv_cac": round(ltv / a["cac"], 1) if a["cac"] else None,
        "payback_maaneder": round(payback, 1) if payback else None,
        "likviditet_slut": rows[-1]["likviditet"],
    }
    return {"antagelser": a, "maaneder": rows, "resume": summary}


def scenarios(assumptions: dict | None) -> dict:
    """Pessimistisk / forventet / optimistisk. Ren funktion."""
    a = clean_assumptions(assumptions)
    pes = {**a, "vaekst_pct_md": a["vaekst_pct_md"] * 0.5, "churn_pct_md": a["churn_pct_md"] * 1.5, "cac": a["cac"] * 1.4, "pris": a["pris"] * 0.9}
    opt = {**a, "vaekst_pct_md": a["vaekst_pct_md"] * 1.4, "churn_pct_md": a["churn_pct_md"] * 0.7, "cac": a["cac"] * 0.8, "pris": a["pris"] * 1.05}
    out = {}
    for name, x in (("pessimistisk", pes), ("forventet", a), ("optimistisk", opt)):
        r = financial_model(x)["resume"]
        out[name] = {"omsaetning_aar3": r["aar"][2]["omsaetning"], "ebitda_aar3": r["aar"][2]["ebitda"],
                     "break_even_maaned": r["break_even_maaned"], "kapitalbehov": r["kapitalbehov"]}
    return out


def idea_score(scores: dict | None) -> dict:
    """Vægtet idé-score 0–100 ud fra 1–10 pr. kriterium. Ren funktion."""
    rows, tot, wsum = [], 0.0, 0
    for k, navn, w in CRITERIA:
        s = scores.get(k) if isinstance(scores, dict) else None
        if isinstance(s, dict):
            val, why = _num(s.get("score"), 0), str(s.get("begrundelse", ""))[:400]
        else:
            val, why = _num(s, 0), ""
        val = max(0.0, min(10.0, val))
        rows.append({"noegle": k, "kriterium": navn, "vaegt": w, "score": val, "begrundelse": why})
        tot += val * w
        wsum += w
    total = round(tot / wsum * 10) if wsum else 0
    dom = ("Stærk idé – byg en første version og test på rigtige kunder" if total >= 75 else
           "Lovende, men test de svage punkter før du investerer" if total >= 60 else
           "Tvivlsom – ændr idéen eller find bevis for efterspørgsel først" if total >= 45 else
           "Svag – brug ikke penge på den i nuværende form")
    weakest = sorted(rows, key=lambda r: r["score"])[:3]
    return {"total": total, "dom": dom, "kriterier": rows, "svageste": [r["kriterium"] for r in weakest]}


def kr(n) -> str:
    return f"{round(n or 0):,}".replace(",", ".") + " kr"


# ---------------- Billeder (PNG via Pillow, SVG som tekst) ----------------
def _font(size: int):
    from PIL import ImageFont
    for f in ("DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "Arial.ttf"):
        try:
            return ImageFont.truetype(f, size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def hex_rgb(h: str, d=(212, 175, 55)) -> tuple:
    h = str(h or "").lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) if re.fullmatch(r"[0-9a-fA-F]{6}", h) else d


def chart_png(title: str, labels: list[str], series: list[tuple[str, list[float], str]], kind: str = "line", w: int = 1200, h: int = 640) -> bytes:
    """Simpel, ren graf som PNG (linje eller søjler)."""
    from PIL import Image, ImageDraw
    img = Image.new("RGB", (w, h), (255, 255, 255))
    d = ImageDraw.Draw(img)
    L, R, T, B = 110, 40, 80, 70
    d.text((L, 24), title, fill=(20, 24, 33), font=_font(30))
    vals = [v for _, s, _ in series for v in s] or [0]
    lo, hi = min(0, min(vals)), max(vals) or 1
    if hi == lo:
        hi = lo + 1
    y = lambda v: T + (h - T - B) * (1 - (v - lo) / (hi - lo))  # noqa: E731
    f = _font(16)
    for k in range(6):
        v = lo + (hi - lo) * k / 5
        d.line([(L, y(v)), (w - R, y(v))], fill=(232, 234, 238), width=1)
        d.text((10, y(v) - 9), f"{v / 1000:,.0f}k".replace(",", "."), fill=(110, 116, 128), font=f)
    if lo < 0:
        d.line([(L, y(0)), (w - R, y(0))], fill=(150, 150, 150), width=2)
    n = max(1, len(labels))
    step = (w - L - R) / n
    for i, lab in enumerate(labels):
        if n <= 12 or i % max(1, n // 12) == 0:
            d.text((L + step * i + 2, h - B + 12), str(lab), fill=(110, 116, 128), font=f)
    for si, (name, s, col) in enumerate(series):
        c = hex_rgb(col)
        if kind == "bar":
            bw = step / (len(series) + 1)
            for i, v in enumerate(s):
                x0 = L + step * i + bw * si + bw / 2
                d.rectangle([x0, min(y(v), y(0)), x0 + bw * 0.9, max(y(v), y(0))], fill=c)
        else:
            pts = [(L + step * i + step / 2, y(v)) for i, v in enumerate(s)]
            if len(pts) > 1:
                d.line(pts, fill=c, width=4, joint="curve")
        d.rectangle([w - R - 260, T - 50 + si * 24, w - R - 244, T - 34 + si * 24], fill=c)
        d.text((w - R - 236, T - 52 + si * 24), name, fill=(20, 24, 33), font=f)
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def market_png(tam: float, sam: float, som: float, color: str) -> bytes:
    from PIL import Image, ImageDraw
    w, h = 1000, 640
    img = Image.new("RGB", (w, h), (255, 255, 255))
    d = ImageDraw.Draw(img)
    c = hex_rgb(color)
    d.text((40, 24), "Markedsstørrelse (TAM / SAM / SOM)", fill=(20, 24, 33), font=_font(30))
    cx, cy = 340, 360
    for frac, val, name, alpha in ((1.0, tam, "TAM", 0.18), (0.66, sam, "SAM", 0.4), (0.34, som, "SOM", 0.85)):
        r = 250 * frac
        fill = tuple(int(255 - (255 - ch) * alpha) for ch in c)
        d.ellipse([cx - r, cy + 250 - 2 * r, cx + r, cy + 250], fill=fill, outline=c, width=2)
    for i, (name, val) in enumerate((("TAM – hele markedet", tam), ("SAM – det du kan nå", sam), ("SOM – realistisk andel (3 år)", som))):
        d.text((640, 220 + i * 90), name, fill=(20, 24, 33), font=_font(22))
        d.text((640, 250 + i * 90), kr(val) + " / år", fill=c, font=_font(26))
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


def logo_svg(name: str, color: str, color2: str = "#0A0A0A") -> str:
    initials = "".join(w[0] for w in re.findall(r"[A-Za-zÆØÅæøå0-9]+", name)[:2]).upper() or "N"
    safe = re.sub(r"[<>&\"]", "", name)[:40]
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 200" width="640" height="200">
  <rect x="10" y="10" width="180" height="180" rx="40" fill="{color2}"/>
  <circle cx="100" cy="100" r="62" fill="none" stroke="{color}" stroke-width="6"/>
  <text x="100" y="122" font-family="Helvetica, Arial, sans-serif" font-size="64" font-weight="700" fill="{color}" text-anchor="middle">{initials}</text>
  <text x="220" y="115" font-family="Helvetica, Arial, sans-serif" font-size="46" font-weight="700" fill="{color2}">{safe}</text>
</svg>'''


# ---------------- Mappe: Word, Excel, PowerPoint ----------------
SECTIONS = [  # (nøgle i planen, overskrift)
    ("resume", "Resumé"), ("problem", "Problem"), ("loesning", "Løsning og produkt"), ("marked", "Markedet"),
    ("kunder", "Målgruppe og kunder"), ("konkurrence", "Konkurrenter og differentiering"), ("forretningsmodel", "Forretningsmodel og priser"),
    ("go_to_market", "Markedsføring og salg (go-to-market)"), ("drift", "Drift, leverandører og systemer"),
    ("organisation", "Organisation og kompetencer"), ("jura", "Jura, selskab og regler"), ("risici", "Risici og modtræk"),
    ("milepaele", "Milepæle og handlingsplan"),
]


def _txt(v) -> str:
    if v is None:
        return ""
    if isinstance(v, str):
        return v
    if isinstance(v, list):
        return "\n".join("• " + (_txt(x) if not isinstance(x, dict) else " – ".join(_txt(y) for y in x.values())) for x in v)
    if isinstance(v, dict):
        return "\n".join(f"{k}: {_txt(x)}" for k, x in v.items())
    return str(v)


def build_docx(plan: dict, fm: dict, score: dict, images: dict) -> bytes:
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.shared import Inches, Pt, RGBColor
    navn = plan.get("navn") or "Forretningsplan"
    col = hex_rgb(plan.get("farve"))
    doc = Document()
    st = doc.styles["Normal"]
    st.font.name = "Calibri"
    st.font.size = Pt(11)
    for lvl in (1, 2):
        doc.styles[f"Heading {lvl}"].font.color.rgb = RGBColor(*col) if lvl == 1 else RGBColor(0x1A, 0x1A, 0x1A)
    t = doc.add_paragraph()
    t.alignment = WD_ALIGN_PARAGRAPH.LEFT
    r = t.add_run(navn)
    r.bold, r.font.size, r.font.color.rgb = True, Pt(34), RGBColor(*col)
    if plan.get("slogan"):
        doc.add_paragraph(plan["slogan"])
    doc.add_paragraph(f"Forretningsplan · {date.today().strftime('%d.%m.%Y')} · udarbejdet med Jarvis")
    if images.get("omsaetning.png"):
        doc.add_picture(io.BytesIO(images["omsaetning.png"]), width=Inches(6))
    doc.add_page_break()
    doc.add_heading("Indhold", 1)
    for i, (_, h) in enumerate(SECTIONS + [("", "Idétest og feedback"), ("", "Finansiel plan"), ("", "Valideringsplan"), ("", "Kilder")], 1):
        doc.add_paragraph(f"{i}. {h}")
    doc.add_page_break()
    for key, head in SECTIONS:
        doc.add_heading(head, 1)
        val = plan.get(key)
        if key == "konkurrence" and isinstance(val, dict) and val.get("konkurrenter"):
            if val.get("tekst"):
                doc.add_paragraph(_txt(val["tekst"]))
            tb = doc.add_table(rows=1, cols=4)
            tb.style = "Light Grid Accent 1"
            for c, h in zip(tb.rows[0].cells, ("Konkurrent", "Pris", "Styrker", "Svagheder")):
                c.text = h
            for k in val["konkurrenter"][:10]:
                row = tb.add_row().cells
                for c, f in zip(row, ("navn", "pris", "styrker", "svagheder")):
                    c.text = _txt(k.get(f))
            if val.get("differentiering"):
                doc.add_paragraph("Differentiering: " + _txt(val["differentiering"]))
        elif key == "marked" and isinstance(val, dict):
            doc.add_paragraph(_txt(val.get("tekst")))
            for lab, k in (("TAM", "tam"), ("SAM", "sam"), ("SOM", "som")):
                if val.get(k):
                    doc.add_paragraph(f"{lab}: {kr(_num(val[k]))} pr. år – {_txt(val.get(k + '_forklaring'))}", style="List Bullet")
            if images.get("marked.png"):
                doc.add_picture(io.BytesIO(images["marked.png"]), width=Inches(5.5))
        else:
            for para in _txt(val).split("\n"):
                if para.strip():
                    doc.add_paragraph(para.lstrip("• "), style="List Bullet" if para.startswith("• ") else None)
        if key == "risici" and plan.get("swot"):
            doc.add_heading("SWOT", 2)
            sw = plan["swot"]
            tb = doc.add_table(rows=2, cols=2)
            tb.style = "Light Grid Accent 1"
            for cell, (lab, k) in zip([c for r in tb.rows for c in r.cells], (("Styrker", "styrker"), ("Svagheder", "svagheder"), ("Muligheder", "muligheder"), ("Trusler", "trusler"))):
                cell.text = lab + "\n" + _txt(sw.get(k))
    doc.add_heading("Idétest og feedback", 1)
    doc.add_paragraph(f"Samlet score: {score['total']}/100 – {score['dom']}")
    tb = doc.add_table(rows=1, cols=4)
    tb.style = "Light Grid Accent 1"
    for c, h in zip(tb.rows[0].cells, ("Kriterium", "Vægt", "Score", "Begrundelse")):
        c.text = h
    for k in score["kriterier"]:
        row = tb.add_row().cells
        row[0].text, row[1].text, row[2].text, row[3].text = k["kriterium"], f"{k['vaegt']} %", f"{k['score']:g}/10", k["begrundelse"]
    if plan.get("feedback"):
        doc.add_heading("Ærlig feedback", 2)
        doc.add_paragraph(_txt(plan["feedback"]))
    doc.add_heading("Finansiel plan", 1)
    rs = fm["resume"]
    a = fm["antagelser"]
    doc.add_paragraph(f"Model: {a['model']}, pris {kr(a['pris'])} ekskl. moms, {a['nye_kunder_md']:g} nye kunder i måned 1, vækst {a['vaekst_pct_md']:g} %/md"
                      + (f", churn {a['churn_pct_md']:g} %/md" if a["model"] == "abonnement" else "") + f", CAC {kr(a['cac'])}.")
    tb = doc.add_table(rows=1, cols=5)
    tb.style = "Light Grid Accent 1"
    for c, h in zip(tb.rows[0].cells, ("År", "Omsætning", "Dækningsbidrag", "EBITDA", "Kunder ultimo")):
        c.text = h
    for y in rs["aar"]:
        row = tb.add_row().cells
        row[0].text, row[1].text, row[2].text, row[3].text, row[4].text = str(y["aar"]), kr(y["omsaetning"]), kr(y["daekningsbidrag"]), kr(y["ebitda"]), str(y["kunder_ultimo"])
    doc.add_paragraph(f"Break-even (EBITDA): {'måned ' + str(rs['break_even_maaned']) if rs['break_even_maaned'] else 'ikke inden for 36 måneder'}. "
                      f"Laveste likviditet: {kr(rs['laveste_likviditet'])} (måned {rs['laveste_likviditet_maaned']}). Kapitalbehov: {kr(rs['kapitalbehov'])}. "
                      f"LTV/CAC: {rs['ltv_cac'] if rs['ltv_cac'] is not None else '–'}.")
    for img in ("likviditet.png",):
        if images.get(img):
            doc.add_picture(io.BytesIO(images[img]), width=Inches(6))
    sc = plan.get("_scenarier") or {}
    if sc:
        doc.add_heading("Scenarier", 2)
        tb = doc.add_table(rows=1, cols=5)
        tb.style = "Light Grid Accent 1"
        for c, h in zip(tb.rows[0].cells, ("Scenarie", "Omsætning år 3", "EBITDA år 3", "Break-even", "Kapitalbehov")):
            c.text = h
        for nm, v in sc.items():
            row = tb.add_row().cells
            row[0].text, row[1].text, row[2].text = nm, kr(v["omsaetning_aar3"]), kr(v["ebitda_aar3"])
            row[3].text, row[4].text = (f"md. {v['break_even_maaned']}" if v["break_even_maaned"] else "> 36 md."), kr(v["kapitalbehov"])
    doc.add_heading("Valideringsplan (de næste 30 dage)", 1)
    for e in plan.get("eksperimenter") or []:
        if isinstance(e, dict):
            doc.add_paragraph(f"{_txt(e.get('test'))} – succes hvis: {_txt(e.get('succeskriterie'))} ({_txt(e.get('pris'))}, {_txt(e.get('tid'))})", style="List Number")
        else:
            doc.add_paragraph(_txt(e), style="List Number")
    doc.add_heading("Kilder", 1)
    for i, s in enumerate(plan.get("_kilder") or [], 1):
        doc.add_paragraph(f"[{i}] {s.get('title', '')} – {s.get('url', '')}")
    doc.add_paragraph("Tallene er et overslag ud fra antagelser. Test dem på rigtige kunder, og tal med revisor/rådgiver før store beslutninger.")
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


def build_xlsx(plan: dict, fm: dict) -> bytes:
    """Excel med rigtige formler: ret antagelserne i arket, så regner hele modellen om."""
    from openpyxl import Workbook
    from openpyxl.chart import LineChart, Reference
    from openpyxl.styles import Font, PatternFill
    a = fm["antagelser"]
    col = "%02X%02X%02X" % hex_rgb(plan.get("farve"))
    wb = Workbook()
    ws = wb.active
    ws.title = "Antagelser"
    head = Font(bold=True, color="FFFFFF")
    fill = PatternFill("solid", fgColor="1A1A1A")
    inp = PatternFill("solid", fgColor="FFF4CC")
    ws["A1"], ws["A1"].font = f"{plan.get('navn') or 'Forretningsplan'} – antagelser (gule felter kan ændres)", Font(bold=True, size=14, color=col)
    rows = [("Model (abonnement=1, engangs=0)", 1 if a["model"] == "abonnement" else 0), ("Pris pr. kunde/salg (kr ekskl. moms)", a["pris"]),
            ("Startkunder", a["start_kunder"]), ("Nye kunder måned 1", a["nye_kunder_md"]), ("Vækst i nye kunder pr. md (%)", a["vaekst_pct_md"] / 100),
            ("Maks. nye kunder pr. md", a["max_nye_kunder_md"]), ("Churn pr. md (%)", a["churn_pct_md"] / 100), ("Vareforbrug (% af omsætning)", a["vareforbrug_pct"] / 100),
            ("CAC – markedsføring pr. ny kunde", a["cac"]), ("Fast markedsføring pr. md", a["marketing_fast_md"]), ("Løn pr. md fra start", a["loen_md"]),
            ("Faste omkostninger pr. md", a["faste_md"]), ("Startinvestering", a["startinvestering"]), ("Egenkapital", a["egenkapital"]),
            ("Lån", a["laan"]), ("Rente (%)", a["rente_pct"] / 100), ("Selskabsskat", SKAT)]
    for i, (lab, v) in enumerate(rows, 3):
        ws.cell(i, 1, lab)
        c = ws.cell(i, 2, v)
        c.fill = inp
        if "%" in lab or lab == "Selskabsskat":
            c.number_format = "0.0%"
        elif v and v >= 1000:
            c.number_format = '#,##0'
    ws.column_dimensions["A"].width = 42
    ws.column_dimensions["B"].width = 16
    # nye stillinger
    ws.cell(22, 1, "Nye stillinger (fra måned → løn pr. md)").font = Font(bold=True)
    for i in range(6):
        x = a["loen_efter_md"][i] if i < len(a["loen_efter_md"]) else {"maaned": None, "beloeb": None}
        ws.cell(23 + i, 1, x["maaned"]).fill = inp
        ws.cell(23 + i, 2, x["beloeb"]).fill = inp
    A = lambda r: f"Antagelser!$B${r}"  # noqa: E731
    MOD, PRIS, START, NYE1, VAEKST, MAXN, CHURN, VARE, CAC, MKTF, LOEN, FASTE, INV, EK, LAAN, RENTE, SKATC = (A(r) for r in range(3, 20))
    m = wb.create_sheet("Måned")
    hdr = ["Måned", "Nye kunder", "Kunder", "Omsætning", "Vareforbrug", "Dækningsbidrag", "Marketing", "Løn", "Faste", "EBITDA",
           "Akk. EBITDA", "Skat", "Renter", "Afdrag", "Lånerest", "Likviditet"]
    for j, h in enumerate(hdr, 1):
        c = m.cell(1, j, h)
        c.font, c.fill = head, fill
    for i in range(MONTHS):
        r = i + 2
        p = r - 1
        m.cell(r, 1, i + 1)
        m.cell(r, 2, f"=MIN({NYE1}*(1+{VAEKST})^(A{r}-1),{MAXN})")
        prevk = START if i == 0 else f"C{p}"
        m.cell(r, 3, f"=IF({MOD}=1,{prevk}*(1-{CHURN})+B{r},B{r})")
        m.cell(r, 4, f"=C{r}*{PRIS}")
        m.cell(r, 5, f"=D{r}*{VARE}")
        m.cell(r, 6, f"=D{r}-E{r}")
        m.cell(r, 7, f"=B{r}*{CAC}+{MKTF}")
        m.cell(r, 8, f"={LOEN}+SUMIF(Antagelser!$A$23:$A$28,\"<=\"&A{r},Antagelser!$B$23:$B$28)")
        m.cell(r, 9, f"={FASTE}")
        m.cell(r, 10, f"=F{r}-G{r}-H{r}-I{r}")
        m.cell(r, 11, f"=J{r}" if i == 0 else f"=K{p}+J{r}")
        m.cell(r, 12, f"={SKATC}*MAX(0,MAX(0,K{r})-MAX(0,{0 if i == 0 else f'K{p}'}))")
        prevl = LAAN if i == 0 else f"O{p}"
        m.cell(r, 13, f"={prevl}*{RENTE}/12")
        m.cell(r, 14, f"=MIN({prevl},{LAAN}/60)")
        m.cell(r, 15, f"={prevl}-N{r}")
        prevkasse = f"({EK}+{LAAN}-{INV})" if i == 0 else f"P{p}"
        m.cell(r, 16, f"={prevkasse}+J{r}-L{r}-M{r}-N{r}")
        for j in range(4, 17):
            m.cell(r, j).number_format = '#,##0'
        m.cell(r, 2).number_format = m.cell(r, 3).number_format = '0'
    for j, w in enumerate([8, 11, 10] + [14] * 13, 1):
        m.column_dimensions[chr(64 + j)].width = w
    m.freeze_panes = "B2"
    ch = LineChart()
    ch.title, ch.height, ch.width = "Omsætning, EBITDA og likviditet", 9, 22
    for colno in (4, 10, 16):
        ch.add_data(Reference(m, min_col=colno, min_row=1, max_row=MONTHS + 1), titles_from_data=True)
    ch.set_categories(Reference(m, min_col=1, min_row=2, max_row=MONTHS + 1))
    m.add_chart(ch, "R2")
    s = wb.create_sheet("Resumé", 1)
    s["A1"], s["A1"].font = "Resumé (regnes af formlerne)", Font(bold=True, size=14, color=col)
    for j, h in enumerate(["År", "Omsætning", "Dækningsbidrag", "EBITDA", "Skat", "Resultat efter skat", "Kunder ultimo"], 1):
        c = s.cell(3, j, h)
        c.font, c.fill = head, fill
    for y in (1, 2, 3):
        r0, r1 = (y - 1) * 12 + 2, y * 12 + 1
        s.cell(3 + y, 1, y)
        s.cell(3 + y, 2, f"=SUM(Måned!D{r0}:D{r1})")
        s.cell(3 + y, 3, f"=SUM(Måned!F{r0}:F{r1})")
        s.cell(3 + y, 4, f"=SUM(Måned!J{r0}:J{r1})")
        s.cell(3 + y, 5, f"=SUM(Måned!L{r0}:L{r1})")
        s.cell(3 + y, 6, f"=D{3 + y}-E{3 + y}")
        s.cell(3 + y, 7, f"=ROUND(Måned!C{r1},0)")
        for j in range(2, 7):
            s.cell(3 + y, j).number_format = '#,##0'
    s["A9"], s["B9"] = "Laveste likviditet", f"=MIN(Måned!P2:P{MONTHS + 1})"
    s["A10"], s["B10"] = "Kapitalbehov", "=MAX(0,-B9)"
    s["A11"], s["B11"] = "Break-even måned (EBITDA > 0)", f'=IFERROR(MATCH(TRUE,INDEX(Måned!J2:J{MONTHS + 1}>0,0),0),"> 36")'
    s["A12"], s["B12"] = "LTV/CAC", f"=IF({MOD}=1,IF({CHURN}>0,{PRIS}*(1-{VARE})/{CHURN},0),{PRIS}*(1-{VARE}))/MAX(1,{CAC})"
    for c in ("B9", "B10"):
        s[c].number_format = '#,##0'
    s["B12"].number_format = "0.0"
    s.column_dimensions["A"].width = 34
    for c in "BCDEFG":
        s.column_dimensions[c].width = 16
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_pptx(plan: dict, fm: dict, score: dict, images: dict) -> bytes:
    from pptx import Presentation
    from pptx.chart.data import CategoryChartData
    from pptx.dml.color import RGBColor
    from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
    from pptx.util import Emu, Inches, Pt
    col = RGBColor(*hex_rgb(plan.get("farve")))
    dark = RGBColor(0x0A, 0x0A, 0x0A)
    prs = Presentation()
    prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)
    blank = prs.slide_layouts[6]

    def slide(title: str, bg_dark: bool = False):
        s = prs.slides.add_slide(blank)
        if bg_dark:
            s.background.fill.solid()
            s.background.fill.fore_color.rgb = dark
        tb = s.shapes.add_textbox(Inches(0.7), Inches(0.45), Inches(12), Inches(1))
        p = tb.text_frame.paragraphs[0]
        p.text = title
        p.font.size, p.font.bold = Pt(34), True
        p.font.color.rgb = col
        bar = s.shapes.add_shape(1, Inches(0.7), Inches(1.35), Inches(1.2), Emu(50000))
        bar.fill.solid()
        bar.fill.fore_color.rgb = col
        bar.line.fill.background()
        return s

    def bullets(s, items, top=1.7, size=20, color=None, left=0.7, width=12):
        tb = s.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(5.3))
        tf = tb.text_frame
        tf.word_wrap = True
        lines = [x for x in (items if isinstance(items, list) else _txt(items).split("\n")) if str(x).strip()][:8]
        for i, it in enumerate(lines):
            p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
            p.text = "•  " + (_txt(it) if not isinstance(it, str) else it).lstrip("• ")[:220]
            p.font.size = Pt(size)
            p.space_after = Pt(10)
            if color:
                p.font.color.rgb = color

    navn = plan.get("navn") or "Forretningsplan"
    s = slide(navn, bg_dark=True)
    tb = s.shapes.add_textbox(Inches(0.7), Inches(2.2), Inches(12), Inches(2))
    p = tb.text_frame.paragraphs[0]
    p.text = plan.get("slogan") or plan.get("idé", "")
    p.font.size, p.font.color.rgb = Pt(28), RGBColor(0xFF, 0xFF, 0xFF)
    pitch = plan.get("pitch") or {}
    for key, title in (("problem", "Problemet"), ("loesning", "Løsningen")):
        s = slide(title)
        bullets(s, pitch.get(key) or plan.get(key))
    s = slide("Markedet")
    mk = plan.get("marked") or {}
    bullets(s, [f"TAM: {kr(_num(mk.get('tam')))}/år", f"SAM: {kr(_num(mk.get('sam')))}/år", f"SOM: {kr(_num(mk.get('som')))}/år"] + ([_txt(mk.get("tekst"))[:200]] if mk.get("tekst") else []), width=6)
    if images.get("marked.png"):
        s.shapes.add_picture(io.BytesIO(images["marked.png"]), Inches(7), Inches(1.7), width=Inches(5.8))
    s = slide("Forretningsmodel")
    bullets(s, pitch.get("forretningsmodel") or plan.get("forretningsmodel"))
    s = slide("Konkurrence")
    kon = (plan.get("konkurrence") or {}) if isinstance(plan.get("konkurrence"), dict) else {}
    bullets(s, [f"{k.get('navn')}: {_txt(k.get('svagheder'))}" for k in (kon.get("konkurrenter") or [])[:5]] + ([f"Vores fordel: {_txt(kon.get('differentiering'))}"] if kon.get("differentiering") else []))
    s = slide("Go-to-market")
    bullets(s, pitch.get("go_to_market") or plan.get("go_to_market"))
    s = slide("Team og drift")
    bullets(s, [x for x in (_txt(plan.get("organisation")).split("\n") + _txt(plan.get("drift")).split("\n")) if x.strip()])
    s = slide("Økonomi – 36 måneder")
    cd = CategoryChartData()
    rows = fm["maaneder"]
    cd.categories = [f"M{r['maaned']}" for r in rows]
    cd.add_series("Omsætning", [r["omsaetning"] for r in rows])
    cd.add_series("EBITDA", [r["ebitda"] for r in rows])
    cd.add_series("Likviditet", [r["likviditet"] for r in rows])
    gf = s.shapes.add_chart(XL_CHART_TYPE.LINE, Inches(0.7), Inches(1.7), Inches(8), Inches(5.2), cd)
    gf.chart.has_legend = True
    gf.chart.legend.position = XL_LEGEND_POSITION.BOTTOM
    gf.chart.legend.include_in_layout = False
    for ser, c in zip(gf.chart.plots[0].series, (col, RGBColor(0x1A, 0x1A, 0x1A), RGBColor(0x2F, 0xB6, 0x7C))):
        ser.format.line.color.rgb = c
        ser.format.line.width = Pt(2.5)
        ser.smooth = True
    rs = fm["resume"]
    bullets(s, [f"År 3: {kr(rs['aar'][2]['omsaetning'])} i omsætning", f"Break-even: {'md. ' + str(rs['break_even_maaned']) if rs['break_even_maaned'] else '> 36 md.'}",
                f"Kapitalbehov: {kr(rs['kapitalbehov'])}", f"LTV/CAC: {rs['ltv_cac'] if rs['ltv_cac'] is not None else '–'}"], left=9, width=4, size=18)
    s = slide("Milepæle")
    bullets(s, plan.get("milepaele"))
    s = slide(f"Idétest: {score['total']}/100")
    bullets(s, [score["dom"]] + [f"Svagt punkt: {x}" for x in score["svageste"]])
    s = slide("Det vi beder om", bg_dark=True)
    bullets(s, pitch.get("ask") or [f"Kapital: {kr(rs['kapitalbehov'])}", "Første 10 betalende kunder", "Sparring på salg"], color=RGBColor(0xFF, 0xFF, 0xFF))
    buf = io.BytesIO()
    prs.save(buf)
    return buf.getvalue()


def to_markdown(plan: dict, fm: dict, score: dict) -> str:
    out = [f"# {plan.get('navn') or 'Forretningsplan'}", "", f"*{plan.get('slogan', '')}*", ""]
    for key, head in SECTIONS:
        out += [f"## {head}", "", _txt(plan.get(key)), ""]
    out += ["## Idétest", "", f"**{score['total']}/100 – {score['dom']}**", ""]
    out += [f"- {k['kriterium']}: {k['score']:g}/10 – {k['begrundelse']}" for k in score["kriterier"]]
    rs = fm["resume"]
    out += ["", "## Økonomi", "", "| År | Omsætning | EBITDA | Kunder |", "|---|---|---|---|"]
    out += [f"| {y['aar']} | {kr(y['omsaetning'])} | {kr(y['ebitda'])} | {y['kunder_ultimo']} |" for y in rs["aar"]]
    out += ["", f"Break-even: {rs['break_even_maaned'] or '> 36'} md. · kapitalbehov {kr(rs['kapitalbehov'])}", "", "## Kilder", ""]
    out += [f"{i}. [{s.get('title', '')}]({s.get('url', '')})" for i, s in enumerate(plan.get("_kilder") or [], 1)]
    return "\n".join(out)


def model_csv(fm: dict) -> str:
    keys = list(fm["maaneder"][0].keys())
    return "\n".join([";".join(keys)] + [";".join(str(r[k]).replace(".", ",") for k in keys) for r in fm["maaneder"]])


def safe_name(s: str) -> str:
    return re.sub(r"[^A-Za-z0-9æøåÆØÅ _-]", "", s or "Forretningsplan").strip()[:50] or "Forretningsplan"


def build_bundle(plan: dict, assumptions: dict | None = None) -> tuple[str, bytes]:
    """Hele mappen som ZIP: Word, Excel (formler), PowerPoint, billeder, markdown, CSV, kilder."""
    fm = financial_model(assumptions or plan.get("antagelser"))
    score = idea_score(plan.get("idetest"))
    plan = {**plan, "_scenarier": scenarios(fm["antagelser"])}
    col = "#" + "%02X%02X%02X" % hex_rgb(plan.get("farve"))
    rows = fm["maaneder"]
    labels = [f"M{r['maaned']}" for r in rows]
    mk = plan.get("marked") or {}
    images = {
        "omsaetning.png": chart_png("Omsætning og EBITDA pr. måned", labels, [("Omsætning", [r["omsaetning"] for r in rows], col), ("EBITDA", [r["ebitda"] for r in rows], "#1A1A1A")]),
        "likviditet.png": chart_png("Likviditet (kassebeholdning)", labels, [("Likviditet", [r["likviditet"] for r in rows], col)]),
        "aar.png": chart_png("Omsætning og resultat pr. år", ["År 1", "År 2", "År 3"],
                             [("Omsætning", [y["omsaetning"] for y in fm["resume"]["aar"]], col), ("EBITDA", [y["ebitda"] for y in fm["resume"]["aar"]], "#1A1A1A")], kind="bar"),
    }
    if mk.get("tam"):
        images["marked.png"] = market_png(_num(mk.get("tam")), _num(mk.get("sam")), _num(mk.get("som")), col)
    name = safe_name(plan.get("navn"))
    files = {
        f"{name}/01 Forretningsplan.docx": build_docx(plan, fm, score, images),
        f"{name}/02 Finansiel model.xlsx": build_xlsx(plan, fm),
        f"{name}/03 Pitch deck.pptx": build_pptx(plan, fm, score, images),
        f"{name}/04 Forretningsplan.md": to_markdown(plan, fm, score).encode(),
        f"{name}/05 Idetest og valideringsplan.md": idea_md(plan, score).encode(),
        f"{name}/data/model pr maaned.csv": model_csv(fm).encode("utf-8-sig"),
        f"{name}/data/plan.json": json.dumps({k: v for k, v in plan.items() if not k.startswith("_")}, ensure_ascii=False, indent=2).encode(),
        f"{name}/billeder/logo-koncept.svg": logo_svg(plan.get("navn") or name, col).encode(),
        f"{name}/LÆS MIG.md": readme(plan, fm, score).encode(),
    }
    for k, v in images.items():
        files[f"{name}/billeder/{k}"] = v
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for path, data in files.items():
            z.writestr(path, data)
    return f"{name}.zip", buf.getvalue()


def idea_md(plan: dict, score: dict) -> str:
    out = [f"# Idétest – {plan.get('navn', '')}", "", f"**{score['total']}/100 – {score['dom']}**", "", "| Kriterium | Vægt | Score | Begrundelse |", "|---|---|---|---|"]
    out += [f"| {k['kriterium']} | {k['vaegt']} % | {k['score']:g}/10 | {k['begrundelse']} |" for k in score["kriterier"]]
    out += ["", "## Ærlig feedback", "", _txt(plan.get("feedback")), "", "## Valideringsplan – test før du investerer", ""]
    for i, e in enumerate(plan.get("eksperimenter") or [], 1):
        out.append(f"{i}. **{_txt(e.get('test'))}** – succes hvis {_txt(e.get('succeskriterie'))} · {_txt(e.get('pris'))} · {_txt(e.get('tid'))}" if isinstance(e, dict) else f"{i}. {_txt(e)}")
    return "\n".join(out)


def readme(plan: dict, fm: dict, score: dict) -> str:
    rs = fm["resume"]
    return "\n".join([
        f"# {plan.get('navn', 'Forretningsplan')}", "", "Mappen indeholder:", "",
        "- **01 Forretningsplan.docx** – hele planen (Word), klar til bank, investor eller partner",
        "- **02 Finansiel model.xlsx** – 36 måneders model med formler; ret de gule felter i arket Antagelser",
        "- **03 Pitch deck.pptx** – 12 slides til præsentation",
        "- **04 Forretningsplan.md** – samme plan som ren tekst",
        "- **05 Idetest og valideringsplan.md** – score, ærlig feedback og tests du kan køre de næste 30 dage",
        "- **billeder/** – grafer (PNG) og et logo-koncept (SVG)", "- **data/** – modellen som CSV og planen som JSON", "",
        f"Idé-score: {score['total']}/100 · Omsætning år 3: {kr(rs['aar'][2]['omsaetning'])} · Break-even: {rs['break_even_maaned'] or '> 36'} md. · Kapitalbehov: {kr(rs['kapitalbehov'])}",
        "", "Tallene er overslag. Logo-konceptet er en skitse – få det tegnet færdigt, før det bruges.",
    ])


# ---------------- AI og research ----------------
PLAN_PROMPT = """Du er en erfaren dansk forretningsrådgiver og investor. Lav en komplet, professionel forretningsplan på dansk ud fra idéen og kilderne.
Vær ærlig og konkret: brug kilderne (henvis med [n]), skriv tal med enheder, og sig tydeligt hvis noget er et skøn. Ros ikke idéen, hvis den er svag.
Svar KUN med JSON i præcis denne form:
{"navn":"kort firmanavn","slogan":"én linje","farve":"#RRGGBB (brandfarve)",
"resume":"5-8 linjer","problem":"…","loesning":"…",
"marked":{"tekst":"marked, trends og tal med [n]","tam":0,"tam_forklaring":"hvordan","sam":0,"sam_forklaring":"…","som":0,"som_forklaring":"…"},
"kunder":["persona 1: …","persona 2: …"],
"konkurrence":{"tekst":"…","konkurrenter":[{"navn":"…","pris":"…","styrker":"…","svagheder":"…"}],"differentiering":"…"},
"forretningsmodel":"priser, pakker, indtægtskilder","go_to_market":["kanal: plan og forventet CAC"],"drift":"…","organisation":"…",
"jura":"selskabsform, moms, tilladelser, GDPR, forsikring (danske regler)","risici":["risiko → modtræk"],
"swot":{"styrker":["…"],"svagheder":["…"],"muligheder":["…"],"trusler":["…"]},
"milepaele":["Måned 1: …","Måned 3: …","Måned 6: …","Måned 12: …"],
"antagelser":{"model":"abonnement|engangs","pris":0,"start_kunder":0,"nye_kunder_md":0,"vaekst_pct_md":0,"max_nye_kunder_md":0,"churn_pct_md":0,"vareforbrug_pct":0,"cac":0,"marketing_fast_md":0,"loen_md":0,"loen_efter_md":[{"maaned":0,"beloeb":0}],"faste_md":0,"startinvestering":0,"egenkapital":0,"laan":0,"rente_pct":0},
"idetest":{"problem":{"score":1-10,"begrundelse":"…"},"marked":{…},"betalingsvilje":{…},"konkurrence":{…},"oekonomi":{…},"skalerbarhed":{…},"eksekvering":{…},"risiko":{…}},
"feedback":"ærlig vurdering: største svaghed, hvad der skal være sandt for at det virker, og hvad du ville ændre",
"eksperimenter":[{"test":"konkret test","succeskriterie":"målbart","pris":"kr","tid":"dage"}],
"pitch":{"problem":["…"],"loesning":["…"],"forretningsmodel":["…"],"go_to_market":["…"],"ask":["…"]}}
Antagelser: realistiske danske tal ekskl. moms (kr). Brug brugerens egne tal, hvis de er givet."""


def research_queries(idea: str, land: str = "Danmark") -> list[str]:
    i = re.sub(r"\s+", " ", idea).strip()[:120]
    return [f"{i} marked størrelse {land}", f"{i} konkurrenter priser", f"{i} kunder behov undersøgelse", f"{i} branche trends 2026"]


def parse_json(text: str) -> dict:
    t = (text or "").strip()
    t = re.sub(r"^```(?:json)?|```$", "", t, flags=re.M).strip()
    m = re.search(r"\{[\s\S]*\}", t)
    if not m:
        raise ValueError("AI'en svarede ikke med JSON")
    return json.loads(m.group(0))


async def _best_model(db):
    from app.llm.registry import registry
    specs = await registry.specs(db)
    avail = await registry.available(specs)
    ready = [s for s in specs if f"{s.provider}:{s.model}" in avail]
    if not ready:
        raise RuntimeError("Ingen AI-model er klar på serveren. Indsæt en Groq- eller Claude-nøgle under Konto → Nøgler.")
    return max(ready, key=lambda s: (s.cost_out, s.context_window))


async def ask_json(db, system: str, user: str, max_tokens: int = 8000) -> dict:
    from app.llm.registry import registry
    spec = await _best_model(db)
    msgs = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    res = await registry.chat(db, spec, msgs, agent="forretningsplan", temperature=0.3, max_tokens=max_tokens, json_mode=True)
    try:
        return parse_json(res.text)
    except (ValueError, json.JSONDecodeError):
        msgs += [{"role": "assistant", "content": res.text[:3000]}, {"role": "user", "content": "Svaret var ikke gyldig JSON. Send hele svaret igen som gyldig JSON."}]
        res = await registry.chat(db, spec, msgs, agent="forretningsplan", temperature=0.1, max_tokens=max_tokens, json_mode=True)
        return parse_json(res.text)


async def gather_sources(idea: str, land: str = "Danmark", per: int = 4) -> list[dict]:
    import asyncio
    from app.tools import web

    async def one(q):
        try:
            return await web.search(q, limit=per)
        except Exception:  # noqa: BLE001
            return []
    seen, out = set(), []
    for res in await asyncio.gather(*(one(q) for q in research_queries(idea, land))):
        for x in res:
            if x.get("url") and x["url"] not in seen:
                seen.add(x["url"])
                out.append({"title": x.get("title", "")[:160], "url": x["url"], "snippet": (x.get("snippet") or "")[:400]})
    return out[:14]


async def make_plan(db, idea: str, *, land: str = "Danmark", budget: str = "", maalgruppe: str = "", egne_tal: dict | None = None) -> dict:
    srcs = await gather_sources(idea, land)
    ctx = "\n".join(f"[{i}] {s['title']} – {s['url']}\n{s['snippet']}" for i, s in enumerate(srcs, 1)) or "(ingen kilder fundet – sig det tydeligt og marker tal som skøn)"
    user = f"Idé: {idea}\nLand: {land}\nBudget/kapital: {budget or 'ukendt'}\nMålgruppe: {maalgruppe or 'ukendt'}\nEgne tal: {json.dumps(egne_tal or {}, ensure_ascii=False)}\n\nKilder:\n{ctx}"
    plan = await ask_json(db, PLAN_PROMPT, user, max_tokens=9000)
    plan["idé"] = idea
    plan["_kilder"] = srcs
    if egne_tal:
        plan["antagelser"] = {**(plan.get("antagelser") or {}), **egne_tal}
    fm = financial_model(plan.get("antagelser"))
    plan["antagelser"] = fm["antagelser"]
    return {"plan": plan, "model": {"resume": fm["resume"], "antagelser": fm["antagelser"]}, "scenarier": scenarios(fm["antagelser"]),
            "idetest": idea_score(plan.get("idetest")), "kilder": srcs}


IDEA_PROMPT = """Du er en kritisk investor. Test idéen ærligt ud fra kilderne (henvis [n]). Svar KUN med JSON:
{"idetest":{"problem":{"score":1-10,"begrundelse":"…"},"marked":{…},"betalingsvilje":{…},"konkurrence":{…},"oekonomi":{…},"skalerbarhed":{…},"eksekvering":{…},"risiko":{…}},
"feedback":"største svaghed, hvad der skal være sandt, hvad du ville ændre","forbedret_ide":"en skarpere version af idéen",
"eksperimenter":[{"test":"…","succeskriterie":"…","pris":"…","tid":"…"}]}"""


async def test_idea(db, idea: str, land: str = "Danmark") -> dict:
    srcs = await gather_sources(idea, land, per=3)
    ctx = "\n".join(f"[{i}] {s['title']} – {s['url']}\n{s['snippet']}" for i, s in enumerate(srcs, 1)) or "(ingen kilder)"
    j = await ask_json(db, IDEA_PROMPT, f"Idé: {idea}\nLand: {land}\n\nKilder:\n{ctx}", max_tokens=3000)
    return {"idetest": idea_score(j.get("idetest")), "feedback": j.get("feedback", ""), "forbedret_ide": j.get("forbedret_ide", ""),
            "eksperimenter": j.get("eksperimenter") or [], "kilder": srcs}
