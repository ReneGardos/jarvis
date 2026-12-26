"""Måler, hvor godt den rigtige AI læser typeskilte. Skiltene er opdigtede og tegnes her, så facit er kendt; billederne gøres dårlige på samme måde som et mobilfoto
(lille i billedet, skævt, uskarpt, støj, genskin, mørkt). Det er en prøve på aflæsning, ikke på rigtige ting. Intet gemmes. Kaldes kun af /api/cron/selftest-teknik."""
from __future__ import annotations

import io
import random
import time

from app.engineering import identify, media, plate

CASES = [  # mærke, ting, model, serienummer, skiltets andel af bredden, drejning, sløring, støj, genskin, lys
    ("NORDVASK", "Vaskemaskine", "WM8B0S-52Z1", "FD 9708 00251", .50, 4, 0.6, 8, 0, 1.0),
    ("Kelmer", "Cirkulationspumpe", "UPX3 25-60 180", "P1 2241 0087", .26, -11, 0.8, 10, 0, .8),
    ("FROSTA", "Fryser", "KFN39V50/01", "8800 551 203", .20, 7, 0.9, 12, 1, .9),
    ("Bremmer", "Boremaskine", "GSR 18V-60 C", "3 601 JG1 108", .16, 0, 0.8, 12, 0, .7),
    ("Aquaterm", "Varmepumpe", "AWHP-S11ZB8", "AT-20-778120", .14, 178, 0.7, 10, 0, 1.0),
    ("ELVAR", "Opvaskemaskine", "SMV4B8X31E", "0211 300 415", .11, 90, 0.7, 10, 1, .9),
]


def picture(i: int, side: int = 2400) -> bytes:
    """Foto nr. i som JPEG. Samme nummer giver altid samme motiv (kun kornet er tilfældigt)."""
    from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont
    maker, kind, model, serial, share, turn, blur, noise, glare, light = CASES[i % len(CASES)]
    rnd = random.Random(i)
    f = lambda n: ImageFont.load_default(n)  # noqa: E731
    p = Image.new("RGB", (900, 520), (206, 208, 206))
    d = ImageDraw.Draw(p)
    d.rounded_rectangle((8, 8, 891, 511), 22, outline=(60, 60, 60), width=4)
    d.text((36, 26), maker, font=f(68), fill=(25, 25, 28))
    for k, (a, b) in enumerate([("Type", kind), ("Mod.", model), ("S/N", serial), ("", "220-240 V ~ 50 Hz   2050 W"), ("", "IPX4    CE    Made in EU")]):
        d.text((36, 128 + k * 74), a, font=f(34), fill=(50, 50, 50))
        d.text((150 if a else 36, 122 + k * 74), b, font=f(44), fill=(20, 20, 22))
    w = int(side * share)
    p = p.resize((w, int(w * 520 / 900)), Image.LANCZOS).convert("RGBA").rotate(turn, expand=True, resample=Image.BICUBIC)
    small = Image.new("RGB", (24, 18))
    small.putdata([tuple(max(0, min(255, c + rnd.randint(-14, 14))) for c in (150, 152, 156)) for _ in range(24 * 18)])
    bg = small.resize((side, side * 3 // 4), Image.BICUBIC)
    g = ImageDraw.Draw(bg)
    for _ in range(7):
        x, y = rnd.randrange(side), rnd.randrange(side * 3 // 4)
        g.rectangle((x, y, x + rnd.randrange(80, 700), y + rnd.randrange(8, 60)), fill=(rnd.randrange(60, 130),) * 3)
    at = (rnd.randint(60, max(61, bg.width - p.width - 60)), rnd.randint(60, max(61, bg.height - p.height - 60)))
    bg.paste(p, at, p)
    if glare:
        m = Image.new("L", bg.size, 0)
        ImageDraw.Draw(m).ellipse((at[0], at[1] - p.height // 3, at[0] + p.width // 2, at[1] + p.height // 3), fill=110)
        bg.paste(Image.new("RGB", bg.size, "white"), (0, 0), m.filter(ImageFilter.GaussianBlur(side // 60)))
    bg = ImageEnhance.Brightness(bg.filter(ImageFilter.GaussianBlur(blur * side / 1600))).enhance(light)
    grain = Image.effect_noise(bg.size, noise * 2).convert("RGB")
    out = io.BytesIO()
    Image.blend(bg, grain, 0.06).save(out, "JPEG", quality=82)
    return out.getvalue()


async def run(db, first: int = 0, n: int = 3) -> dict:
    from app.engineering import service
    rows, t0 = [], time.monotonic()
    for i in range(first, min(len(CASES), first + n)):
        want, t = CASES[i][2], time.monotonic()
        r = {"nr": i, "facit": want, "maerke": CASES[i][0], "andel": CASES[i][4]}
        try:
            raw = media.clean_image(picture(i))
            obs = [o for o in map(identify.parse_observation, await service.look(db, [raw], "Hvad er det?")) if o]
            r["s_foerste"] = round(time.monotonic() - t, 1)
            once = identify.combine(obs)
            r["foer"], r["kort"] = once["model"] or f"({once['guessed_model']})", next((o["short"] for o in obs), "")
            found = plate.boxes(obs, [1])
            r["skilt_fundet"] = bool(found)
            if found:
                got = [p for p in map(plate.parse, await service.read_plates(db, [plate.crop(raw, b["box"]) for b in found])) if p]
                o2, note = plate.merge(obs, got)
                ident = identify.combine(o2, plate=note)
            else:
                ident = once
            r.update(efter=ident["model"], status=ident["status"], sikkerhed=ident["confidence"], uenig=ident["conflicts"], maerke_ok=identify.code(ident["manufacturer"]) == identify.code(CASES[i][0]),
                     rigtig_foer=identify.code(once["model"]) == identify.code(want), rigtig_efter=identify.code(ident["model"]) == identify.code(want))
        except Exception as e:  # noqa: BLE001 – en fejl er også et resultat
            r["fejl"] = f"{type(e).__name__}: {e}"[:200]
        r["s"] = round(time.monotonic() - t, 1)
        rows.append(r)
    return {"ok": all("fejl" not in r for r in rows), "rigtige_foer": sum(bool(r.get("rigtig_foer")) for r in rows), "rigtige_efter": sum(bool(r.get("rigtig_efter")) for r in rows),
            "antal": len(rows), "s": round(time.monotonic() - t0, 1), "resultater": rows}
