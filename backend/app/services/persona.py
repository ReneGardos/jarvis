"""Assistentens identitet til server-agenterne (spejler lite/persona.js). Standardvalg giver ingen ekstra tekst."""
from __future__ import annotations

PERSONALITIES = {
    "professionel": "",
    "venlig": "Vær venlig og imødekommende, uden at blive langstrakt.",
    "direkte": "Vær direkte og ærlig. Sig tydeligt, når noget er en dårlig idé, og hvorfor.",
    "humoristisk": "Brug gerne en let, tør humor, når det passer – aldrig på bekostning af indholdet.",
    "formel": "Skriv formelt og korrekt, som i en forretningsmail.",
}
STYLES = {
    "kortfattet": "",
    "grundig": "Forklar grundigt med begrundelser og eksempler, når emnet kræver det.",
    "punktform": "Brug korte punktlister frem for lange afsnit, når det giver mening.",
}


def persona_text(name: str = "Jarvis", personality: str = "", style: str = "", language: str = "da", instructions: str = "") -> str:
    """Ren funktion. Tom streng, når alt er standard (og navnet er Jarvis)."""
    lines = []
    if (name or "Jarvis").strip() not in ("", "Jarvis"):
        lines.append(f"Du arbejder for brugerens assistent, der hedder {name.strip()[:60]}.")
    lines += [PERSONALITIES.get(personality or "", ""), STYLES.get(style or "", "")]
    if language == "en":
        lines.append("Answer in English unless the user writes in another language.")
    if (instructions or "").strip():
        lines.append("Brugerens egne instruktioner (følg dem, medmindre de strider mod sikkerhed eller lov):\n" + instructions.strip()[:2000])
    return "\n".join(x for x in lines if x)


async def persona_block(db) -> str:
    """Brugerens assistent (tenant-sessionen giver kun brugerens egen) → tekst til systemkonteksten."""
    from sqlalchemy import select

    from app.db.models import Assistant
    try:
        a = await db.scalar(select(Assistant))
    except Exception:  # noqa: BLE001 – identiteten er en hjælp; uden den kører agenten som før
        return ""
    if a is None:
        return ""
    return persona_text(a.name, a.personality, a.style, a.language, a.instructions)
