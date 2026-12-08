"""Agent-værktøjer til computerstyring. Risiko følger handlingen, så policy-motoren kræver godkendelse
for alt der skriver, taster eller kører kommandoer. Selve handlingen udføres af hjælperen på computeren."""
from __future__ import annotations

from app.core.policy import Risk
from app.services import devices as dv
from app.tools.framework import Tool, ToolContext

# handling → værktøjets risiko i policy-motoren
_RISK = {0: Risk.READ, 1: Risk.WRITE_LOCAL, 2: Risk.MODIFY, 3: Risk.EXTERNAL, 4: Risk.CONSEQUENTIAL}

GROUPS = {
    "computer_look": (["look", "frontmost", "list_apps", "battery", "ha_states"],
                      "Se hvad der er på brugerens computer (aktiv app, vinduer, skærmens tekst) og status i Home Assistant."),
    "computer_home": (["ha_service"], "Styr brugerens smart home via Home Assistant (lys, varme, stik). Kræver godkendelse."),
    "computer_open": (["open_url", "open_app", "notify", "say", "volume", "media"],
                      "Åbn en app eller hjemmeside, vis en notifikation, læs op, lyd og musik på brugerens computer."),
    "computer_files": (["list_dir", "read_file", "clipboard_read", "clipboard_write", "generate_image"],
                       "Filer i tilladte mapper, udklipsholderen og lokale billeder (ComfyUI) på brugerens computer. generate_image: prompt, "
                       "valgfrit aspect (1:1, 16:9, 9:16, 4:5, 3:2), negative, seed; redigér med source='last' (seneste billede) "
                       "og strength 0.1–1 (lav = små ændringer); upscale 2–4."),
    "computer_input": (["type_text", "hotkey", "run_shortcut"],
                       "Skriv tekst, tryk taster eller kør en genvej på brugerens computer (kræver godkendelse)."),
    "computer_shell": (["shell"], "Kør en terminalkommando på brugerens computer (kræver godkendelse to steder)."),
}


def _handler(allowed: list[str]):
    async def run(ctx: ToolContext, a: dict):
        from app.db.tenant import tenant_of
        action = str(a.get("action", "")).strip()
        if action not in allowed:
            return {"ok": False, "error": f"Brug en af: {', '.join(allowed)}"}
        device = await dv.online_device(ctx.db)
        if not device:
            return {"ok": False, "error": "Ingen computer er parret. Bed brugeren installere Jarvis til Mac (Mere → Computer)."}
        if not dv.is_online(device.last_seen_at):
            return {"ok": False, "error": f"{device.name} er ikke online lige nu (hjælperen kører ikke)."}
        args = {k: v for k, v in a.items() if k != "action"}
        act = await dv.enqueue(ctx.db, device, action, args, requested_by=f"agent:{ctx.agent}")
        done = await dv.wait_for(tenant_of(ctx.db), act.id, 20)
        if not done or done.status in ("queued", "running"):
            return {"ok": False, "error": "Computeren svarede ikke inden for 20 sekunder", "action_id": act.id}
        res = dict(done.result or {})
        res.pop("image", None)                     # modellen får tekst; billedet kan ses i appen
        return {"ok": done.status == "done", "action_id": done.id, "result": res, "error": done.error or None}
    return run


def register_computer_tools(registry) -> None:
    for name, (actions, desc) in GROUPS.items():
        risk = max(dv.ACTIONS[x].risk for x in actions)
        params = {"action": " | ".join(actions)}
        for x in actions:
            for p in dv.ACTIONS[x].args:
                params.setdefault(p, "efter behov")
        registry.register(Tool(name, desc, params, _RISK[risk], _handler(actions),
                               summary=lambda a: dv.summarize(str(a.get("action", "")), a)))
