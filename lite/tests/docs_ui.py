"""Browsertest: Jarvis læser og analyserer dokumenter i chatten (Playwright, ingen netværk, falsk AI-server).

Kør:  python lite/tests/docs_ui.py [mappe-til-skærmbilleder]   (PDF: JARVIS_PDF_CDN=1 JARVIS_PDF=sti.pdf [JARVIS_PDFJS_DIR=lokal pdfjs-dist/build])
Tjekker: Word og Excel kan vedhæftes og Word-filen kan redigeres (ny .docx til download), vises som kort med størrelse og overlever at chatten tegnes om, teksten (og præcise nøgletal) sendes til AI'en
sammen med analyse-instruksen; et opfølgende spørgsmål sender de relevante dele igen uden ny vedhæftning;
gamle .doc-filer giver en forståelig besked; video bliver til et kontaktark + lydudskrift; ingen JavaScript-fejl.
"""
import asyncio, io, json, mimetypes, os, pathlib, shutil, subprocess, sys, tempfile, zipfile
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
BASE = "http://jarvis.test/"


def sse(events):
    return "".join("data: " + json.dumps(e) + "\n\n" for e in events) + "data: [DONE]\n\n"


async def serve(route):
    path = route.request.url[len(BASE):].split("?")[0] or "index.html"
    f = ROOT / path
    if not f.is_file():
        return await route.fulfill(status=404, body="")
    ctype = "text/javascript" if f.suffix in (".js", ".mjs") else mimetypes.guess_type(str(f))[0] or "application/octet-stream"
    await route.fulfill(status=200, body=f.read_bytes(), headers={"content-type": ctype})

SHOTS = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
PDF_CDN = os.environ.get("JARVIS_PDF_CDN") == "1"


