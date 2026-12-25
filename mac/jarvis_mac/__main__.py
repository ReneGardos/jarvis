"""jarvis-mac – kommandoer:

  jarvis-mac pair KODE [--server URL] [--name "Renés Mac"]   Forbind Mac'en til din Jarvis (kode fra appen)
  jarvis-mac run                                               Vent på opgaver (startes automatisk af install.sh)
  jarvis-mac listen                                            Håndfri: sig "Hey Jarvis" (kræver --voice)
  jarvis-mac permissions                                       Bed macOS om lov til skærm og mus/tastatur
  jarvis-mac full                                              Slå fuld styring til (gøres af installationen; farlige kommandoer spørger stadig)
  jarvis-mac status                                            Vis forbindelse og hvad der er slået til
  jarvis-mac test ACTION [json-args]                           Prøv en handling lokalt, fx: test say '{"text":"Hej"}'
"""
from __future__ import annotations

import argparse
import json
import logging
import platform
import socket
import sys

from jarvis_mac import VERSION, config
from jarvis_mac.actions import Ctx, execute
from jarvis_mac.client import Client, ServerError


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="jarvis-mac", description="Jarvis til Mac")
    sub = p.add_subparsers(dest="cmd", required=True)
    pp = sub.add_parser("pair")
    pp.add_argument("code")
    pp.add_argument("--server")
    pp.add_argument("--name")
    sub.add_parser("run")
    sub.add_parser("listen")
    sub.add_parser("status")
    sub.add_parser("full")
    sub.add_parser("permissions")
    pt = sub.add_parser("test")
    pt.add_argument("action")
    pt.add_argument("args", nargs="?", default="{}")
    a = p.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", datefmt="%H:%M:%S")
    cfg = config.load()

    if a.cmd == "pair":
        if a.server:
            cfg["server"] = a.server.rstrip("/")
        name = a.name or cfg.get("name") or socket.gethostname().split(".")[0]
        try:
            plat = {"Darwin": "mac", "Linux": "linux", "Windows": "windows"}.get(platform.system(), "other")
            r = Client(cfg["server"]).claim(a.code, name, config.here(config.capabilities(cfg)), VERSION, plat)
        except ServerError as e:
            print(f"Parring fejlede: {e}")
            return 1
        cfg.update(token=r["token"], name=r["name"])
        config.save(cfg)
        print(f"✓ {r['name']} er nu forbundet til Jarvis. Start med:  jarvis-mac run")
        return 0
    if a.cmd == "run":
        from jarvis_mac.agent import run_forever
        if platform.system() == "Windows":           # kører uden vindue: programmer, vi kalder, må ikke blinke sorte vinduer op
            import subprocess

            class Quiet(subprocess.Popen):
                def __init__(self, *args, **kw):
                    kw["creationflags"] = kw.get("creationflags") or 0x08000000
                    super().__init__(*args, **kw)
            subprocess.Popen = Quiet
        if platform.system() != "Darwin":
            from jarvis_mac.desk import can_control, tesseract
            why = can_control()
            print(f"Skærm og mus: {'virker ikke her – ' + why + ' Netværksenheder og filer virker stadig.' if why else 'klar'}"
                  f"{'' if why or tesseract() else ' (hele opgaver kræver Tesseract)'}")
        run_forever(cfg)
        return 0
    if a.cmd == "full":
        cfg.update(autopilot=True, allow_shell=True, autonomy="full")
        config.save(cfg)
        print("Fuld styring er slået til. Farlige kommandoer kræver stadig et ja på denne skærm, og Jarvis betaler, overfører og godkender aldrig noget.")
        return 0
    if a.cmd == "listen":
        from jarvis_mac.voice import listen_forever
        listen_forever(cfg)
        return 0
    if a.cmd == "permissions":
        from jarvis_mac import autopilot
        p = autopilot.permissions(prompt=True)
        print("\n".join(autopilot.permission_text(p)))
        if not all(p.values()):
            import os
            import subprocess
            py = os.path.realpath(sys.executable)
            print(f"\nmacOS viser en dialog – tryk 'Åbn Systemindstillinger' og slå til. Står den ikke på listen, så tryk + og vælg:\n  {py}")
            print("Bagefter: genstart Jarvis med  launchctl unload ~/Library/LaunchAgents/dk.jarvis.mac.plist && "
                  "launchctl load ~/Library/LaunchAgents/dk.jarvis.mac.plist")
            if platform.system() == "Darwin" and p.get("accessibility") is False:
                subprocess.run(["open", "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"], check=False)
        return 0
    if a.cmd == "status":
        print(f"Server: {cfg['server']}\nNavn: {cfg.get('name') or '–'}\nParret: {'ja' if cfg.get('token') else 'nej'}")
        print("Slået til:", ", ".join(config.here(config.capabilities(cfg))))
        if platform.system() != "Darwin":
            from jarvis_mac.desk import can_control
            print("Skærm og mus:", can_control() or "klar")
        print("Tilladte mapper:", ", ".join(cfg["folders"]))
        print("Fuld styring:", "ja" if cfg.get("autonomy") == "full" else "nej (Terminal spørger hver gang)")
        if platform.system() == "Darwin":
            from jarvis_mac import autopilot
            print("\n".join(autopilot.permission_text(autopilot.permissions(prompt=False))))
        try:
            from jarvis_mac import net
            st = net.load_store()
            print(f"Enheder på netværket: {len(st.get('devices', []))} fundet ved seneste søgning  (prøv: jarvis-mac test net_scan)")
        except Exception:  # noqa: BLE001
            pass
        if cfg.get("token"):
            try:
                Client(cfg["server"], cfg["token"]).heartbeat()
                print("Forbindelse: OK")
            except (ServerError, OSError) as e:
                print(f"Forbindelse: FEJL ({e})")
        return 0
    if a.cmd == "test":
        ok, res, err = execute(a.action, json.loads(a.args), Ctx(cfg, pc=platform.system() != "Darwin"))
        res.pop("image", None) if isinstance(res, dict) else None
        print(json.dumps({"ok": ok, "result": res, "error": err}, ensure_ascii=False, indent=2))
        return 0 if ok else 1
    return 2


if __name__ == "__main__":
    sys.exit(main())
