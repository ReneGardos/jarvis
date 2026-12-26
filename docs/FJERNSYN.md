# Fjernsyn – hele Jarvis på den store skærm

Fjernsynet (eller en computer ved fjernsynet) viser hele appen. Telefonen, tabletten eller en anden computer er mus, tastatur, kamera og stemme.

## Sådan forbinder du

| Det, der sidder på fjernsynet | Sådan |
|---|---|
| Smart-TV med browser, Google TV, spillekonsol eller computer med HDMI | Åbn `renegardos.github.io/jarvis/tv.html`. Skriv koden under **Mere → Fjernsyn** på telefonen, eller scan QR-koden, og sig ja. |
| Chromecast | I Chrome på en computer: **Fjernsyn → Chromecast → Cast til fjernsyn**. På Android: Chromes menu ⋮ → Cast, eller Google Home → Cast skærm (så vises hele telefonen). |
| Apple TV eller AirPlay-fjernsyn | Kontrolcenter → Skærmdublering på iPhone, iPad eller Mac. Apple TV har ingen browser, så her er enheden selv skærmen. |

Koden gælder i 10 minutter og kun én gang. Fjernsynet får sit eget login i 30 dage. Gem siden som bogmærke eller startside på fjernsynet: så er det forbundet, hver gang du åbner den, uden kode.

## Cast med ét tryk
Skærm-ikonet øverst i appen er cast-knappen. Den viser en liste som i en tv-app:

- **Vis på:** fjernsyn, der allerede kører Jarvis (grøn prik = tændt). Siden, du står på, vises dér.
- **Start Jarvis på:** fjernsyn og computere, Jarvis selv kan starte. Enheden åbner Jarvis og er forbundet med det samme – uden kode, også fra iPhone.
  - *Chromecast / Google TV, LG og Samsung* gennem **hjemmebasen** (en computer derhjemme med Jarvis-hjælperen, version 1.7.2 eller nyere). Hjemmebasen taler med fjernsynet på dit eget netværk; telefonen kan være hvor som helst.
  - *Computere under Styring* (fx en pc sat til fjernsynet): browseren åbner Jarvis.
  - *Chromecast i nærheden* i Chrome på Android og computer: Chromes egen liste, uden hjemmebase.
- **Tilføj med kode:** den almindelige vej (se ovenfor).

Sådan virker det: serveren laver en forbindelse, der er godkendt på forhånd, og beder enheden åbne `tv.html#s=…` med en engangsnøgle. Nøglen kan kun bruges én gang og kun i fem minutter. På Chromecast vises siden med den åbne Cast-app DashCast (samme som Home Assistant og pychromecast bruger); på LG og Samsung åbnes fjernsynets egen browser.

**Ikke afprøvet på rigtige enheder:** Chromecast, LG, Samsung og Chromes cast-liste er kun afprøvet mod falske enheder, der taler de samme protokoller (`mac/tests/test_net_wire.py`). En Chromecast er en svag computer – Jarvis kan være langsom på den. Apple TV kan ikke åbne hjemmesider; brug Skærmdublering (eller "Del Mac-skærm" under Enheder).

## Udvidet skærm
Fjernsynet ligger "ved siden af" din enhed. Under **Fjernsyn → Udvidet skærm** vælger du, om det står til højre, til venstre eller over.

- **Træk og slip (telefon, iPad, computer):** træk et billede, en billedfil, et link eller markeret tekst ud mod kanten. Et felt dukker op; slip dér, og det vises på hele fjernsynet. Billeder fra andre websteder, som browseren ikke må læse, vises som adresse.
- **Mus og tastatur (computer):** en smal stribe i kanten fører over på fjernsynet. Klik på den første gang (browseren kræver et klik, før den må låse musen); derefter glider musen selv over. Slip = klik, hjulet ruller, og alt, du taster, skrives på fjernsynet. Tilbage: før musen over kanten igen, eller tryk Esc.
- **Flere på én gang:** telefon, iPad og computer kan styre samme fjernsyn samtidig. Hver har sin egen direkte forbindelse.

