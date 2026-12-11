# Phone Harness

*Undersøgt 11. december 2026 ud fra projektets GitHub-side og hjemmeside. Intet er prøvet mod en rigtig telefon eller en rigtig konto.*

## Hvad det er

- Projekt: `github.com/phone-harness/phone-harness` (MIT-licens, Python). Firma: phone-harness.com.
- En agent kan se skærmen og trykke, skrive, scrolle og åbne apps på en telefon – uden jailbreak og uden at installere noget på telefonen.
- Tre måder: **egen iPhone** gennem macOS' iPhone-skærmdeling (kræver en Mac ved siden af), **egen Android** over adb, eller en
  **cloud-telefon** hos Phone Harness (koster pr. minut; nye konti får en lille startkredit).
- Der findes en hostet MCP-server: `https://mcp.phone-harness.com/mcp` (login med Phone Harness-konto).

## Hvad der er bygget ind i Jarvis

Jarvis er allerede MCP-klient (`backend/app/services/connect.py`). Phone Harness er lagt ind i kataloget som forbindelsen
**Phone Harness (styr en telefon)** – samme vej som Bland, OpenArt og Composio:

- Forbindes under Forbindelser med Phone Harness-login (OAuth med automatisk klientregistrering).
- Værktøjerne dukker op i chatten som alle andre forbundne værktøjer. Alt, der ikke er ren læsning (tryk, skriv, swipe, åbn app),
  kræver brugerens ja for hver handling. Svar fra telefonen behandles som utroværdige data.
- Det eksisterende er urørt: `/api/phone`, Bland-opkald, iOS-appen, Jarvis til Mac og enhedspolitikken.

**Status: implementeret, ikke bekræftet.** Katalogposten er testet (offentlig https-adresse, kræver bekræftelse). Login, værktøjslisten og
et rigtigt tryk på en telefon er ikke prøvet – det kræver en Phone Harness-konto.

## Hvad der ikke er bygget

- **Egen iPhone uden cloud:** kræver Phone Harness' CLI på en Mac med iPhone-skærmdeling, startet fra Jarvis til Mac. Ikke bygget.
  Apples grænser gælder: Macen og telefonen skal være i nærheden af hinanden, telefonen skal være låst, og Face ID, betalinger og
  beskyttet indhold kan ikke betjenes.
- **Egen Android:** adb med parring. Ikke bygget.
- **Omkostning:** cloud-telefoner koster penge hos Phone Harness. Det er ikke AI-forbrug og er derfor ikke dækket af pris-firewallen –
  det er en konto, René selv opretter og betaler.

## Kræver René

En Phone Harness-konto, derefter Forbindelser → Phone Harness → log ind. Sig til, hvis værktøjslisten er tom eller login fejler.