def office(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for name, text in files.items():
            z.writestr(name, text)
    return buf.getvalue()


def para(text, style=None):
    ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
    return f"<w:p>{ppr}<w:r><w:t xml:space=\"preserve\">{text}</w:t></w:r></w:p>"


FILLER = "Entreprenøren udfører arbejdet fagligt korrekt og efter gældende regler. " * 25
DOCX = office({"word/document.xml": '<w:document xmlns:w="x"><w:body>'
               + para("Entreprisekontrakt – tilbygning", "Title")
               + para("Bygherre: René Gardos. Entreprenør: Byg &amp; Co ApS. Entreprisesum 485.000 kr. inkl. moms.")
               + "".join(para(f"§ {i}. Almindelige bestemmelser", "Heading1") + para(FILLER) for i in range(1, 30))
               + para("§ 30. Dagbod", "Heading1") + para("Ved forsinkelse betaler entreprenøren en dagbod på 0,5 promille af entreprisesummen pr. arbejdsdag.")
               + "</w:body></w:document>"})
XLSX = office({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml": "<sst><si><t>Post</t></si><si><t>Beløb</t></si><si><t>Tømrer</t></si><si><t>Murer</t></si></sst>",
    "xl/worksheets/sheet1.xml": '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>'
                                '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>1500.5</v></c></row>'
                                '<row r="3"><c r="A3" t="s"><v>3</v></c><c r="B3"><v>2499.5</v></c></row></sheetData></worksheet>'})
DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


async def run(browser, name, viewport, mobile):
    ctx = await browser.new_context(viewport=viewport, device_scale_factor=2, service_workers="block",
                                    user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile" if mobile else None)
    await ctx.add_init_script("localStorage.setItem('jarvis_backend_token','t');localStorage.setItem('jarvis_backend_user',JSON.stringify({id:1,role:'super_admin',email:'r@x'}));localStorage.setItem('jarvis_device_account','1');")
    page = await ctx.new_page()
    errors, sent = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    async def chat(route):
        body = json.loads(route.request.post_data or "{}")
        h = {"content-type": "text/event-stream", "access-control-allow-origin": "*"}
        if body.get("json"):
            return await route.fulfill(status=200, headers=h, body=sse([{"text": '{"memories":[]}'}]))
        if "Giv samtalen en kort dansk titel" not in str(body["messages"][0].get("content", "")):   # titlen på samtalen (main) tæller ikke
            sent.append(body)
        if "Du redigerer et dokument" in str(body["messages"][0]["content"]):     # redigering: send delen tilbage med en rettelse
            part = body["messages"][-1]["content"].split("<<<DEL\n", 1)[1].rsplit("\nDEL>>>", 1)[0]
            return await route.fulfill(status=200, headers=h, body=sse([{"text": part.replace("René Gardos", "René Gardos (bygherre)").replace("fagligt korrekt", "fagligt forsvarligt")},
                                                                         {"done": {"finish": "stop", "model": "openai/gpt-oss-120b"}}]))
        await route.fulfill(status=200, headers=h, body=sse([{"text": "**Hvad det er:** En entreprisekontrakt (s. 1).\n\nForslag: Hvad er dagboden? | Opsummer risici | Lav en tjekliste"},
                                                             {"done": {"finish": "stop", "model": "openai/gpt-oss-120b"}}]))

    stt = []

    async def stt_route(route):
        stt.append(route.request.headers.get("content-type"))
        await route.fulfill(status=200, headers={"content-type": "application/json", "access-control-allow-origin": "*"}, body=json.dumps({"text": "Hej, er der nogen hjemme?"}))

    allow = lambda u: u.startswith(BASE) or "/api/chat" in u or "/api/stt" in u or (PDF_CDN and "cdn.jsdelivr.net/npm/pdfjs-dist" in u)
    await page.route("**/*", lambda r: r.fallback() if allow(r.request.url) else r.abort())
    await page.route(BASE + "**", serve)
    await page.route("**/api/chat", chat)
    await page.route("**/api/stt**", stt_route)
    if PDF_CDN and os.environ.get("JARVIS_PDFJS_DIR"):          # lokal kopi af pdf.js i stedet for CDN'en
        local = pathlib.Path(os.environ["JARVIS_PDFJS_DIR"])
        await page.route("https://cdn.jsdelivr.net/npm/pdfjs-dist@*/build/*", lambda r: r.fulfill(
            status=200, body=(local / r.request.url.rsplit("/", 1)[1]).read_bytes(), headers={"content-type": "text/javascript", "access-control-allow-origin": "*"}))
    await page.goto(BASE + "index.html")
    await page.wait_for_selector("[data-tab=chat]")
    await page.wait_for_selector("#view > *")          # opstarten er færdig og har vist forsiden
    await page.wait_for_timeout(800)
    for attempt in range(6):                            # opstarten kan tegne forsiden om – vent til chatten står der
        await page.evaluate("document.querySelector('.sheet-wrap:not(.hidden) [data-close], #sheetClose')?.click(); document.querySelector('[data-tab=chat]').click()")
        try:
            await page.wait_for_selector("#composer #imgIn", state="attached", timeout=5000)
            break
        except Exception:
            if attempt == 5: raise
    assert ".docx" in await page.get_attribute("#imgIn", "accept")

    # 1) Word + Excel vedhæftes og vises som kort med størrelse
    await page.set_input_files("#imgIn", [{"name": "kontrakt.docx", "mimeType": DOCX_MIME, "buffer": DOCX},
                                          {"name": "budget.xlsx", "mimeType": XLSX_MIME, "buffer": XLSX}])
    await page.wait_for_function("document.querySelectorAll('#attach .att.file:not(.loading)').length === 2")
    chips = await page.inner_text("#attach")
    assert "kontrakt.docx" in chips and "budget.xlsx" in chips and "k tegn" in chips, chips
    if SHOTS: await page.screenshot(path=str(SHOTS / f"docs-{name}-1-vedhaeftet.png"))
    # 1b) Vedhæftninger og halvskrevet tekst overlever, at chatten tegnes om (fx fanebyte)
    await page.fill("#input", "kladde")
    await page.evaluate("document.querySelector('[data-tab=home]').click()")
    await page.wait_for_timeout(300)
    await page.evaluate("document.querySelector('[data-tab=chat]').click()")
    await page.wait_for_function("document.querySelectorAll('#attach .att.file').length === 2")
    assert await page.input_value("#input") == "kladde"
    await page.fill("#input", "")

    # 2) Send uden tekst → analyse af dokumenterne
    await page.evaluate("document.querySelector('#composer').requestSubmit()")
    await page.wait_for_selector("#chat .followups .starter")
    body = sent[-1]
    system, user = body["messages"][0]["content"], body["messages"][-1]["content"]
    assert "Hovedpunkter" in system, "analyse-instruksen mangler"
    assert user.startswith("Analysér dokumentet."), user[:80]
    assert "=== Dokument: kontrakt.docx" in user and "=== Dokument: budget.xlsx" in user
    assert "Entreprisekontrakt – tilbygning" in user and "Byg & Co ApS" in user
    assert '"Beløb": 2 tal · sum 4.000' in user, "nøgletal fra Excel mangler"
    assert body["max_tokens"] <= 2400, body["max_tokens"]
    assert sum(len(m["content"]) for m in body["messages"] if isinstance(m["content"], str)) < 3 * 7600, "beskeden er over minut-loftet"
    bubble = await page.inner_text("#chat .msg.user")
    assert "kontrakt.docx" in bubble and "budget.xlsx" in bubble
    if SHOTS: await page.screenshot(path=str(SHOTS / f"docs-{name}-2-analyse.png"))

    # 3) Opfølgning uden ny fil: det relevante afsnit (langt inde i dokumentet) sendes med
    await page.fill("#input", "Hvor stor er dagboden ved forsinkelse?")
    await page.evaluate("document.querySelector('#composer').requestSubmit()")
    await page.wait_for_function(f"document.querySelectorAll('#chat .msg.bot').length === 2 && document.querySelectorAll('#chat .followups').length === 1")
    user2 = sent[-1]["messages"][-1]["content"]
    assert user2.startswith("Hvor stor er dagboden"), user2[:60]
    assert "0,5 promille" in user2, "det relevante afsnit kom ikke med i opfølgningen"
    hist = json.dumps(sent[-1]["messages"][1:-1], ensure_ascii=False)
    assert "(Vedhæftet: kontrakt.docx" in hist and FILLER[:60] not in hist, "historikken gentager hele dokumentet"

    # 3b) Redigering: Jarvis ændrer hele kontrakten (i flere dele) og giver en Word-fil
    n = len(sent)
    await page.fill("#input", "Ret sproget i kontrakten, så det er mere formelt")
    await page.evaluate("document.querySelector('#composer').requestSubmit()")
    await page.wait_for_selector("#chat .made-file [data-dlfile]", timeout=30000)
    edits = [b for b in sent[n:] if "Du redigerer et dokument" in str(b["messages"][0]["content"])]
    assert len(edits) >= 2, f"kontrakten burde redigeres i flere dele, fik {len(edits)}"
    assert all(len(b["messages"][-1]["content"]) < 6500 for b in edits), "en del er for stor til minut-loftet"
    card = await page.inner_text("#chat .made-file")
    assert "kontrakt (redigeret).docx" in card, card
    reply = await page.inner_text("#chat .msg.bot:last-of-type .content")
    assert "afsnit ændret" in reply and "Word-fil" in reply, reply[:300]
    async with page.expect_download() as dl:
        await page.click("#chat .made-file [data-dlfile]")
    path = await (await dl.value).path()
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml").decode()
    assert "René Gardos (bygherre)" in xml and "fagligt forsvarligt" in xml and "§ 30. Dagbod" in xml, "den downloadede Word-fil mangler rettelserne"
    if SHOTS: await page.screenshot(path=str(SHOTS / f"docs-{name}-3b-redigeret.png"))
    # næste spørgsmål bruger den nye version
    await page.fill("#input", "Hvem er bygherre?")
    await page.evaluate("document.querySelector('#composer').requestSubmit()")
    await page.wait_for_function(f"document.querySelectorAll('#chat .msg.bot').length === 4 && document.querySelectorAll('#chat .followups').length === 1")
    assert "René Gardos (bygherre)" in sent[-1]["messages"][-1]["content"], "opfølgning brugte ikke den redigerede version"

    # 4) Gammelt Word-format → forståelig besked, intet vedhæftes
    await page.set_input_files("#imgIn", [{"name": "gammel.doc", "mimeType": "application/msword", "buffer": b"\xd0\xcf\x11\xe0xxxx"}])
    await page.wait_for_selector(".toast, #toast", timeout=3000)
    assert await page.eval_on_selector_all("#attach .att.file", "els => els.length") == 0

    # 5) PDF (kun med net – pdf.js hentes fra CDN)
    if PDF_CDN:
        data = pathlib.Path(os.environ["JARVIS_PDF"]).read_bytes()          # en PDF med "Konklusion" på side 2
        await page.set_input_files("#imgIn", [{"name": "rapport.pdf", "mimeType": "application/pdf", "buffer": data}])
        await page.wait_for_function("document.querySelectorAll('#attach .att.file:not(.loading)').length === 1", timeout=30000)
        assert "2 sider" in await page.inner_text("#attach")
        await page.fill("#input", "Hvad står der på side to?")
        await page.evaluate("document.querySelector('#composer').requestSubmit()")
        await page.wait_for_function("document.querySelectorAll('#chat .msg.bot').length === 5")
        u3 = sent[-1]["messages"][-1]["content"]
        assert u3.index("Dokument: rapport.pdf") < u3.index("Dokument: kontrakt (redigeret).docx") and "Side to: Konklusion" in u3, json.dumps([(m["role"], str(m["content"])[:300]) for m in sent[-1]["messages"]], ensure_ascii=False)
        if SHOTS: await page.screenshot(path=str(SHOTS / f"docs-{name}-3-pdf.png"))

    # 6) Scannet PDF (kun lokalt): siden sendes som billede til billed-AI'en, og svaret bliver dokumentets tekst
    if PDF_CDN and os.environ.get("JARVIS_SCAN_PDF"):
        n = len(sent)
        await page.set_input_files("#imgIn", [{"name": "scan.pdf", "mimeType": "application/pdf", "buffer": pathlib.Path(os.environ["JARVIS_SCAN_PDF"]).read_bytes()}])
        await page.wait_for_function("document.querySelectorAll('#attach .att.file:not(.loading)').length === 1", timeout=30000)
        ocr = sent[n]["messages"][-1]["content"]
        assert isinstance(ocr, list) and ocr[1]["type"] == "image_url" and ocr[1]["image_url"]["url"].startswith("data:image/jpeg"), str(ocr)[:200]
        if SHOTS: await page.screenshot(path=str(SHOTS / f"docs-{name}-4-scannet.png"))
        await page.click("#attach [data-rm='0']")                    # fjern den igen (kladden følger ellers med til næste samtale)

    # 7) Video: kontaktark med stillbilleder + lydudskrift sendes til billed-AI'en (kræver ffmpeg til at lave testvideoen)
    if VIDEO:
        await page.evaluate("document.querySelector('#histBtn').click()")   # topbjælken er væk – ny samtale ligger i samtalelisten
        await page.wait_for_selector("#dwNew")
        await page.evaluate("document.querySelector('#dwNew').click()")
        await page.wait_for_selector("#composer")
        await page.set_input_files("#imgIn", [{"name": "klip.webm", "mimeType": "video/webm", "buffer": VIDEO["klip"]}])
        await page.wait_for_function("document.querySelectorAll('#attach .att.file:not(.loading)').length === 1 && document.querySelector('#attach img')", timeout=30000)
        assert "video" in await page.inner_text("#attach")
        assert stt == ["audio/wav"], stt
        if SHOTS: await page.screenshot(path=str(SHOTS / f"docs-{name}-5-video.png"))
        n = len(sent)
        await page.evaluate("document.querySelector('#composer').requestSubmit()")
        await page.wait_for_function("document.querySelectorAll('#chat .followups').length === 1")
        last = sent[n]["messages"][-1]["content"]
        assert isinstance(last, list) and last[1]["image_url"]["url"].startswith("data:image/jpeg"), str(last)[:200]
        txt = last[0]["text"]
        assert txt.startswith("Analysér videoen") and "kontaktark med 9 stillbilleder" in txt and "Hej, er der nogen hjemme?" in txt and "0:06 lang" in txt, txt[:600]
        await page.set_input_files("#imgIn", [{"name": "stum.webm", "mimeType": "video/webm", "buffer": VIDEO["stum"]}])
        await page.wait_for_function("document.querySelectorAll('#attach .att.file:not(.loading)').length === 1", timeout=30000)
        await page.fill("#input", "Hvad sker der?")
        await page.evaluate("document.querySelector('#composer').requestSubmit()")
        await page.wait_for_function("document.querySelectorAll('#chat .msg.bot').length === 2 && document.querySelectorAll('#chat .followups').length === 1")
        assert "Lyd: ingen lyd i videoen" in sent[-1]["messages"][-1]["content"][0]["text"]
        assert len(stt) == 1, "stum video burde ikke sendes til talegenkendelsen"

    assert not errors, errors
    await ctx.close()
    print(f"OK {name}")


def make_videos():
    """Små testvideoer (VP8/Opus – Chromium i Playwright har ikke H.264). Springes over uden ffmpeg."""
    if not shutil.which("ffmpeg"):
        print("(ffmpeg mangler – videotrinnet springes over)")
        return None
    d = pathlib.Path(tempfile.mkdtemp())
    run = lambda *a: subprocess.run(["ffmpeg", "-loglevel", "error", "-y", *a], check=True)
    run("-f", "lavfi", "-i", "testsrc=size=640x360:rate=25:duration=6", "-f", "lavfi", "-i", "sine=frequency=440:duration=6", "-c:v", "libvpx", "-b:v", "300k", "-c:a", "libopus", "-shortest", str(d / "klip.webm"))
    run("-f", "lavfi", "-i", "testsrc=size=320x240:rate=25:duration=3", "-c:v", "libvpx", "-an", str(d / "stum.webm"))
    return {"klip": (d / "klip.webm").read_bytes(), "stum": (d / "stum.webm").read_bytes()}


VIDEO = None


async def main():
    global VIDEO
    VIDEO = make_videos()
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        await run(browser, "mobil", {"width": 390, "height": 844}, True)
        await run(browser, "computer", {"width": 1280, "height": 860}, False)
        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