Filer: `lite/skaerm-udvid.js`; regnereglerne (`edgeEnter`, `edgeMove`, `dropKind`) ligger i `skaerm-core.js`. Det er ikke en skærm, styresystemet kender: vinduer fra andre programmer kan ikke trækkes derover – kun det, der er i Jarvis.

## Det kan fjernbetjeningen
- **Pegeplade:** før fingeren = flyt markøren, tryk = klik, to tryk = dobbeltklik, to fingre = rul, tryk med to fingre = højreklik, hold = træk. Med mus: bevæg, klik og rul.
- **Tastatur:** det, du skriver i feltet, står på fjernsynet med det samme – også med diktering og autokorrektur. Enter, slet, Tab, Esc og pile.
- **Gå til:** Hjem, Chat, Webstudie, Udvikling, Tegning, Lab, Din dag og Styring. Knappen med skærmen i topbjælken viser den side, du står på.
- **Kast op:** billede eller tekst på hele skærmen, og foto direkte til Jarvis i chatten.
- **Hænder:** stil telefonen, så kameraet ser dig. Peg = flyt, knib = klik, hold knibet = træk. Billedet bliver på telefonen; kun markørens plads sendes.
- **Stemme:** "Tal til Jarvis" bruger telefonens mikrofon og sender det sagte til chatten på fjernsynet. "Samtale på fjernsynet" starter Jarvis' stemme dér.
- **Kamera ved fjernsynet:** vis kameraet, og send det, kameraet ser, til Jarvis. Kræver et webcam i den enhed, der viser Jarvis.
- **Størrelse:** Normal, Større, Størst.

## Hvad er afprøvet
`lite/tests/skaerm_ui.py` kører to rigtige Chrome-browsere mod en falsk server (`skaerm_server.py`): kode, forkert kode, ja på telefonen, fjernsynets eget login, direkte forbindelse og serverens postkasse, pegeplade med finger, klik, tekst med æøå, sider, tekst og billede på skærmen, foto til chatten, kamera (Chromes kunstige), større skrift, knappen i topbjælken, fremmed konto afvises, afbrydelse. Serveren: `backend/tests/test_tv.py` og `test_tv_api.py` (Postgres i CI). Rene funktioner: `lite/tests/skaerm.test.js`.

**Ikke afprøvet:** et rigtigt fjernsyn, en rigtig Chromecast eller Apple TV, en fysisk iPhone eller iPad, håndstyringen med et rigtigt kamera (kun regnereglerne), talen fra telefonen mod den rigtige talegenkendelse, og den direkte forbindelse på tværs af to forskellige netværk.

## Begrænsninger
- Klik og tastetryk laves af appen selv. Derfor kan fjernbetjeningen ikke åbne fjernsynets filvælger eller fuld skærm, og lyd på fjernsynet kan kræve ét rigtigt tryk dér første gang.
- En fremmed hjemmeside i en ramme kan ikke styres (browseren tillader det ikke). Forhåndsvisningen i Webstudiet kan.
- Den direkte forbindelse bruger Googles offentlige STUN-server til at finde vej. Er de to på meget lukkede netværk, går alt gennem Jarvis-serveren, og markøren er lidt langsommere.
- Videoopkald med andre mennesker er ikke bygget.

## Sådan hænger det sammen
- Server: `backend/app/services/tv.py`, `backend/app/api/routes/tv.py`, migration `0025` (`tv_links`, `tv_msgs` UNLOGGED). Kode og hemmelighed gemmes kun som SHA-256.
- Fjernsynet: `lite/tv.html` + `tv-pair.js` (koden), `skaerm-tv.js` (markør, klik, tekst, kamera, tavle).
- Telefonen: `lite/skaerm-ui.js`. Fælles: `skaerm-link.js` (WebRTC-datakanal med postkassen som opkald og reserve), `skaerm-core.js` (rene funktioner).

## Sikkerhed
- Et link eller en QR-kode forbinder aldrig af sig selv: telefonen viser fjernsynets navn og spørger først.
- Kun samme konto kan sende til og læse fra et fjernsyn. Fjernsynet udfører kun en fast liste af beskeder (`cleanMsg`).
- **Afbryd fjernsynet** trækker fjernsynets login tilbage med det samme. Fjernsynet kan også selv logge af.
