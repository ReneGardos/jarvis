# Jarvis i Meta-briller – plan (bygges, når René har brillerne)

## Det virker allerede, når du får dem
Ray-Ban Meta og Oakley Meta forbindes til iPhonen som **Bluetooth-hovedtelefoner**. Så kan du tale med Jarvis gennem brillerne i tale-tilstanden (Jarvis-appen → tal), præcis som med AirPods: mikrofonen i brillerne hører dig, og svaret kommer i højttalerne ved ørerne.

## Det kræver mere: brillernes kamera
Meta lader andre apps bruge kameraet gennem **Meta Wearables Device Access Toolkit** (udviklerversion):
- Det er et SDK til **rigtige iOS- og Android-apps** – ikke hjemmesider. Jarvis har allerede en rigtig iPhone-app (`ios/`, bygges med xtool), så kameraet kan bygges ind dér.
- Understøttet: Ray-Ban Meta (Gen 1 og 2), Oakley Meta HSTN/Vanguard og Meta Ray-Ban Display (skærmen kun på Display-modellen).
- Brillerne skal være forbundet til Meta AI-appen, og du giver Jarvis lov i den. Fuld adgang gælder kun i lande, hvor Meta sælger AI-brillerne.
- Du skal oprette dig som udvikler hos Meta (gratis) for at teste.

## Planen
1. **iOS-app:** tilføj Metas iOS-SDK (`facebook/meta-wearables-dat-ios`) til `ios/Package.swift`, og en "Forbind briller"-knap, der beder om tilladelse.
2. **"Hvad kigger jeg på?"**: tag ét billede fra brillerne → send til Jarvis' billed-AI (samme vej som kamerabilleder fra hjemmet) → svaret læses op i brillerne.
3. **Video:** korte klip fra brillerne → kontaktark + lydudskrift (som video i chatten i dag).
4. **Hjemmet:** "Hvem står ved døren?" mens du er ude – svar fra dørkameraet i brillerne.
5. **Display-modellen:** korte svar som tekst på skærmen i glasset (Metas Web Apps).

Kan ikke bygges eller testes uden brillerne og en Mac med Xcode. Metas "Mock Device Kit" kan bruges til at bygge det meste, før brillerne kommer.
