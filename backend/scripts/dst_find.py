"""Midlertidig: hvilke tabeller hos Danmarks Statistik viser brancher i vækst?"""
import json, urllib.request
B = "https://api.statbank.dk/v1/"
def g(u):
    try: return json.loads(urllib.request.urlopen(urllib.request.Request(B + u, headers={"User-Agent": "Jarvis"}), timeout=60).read())
    except Exception as e: print("FEJL", u, repr(e)[:200]); return None
t = g("tables?format=JSON&lang=da") or []
print("TABELLER", len(t))
import re
for x in t:
    if re.search(r"køb og salg|erhvervsdemografi|nye firmaer|nye virksomheder|detailoms|e-handel|konkurs", x["text"], re.I): print("T|", x["id"], "|", x["text"], "|", x["updated"][:10], "|", x["latestPeriod"], "|", x["variables"])
for i in ("FIKS33", "FIKS44", "FDEMO40"):
    d = g(f"tableinfo/{i}?format=JSON&lang=da")
    if d:
        for v in d["variables"]: print("V|", i, v["id"], v["text"], len(v["values"]), [(a["id"], a["text"]) for a in (v["values"][:4] + v["values"][-3:])])
r = urllib.request.Request(B + "tables?format=JSON&lang=da&subjects=2", headers={"Origin": "https://renegardos.github.io"})
try: h = urllib.request.urlopen(r, timeout=30).headers; print("CORS|", h.get("Access-Control-Allow-Origin"))
except Exception as e: print("CORS FEJL", e)
