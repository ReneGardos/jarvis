"""Indstillinger i ~/.jarvis-mac/config.json (kun læsbar for dig). Nøglen til serveren gemmes her – aldrig din adgangskode."""
from __future__ import annotations

import json
import os
from pathlib import Path

HOME = Path(os.environ.get("JARVIS_MAC_HOME", Path.home() / ".jarvis-mac"))
FILE = HOME / "config.json"
DEFAULT_SERVER = "https://jarvis-backend-gilt-seven.vercel.app"

# Handlinger der er slået til som standard. "shell" er slået FRA – slå den selv til, hvis du vil.
DEFAULT_ENABLED = ["look", "frontmost", "list_apps", "battery", "notify", "say", "open_url", "open_app", "volume",
                   "media", "clipboard_read", "clipboard_write", "list_dir", "read_file", "file_get", "file_put", "file_op", "type_text", "hotkey",
                   "run_shortcut", "generate_image", "ha_states", "ha_service", "ha_overview", "ha_camera"]

DEFAULTS = {
    "server": DEFAULT_SERVER,
    "token": "",
    "name": "",
    "enabled": DEFAULT_ENABLED,
    "allow_shell": False,
    "confirm_input": False,           # spørg også her på Mac'en før indtastning/taster
    "folders": ["~/Documents", "~/Desktop", "~/Downloads"],
    "voice": "Sara",                  # dansk stemme i macOS (Indstillinger → Tilgængelighed → Talt indhold)
    "comfy_url": "http://127.0.0.1:8188",
    "comfy_checkpoint": "",
    "comfy_upscale_model": "",
    "image_dir": "~/Pictures/Jarvis",
    "wake_threshold": 0.5,
    "ollama_model": "llama3.2",
    "ha_url": "",                    # fx http://homeassistant.local:8123
    "messages": False,               # SMS/iMessage via Beskeder (slå til med ./install.sh --messages)
    "sms_auto_contacts": [],         # numre Jarvis må svare automatisk (uden bekræftelse her) – kun simple svar
    "roest": False,                  # Røst – naturlig dansk stemme på Mac'en (slå til med ./install.sh --roest)
    "roest_model": "350m",           # "350m" = hurtig (samtaler) · "500m" = lidt bedre klang, langsommere
    "roest_voice": "",               # valgfrit: WAV-klip (10–20 sek. tydelig tale) som Røst skal lyde som
    "roest_say": True,               # brug også Røst, når Mac'en selv læser op ("Hey Jarvis")
    "eboks_folder": "",              # mappe med e-Boks-breve (Postboks/Net-Eboks). Tom = find selv ~/Documents/e-Boks m.fl.
    "autopilot": True,               # 7.0: mus, rul, autopilot og e-Boks-login (kræver Tilgængelighed + Skærmoptagelse)
    "remote": True,                  # live skærm og fjernstyring fra din egen Jarvis-app (du får en besked på skærmen, når den starter)
    "autonomy": "ask",               # "full" = Terminal-kommandoer køres uden dialog (farlige spørger altid). Sættes af --full
    "mitid_user": "",                # dit MitID-bruger-ID (ikke en kode) – så kan e-Boks-login udfylde det selv
    "auto_update": True,             # hent selv nye versioner, når serveren melder en nyere (git pull i ~/jarvis)
    "android": True,                 # Android via ADB: find + par med QR af sig selv; styring kræver tilladelse/godkendelse
    "android_devices": [],           # telefoner, der er godkendt på denne Mac (sættes af android_connect)
    "android_notifications": False,  # må Jarvis læse notifikationernes titler fra telefonen?
    "network": True,
    "network_scan_minutes": 15,      # automatisk søgning efter nye/forsvundne enheder (0 = fra). Kan ændres fra appen
    "nmap": False,                   # valgfrit: nmap ping-søgning på dette /24-netværk (kræver at nmap er installeret)                 # find og styr enheder på hjemmenetværket (TV, radio, højttalere …) – se net.py
    "ha_token": "",                  # Home Assistant → din profil → Sikkerhed → Langtidsgyldig adgangstoken      # lokal model til stemmesvar, hvis Ollama kører (offline)
}


