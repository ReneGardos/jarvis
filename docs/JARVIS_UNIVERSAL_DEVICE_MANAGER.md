# Jarvis – enheder

*12. december 2026. Detaljerne står i `ENHEDER.md`, `SMARTHJEM.md`, `META-BRILLER.md` og `JARVIS_PHONE_HARNESS.md`.
Denne side samler dem og forklarer navnevalget.*

## Hvad der findes

| Enhed | Hvordan | Status |
|---|---|---|
| Mac | Jarvis til Mac (`mac/`): autopilot, tilladelser, handlinger fra chatten | ✅ testet uden Mac i CI |
| Telefon og tablet | Appen selv; parring som enhed | ✅ |
| TV, radio, smarthjem | Hjemmebase og find på netværket | ✅ / 🟡 |
| iPhone/Android styret udefra | Phone Harness via MCP | 🟡 ikke bekræftet på rigtig telefon |
| Briller | Meta-briller via telefonen | 🟡 |

## API

Enhederne ligger under `/api/devices` (parring, hjemmebase, godkendelser). Specifikationen bruger navnene
`/api/network/*`; de er ikke indført, fordi de ville være en dublet af det eksisterende API. Hvis et andet system
kræver de navne, kan de lægges ind som aliaser uden ny logik.

## Sikkerhed

- En enhed skal parres med en engangskode og kan tilbagekaldes.
- Handlinger på en enhed (åbne apps, klikke, sende) kræver godkendelse som andre handlinger med konsekvens.