def load() -> dict:
    try:
        data = json.loads(FILE.read_text())
    except (OSError, ValueError):
        data = {}
    return {**DEFAULTS, **data}


def save(cfg: dict) -> None:
    HOME.mkdir(parents=True, exist_ok=True)
    os.chmod(HOME, 0o700)
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(cfg, indent=2, ensure_ascii=False))
    os.chmod(tmp, 0o600)
    tmp.replace(FILE)


NET_ACTIONS = ["net_scan", "net_control", "net_play", "net_mirror"]
# Det eneste, der virker uden macOS: netværksenheder, Home Assistant og beskeder. Så kan hjemmebasen også være en
# Raspberry Pi, en Linux-boks eller en Windows-pc, der altid er tændt.
PORTABLE = {"ha_states", "ha_service", "ha_overview", "ha_camera", "net_scan", "net_control", "net_play",
            # ADB virker også på Linux/Windows (platform-tools findes til alle)
            "self_update", "android_discover", "android_qr_pair", "android_adopt", "android_forget", "android_devices", "android_pair", "android_connect", "android_info", "android_screenshot", "android_launch",
            "android_input", "android_pull", "android_push", "android_notifications"}


def is_mac() -> bool:
    import platform
    return platform.system() == "Darwin"


def here(caps: list[str], mac: bool | None = None) -> list[str]:
    """Det, der faktisk virker på DENNE computer (meldes til serveren ved parring)."""
    if is_mac() if mac is None else mac:
        return caps
    ok = set(PORTABLE)
    if mac is None:
        ok |= {"list_dir", "read_file", "file_get", "file_put", "file_op", "shell", "battery"}
        from jarvis_mac import desk, pc
        if not desk.can_control():             # skærm og mus virker her (ikke Wayland, ikke en server uden skærm)
            ok |= pc.SCREEN - (set() if desk.tesseract() else {"computer_task"})
    return [c for c in caps if c in ok]


def capabilities(cfg: dict) -> list[str]:
    caps = _capabilities(cfg)
    if cfg.get("network", True):
        caps += [x for x in NET_ACTIONS if x not in caps]
    return caps


def _capabilities(cfg: dict) -> list[str]:
    caps = list(cfg.get("enabled") or [])
    if cfg.get("allow_shell") and "shell" not in caps:
        caps.append("shell")
    if cfg.get("messages"):
        caps += [x for x in ("sms_read", "sms_send") if x not in caps]
    if cfg.get("roest", False) and "speak_audio" not in caps:
        caps.append("speak_audio")     # Røst: naturlig dansk stemme (./install.sh --roest)
    if cfg.get("autopilot", True):
        caps += [x for x in ("click", "scroll", "computer_task", "eboks_fetch") if x not in caps]
    if cfg.get("remote", True) and "remote_start" not in caps:
        caps.append("remote_start")
    if "list_dir" in caps:                # nye filhandlinger følger med for dem, der allerede har filer slået til
        caps += [x for x in ("file_get", "file_put", "file_op") if x not in caps]
    if "ha_states" in caps:              # nye læse-handlinger til Home Assistant følger med for dem, der allerede har HA slået til
        caps += [x for x in ("ha_overview", "ha_camera") if x not in caps]
    caps += [x for x in ("self_update",) if x not in caps]                      # opdatér dig selv (git pull i ~/jarvis)
    if is_mac() or cfg.get("_test_mac"):
        caps += [x for x in ("iphone_shortcuts",) if x not in caps]         # byg + signér iPhone-genveje (macOS 12+)
    if cfg.get("android"):
        from jarvis_mac.android import HANDLERS as _ANDROID
        caps += [x for x in _ANDROID if x not in caps]
    if "eboks_list" not in caps:
        caps.append("eboks_list")      # læser kun din egen e-Boks-mappe; fejler ærligt hvis den ikke findes
    return caps
