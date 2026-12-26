"""Enheder på hjemmenetværket: find dem selv, og styr dem – TV, radio, højttalere, streamingbokse m.m.

Hjemmebasen (denne computer) står på dit netværk og kan derfor det, telefonen ikke kan: lytte efter enheder og tale
med dem direkte. Appen når hjemmebasen gennem Jarvis-serveren, så det virker også, når du ikke er hjemme.

Sådan findes enheder (kun standardbiblioteket):
  · SSDP/UPnP  – TV, radioer, forstærkere, Sonos, medieafspillere (DLNA)
  · mDNS/Bonjour – Chromecast/Google TV, AirPlay/Apple TV/HomePod, HomeKit, Matter, printere, Home Assistant
Sådan styres de:
  · DLNA/UPnP (afspil adresse, pause, stop, lydstyrke) – virker på tværs af mærker
  · Google Cast (Chromecast, Google TV, Nest-højttalere)
  · Samsung- og LG-TV'ets egen fjernbetjening over netværket (TV'et spørger første gang, om Jarvis må – det er din godkendelse)
  · Wake-on-LAN (tænd)
Ovne, vaskemaskiner og lignende har ingen åben lokal styring – de findes og vises, og styres gennem Home Assistant
(ha_states/ha_service) med producentens konto.

Sikkerhed: der tales KUN med adresser på det lokale netværk, og KUN med enheder fra den seneste søgning. Ingen koder gættes;
kræver en enhed godkendelse, skal du selv trykke Tillad på den.
"""
from __future__ import annotations

import base64
import hashlib
import ipaddress
import json
import os
import re
import socket
import ssl
import struct
import threading as _threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape as xml_escape

SSDP_ADDR = ("239.255.255.250", 1900)
MDNS_ADDR = ("224.0.0.251", 5353)
MAX_XML = 300_000

# mDNS-tjenester vi spørger efter → hvad de betyder
SERVICES = {
    "_googlecast._tcp.local": "cast",
    "_airplay._tcp.local": "airplay",
    "_raop._tcp.local": "airplay",
    "_sonos._tcp.local": "sonos",
    "_spotify-connect._tcp.local": "spotify",
    "_hap._tcp.local": "homekit",
    "_matter._tcp.local": "matter",
    "_home-assistant._tcp.local": "homeassistant",
    "_hue._tcp.local": "hue",
    "_ipp._tcp.local": "printer",
    "_homeconnect._tcp.local": "homeconnect",
    "_androidtvremote2._tcp.local": "androidtv",
    "_companion-link._tcp.local": "apple",
    "_device-info._tcp.local": "deviceinfo",
    "_smb._tcp.local": "smb",
    "_afpovertcp._tcp.local": "afp",
    "_ssh._tcp.local": "ssh",
    "_workstation._tcp.local": "workstation",
    "_printer._tcp.local": "printer",
    "_ipps._tcp.local": "printer",
    "_amzn-wplay._tcp.local": "firetv",
    "_rtsp._tcp.local": "rtsp",
    "_axis-video._tcp.local": "camera",
}

KIND_LABEL = {"tv": "TV", "speaker": "Højttaler/radio", "appliance": "Hvidevare", "hub": "Smarthjem-central",
              "printer": "Printer", "light": "Lys", "computer": "Computer", "smart": "Smart enhed", "other": "Anden enhed",
              "phone": "Telefon", "tablet": "Tablet", "camera": "Kamera", "router": "Router", "nas": "NAS/lager", "console": "Spillekonsol",
              "plug": "Stikkontakt/kontakt", "thermostat": "Termostat", "sensor": "Sensor", "lock": "Lås", "alarm": "Alarm", "cover": "Port/gardin"}

COMMANDS = ("status", "play", "pause", "stop", "next", "previous", "volume", "volume_up", "volume_down", "mute", "unmute",
            "on", "off", "key", "set", "open", "close", "snapshot")
KEYS = ("up", "down", "left", "right", "ok", "back", "home", "menu", "exit", "channel_up", "channel_down", "source", "info")


class NetError(Exception):
    """Fejl der vises ærligt i appen."""


# ====================================================================== rene hjælpere
def is_lan(ip: str) -> bool:
    """Kun private adresser på hjemmenetværket (ikke loopback, ikke internettet)."""
    try:
        a = ipaddress.ip_address(str(ip).strip("[]"))
    except ValueError:
        return False
    if a.version == 6:
        return a.is_link_local or (a.is_private and not a.is_loopback)
    return a.is_private and not a.is_loopback and not a.is_unspecified and not a.is_multicast


def host_of(url: str) -> str:
    return urllib.parse.urlsplit(url).hostname or ""


def dev_id(key: str) -> str:
    return hashlib.sha1(str(key).encode()).hexdigest()[:8]


# ---------------------------------------------------------------------- SSDP / UPnP
def ssdp_request(st: str = "ssdp:all", mx: int = 2) -> bytes:
    return (f"M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: {mx}\r\nST: {st}\r\n\r\n").encode()


def parse_ssdp(data: bytes) -> dict:
    """Svar på M-SEARCH → {location, st, usn, server} (nøgler med små bogstaver)."""
    out = {}
    for line in data.decode("utf-8", "replace").split("\r\n")[1:]:
        k, sep, v = line.partition(":")
        if sep:
            out[k.strip().lower()] = v.strip()
    return out


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_description(xml_text: str, base_url: str) -> dict:
    """UPnP-enhedsbeskrivelse → navn, mærke, model, type og tjenester (med fulde styre-adresser)."""
    try:
        root = ET.fromstring(xml_text[:MAX_XML])
    except ET.ParseError:
        return {}
    base = base_url
    for el in root.iter():
        if _local(el.tag) == "URLBase" and (el.text or "").strip().startswith("http"):
            base = el.text.strip()
    dev = next((el for el in root.iter() if _local(el.tag) == "device"), None)
    if dev is None:
        return {}

    def txt(name: str) -> str:
        for el in dev:
            if _local(el.tag) == name:
                return (el.text or "").strip()[:120]
        return ""

    services = {}
    for s in root.iter():
        if _local(s.tag) != "service":
            continue
        f = {_local(c.tag): (c.text or "").strip() for c in s}
        st, ctl = f.get("serviceType", ""), f.get("controlURL", "")
        if st and ctl:
            m = re.search(r":service:([A-Za-z]+):\d", st)
            if m and m.group(1) not in services:
                services[m.group(1)] = {"type": st, "url": urllib.parse.urljoin(base, ctl)}
    types = [(el.text or "").strip() for el in root.iter() if _local(el.tag) == "deviceType"]
    return {"name": txt("friendlyName"), "brand": txt("manufacturer"), "model": txt("modelName") or txt("modelDescription"),
            "udn": txt("UDN"), "types": types[:8], "services": services}


# ---------------------------------------------------------------------- mDNS / DNS-SD
def dns_name(name: str) -> bytes:
    out = b""
    for part in name.strip(".").split("."):
        raw = part.encode()[:63]
        out += bytes([len(raw)]) + raw
    return out + b"\0"


def dns_query(names: list[str], qtype: int = 12) -> bytes:
    """Én pakke med et PTR-spørgsmål pr. tjeneste. QU-bitten beder om svar direkte til os."""
    head = struct.pack(">HHHHHH", 0, 0, len(names), 0, 0, 0)
    return head + b"".join(dns_name(n) + struct.pack(">HH", qtype, 0x8001) for n in names)


def _read_name(data: bytes, off: int, depth: int = 0) -> tuple[str, int]:
    labels, end = [], None
    while True:
        if off >= len(data) or depth > 12:
            raise ValueError("ugyldigt navn")
        n = data[off]
        if n == 0:
            off += 1
            break
        if n & 0xC0 == 0xC0:                       # peger tilbage i pakken (komprimering)
            if off + 1 >= len(data):
                raise ValueError("ugyldig pegepind")
            ptr = ((n & 0x3F) << 8) | data[off + 1]
            if end is None:
                end = off + 2
            if ptr >= off:
                raise ValueError("pegepind fremad")
            rest, _ = _read_name(data, ptr, depth + 1)
            if rest:
                labels.append(rest)
            return ".".join(labels), end
        off += 1
        labels.append(data[off:off + n].decode("utf-8", "replace"))
        off += n
    return ".".join(labels), (end if end is not None else off)


def parse_dns(data: bytes) -> list[dict]:
    """mDNS-svar → poster: {name, type: PTR|SRV|TXT|A, …}. Ukendte typer springes over; skæve pakker giver []."""
    try:
        _, flags, qd, an, ns, ar = struct.unpack(">HHHHHH", data[:12])
        off = 12
        for _ in range(qd):
            _, off = _read_name(data, off)
            off += 4
        out = []
        for _ in range(min(an + ns + ar, 200)):
            name, off = _read_name(data, off)
            rtype, _cls, _ttl, rlen = struct.unpack(">HHIH", data[off:off + 10])
            off += 10
            rd, end = off, off + rlen
            if end > len(data):
                break
            if rtype == 12:
                target, _ = _read_name(data, rd)
                out.append({"name": name, "type": "PTR", "target": target})
            elif rtype == 33 and rlen >= 7:
                port = struct.unpack(">H", data[rd + 4:rd + 6])[0]
                target, _ = _read_name(data, rd + 6)
                out.append({"name": name, "type": "SRV", "port": port, "target": target})
            elif rtype == 16:
                txt, p = {}, rd
                while p < end:
                    ln = data[p]
                    k, _, v = data[p + 1:p + 1 + ln].decode("utf-8", "replace").partition("=")
                    if k:
                        txt[k.lower()] = v[:120]
                    p += 1 + ln
                out.append({"name": name, "type": "TXT", "txt": txt})
            elif rtype == 1 and rlen == 4:
                out.append({"name": name, "type": "A", "ip": socket.inet_ntoa(data[rd:end])})
            off = end
        return out
    except (struct.error, ValueError, IndexError):
        return []


def mdns_devices(packets: list[tuple[str, list[dict]]]) -> list[dict]:
    """Saml poster fra alle svar til enheder. `packets` = [(afsender-ip, poster)]."""
    srv, txt, addr, found = {}, {}, {}, {}
    for _src, recs in packets:
        for r in recs:
            key = r["name"].lower()
            if r["type"] == "SRV":
                srv[key] = r
            elif r["type"] == "TXT":
                txt.setdefault(key, {}).update(r["txt"])
            elif r["type"] == "A":
                addr[key] = r["ip"]
    for src, recs in packets:
        for r in recs:
            if r["type"] != "PTR":
                continue
            proto = SERVICES.get(r["name"].lower().rstrip("."))
            if not proto:
                continue
            inst = r["target"]
            s, t = srv.get(inst.lower()), txt.get(inst.lower(), {})
            ip = (addr.get(s["target"].lower()) if s else None) or src
            label = inst[: -len(r["name"]) - 1] if inst.lower().endswith("." + r["name"].lower()) else inst.split(".")[0]
            if proto == "airplay" and "@" in label:              # RAOP: "AABBCC112233@Stue"
                label = label.split("@", 1)[1]
            name = t.get("fn") or t.get("n") or label
            d = found.setdefault((ip, proto), {"ip": ip, "protocols": [proto], "name": name[:80], "model": "", "brand": "",
                                               "ports": {}, "key": inst})
            d["model"] = d["model"] or t.get("md") or t.get("model") or t.get("am") or ""
            if proto == "cast" and t.get("id"):
                d["cast_id"] = t["id"][:64]
            if s:
                d["ports"][proto] = s["port"]
                d["hostname"] = d.get("hostname") or s["target"].rstrip(".")[:120]
    return list(found.values())


# ---------------------------------------------------------------------- klassificér og saml
_APPLIANCE = re.compile(r"\b(oven|ovn|bageovn|komfur|cooktop|hob|dishwasher|opvask\w*|washer|washing|vaskemaskine|dryer|tørretumbler|"
                        r"fridge|refrigerator|køleskab|freezer|fryser|hood|emhætte|coffee|kaffe\w*|home ?connect|miele|electrolux|aeg|"
                        r"neff|gaggenau|whirlpool|bauknecht|smeg|v-?zug|asko|gorenje)\b", re.I)
_TV = re.compile(r"\b(tv|television|fjernsyn|bravia|webos|tizen|chromecast|google ?tv|android ?tv|appletv|apple ?tv|fire ?tv|roku|"
                 r"oled|qled|shield)\b", re.I)
_SPEAKER = re.compile(r"\b(speaker|højttaler|sonos|radio|audio|soundbar|receiver|forstærker|amplifier|homepod|audioaccessory|nest (mini|audio|hub)|"
                      r"google home|denver|bose|heos|denon|marantz|yamaha|musiccast|bluesound|b&o|beo\w+|harman|jbl|argon|pinell|tivoli)\b", re.I)


_CAMERA = re.compile(r"\b(camera|kamera|ipcam|ip-?cam|axis|hikvision|reolink|dahua|foscam|amcrest|onvif|NetworkVideoTransmitter|doorbell|ring)\b", re.I)
_ROUTER = re.compile(r"\b(router|InternetGatewayDevice|WANDevice|WANConnectionDevice|fritz!?box|unifi|ubiquiti|netgear|archer|zyxel|"
                     r"technicolor|sagemcom|orbi|eero|deco|mesh)\b", re.I)
_NAS = re.compile(r"\b(nas|synology|diskstation|qnap|truenas|freenas|unraid|wd ?my ?cloud|readynas)\b", re.I)
_CONSOLE = re.compile(r"\b(playstation|ps[345]|xbox|nintendo|switch console)\b", re.I)
_TABLET = re.compile(r"\b(ipad|galaxy ?tab|tablet|kindle|fire ?hd)\b", re.I)
_PHONE = re.compile(r"\b(iphone|android|galaxy|pixel|oneplus|xiaomi|redmi|huawei|oppo|motorola|nokia|phone|telefon)\b", re.I)
_COMPUTER = re.compile(r"\b(macbook\w*|imac\w*|mac ?mini|macmini|mac ?studio|mac ?pro|desktop-\w+|laptop-\w+|windows|ubuntu|debian|"
                       r"raspberrypi|raspberry|thinkpad|workstation|pc)\b", re.I)


def os_guess(d: dict) -> str:
    """Styresystem, kun når det fremgår tydeligt af navn/model/tjenester (ellers tomt)."""
    text = " ".join(str(d.get(k) or "") for k in ("name", "model", "hostname", "brand"))
    p = set(d.get("protocols") or [])
    for rx, os_ in ((r"ipad", "iPadOS"), (r"iphone", "iOS"), (r"macbook|imac|mac ?mini|macmini|mac ?studio|mac ?pro|macos", "macOS"),
                    (r"desktop-|laptop-|windows", "Windows"), (r"android|galaxy|pixel|oneplus|xiaomi", "Android"),
                    (r"webos", "webOS"), (r"tizen", "Tizen"), (r"raspberry|ubuntu|debian|linux", "Linux")):
        if re.search(rx, text, re.I):
            return os_
    if "apple" in p and "deviceinfo" in p:
        return "macOS"
    return ""


def is_random_mac(mac: str) -> bool:
    """Telefoner bruger tilfældige ('lokalt administrerede') MAC-adresser pr. netværk – de er ikke en fast identitet."""
    try:
        return bool(int(str(mac).split(":")[0], 16) & 0x02)
    except (ValueError, IndexError):
        return False


def stable_id(d: dict) -> str:
    """Fast identitet på tværs af IP-skift. Bedste kilde først; IP bruges kun som sidste udvej."""
    if d.get("ha_entity"):
        return "ha:" + d["ha_entity"]
    udn = str(d.get("udn") or (d.get("key") if str(d.get("key", "")).lower().startswith("uuid:") else "") or "").strip()
    if udn:
        return "udn:" + udn.lower().removeprefix("uuid:")[:80]
    if d.get("cast_id"):
        return "cast:" + str(d["cast_id"]).lower()
    mac = str(d.get("mac") or "")
    if mac and not is_random_mac(mac):
        return "mac:" + mac.lower()
    if d.get("key") and "._" in str(d["key"]):
        return "mdns:" + str(d["key"]).lower()[:100]
    if d.get("hostname"):
        return "host:" + str(d["hostname"]).lower()[:100]
    return "ip:" + str(d.get("ip") or "")


def confidence(d: dict) -> float:
    """Hvor sikkert er det, at vi ved, hvad enheden er (0–1)? Ærligt: kun ARP = lav."""
    score = 0.15
    if d.get("ha_entity"):
        return 0.95
    if d.get("udn") or d.get("cast_id"):
        score += 0.35
    if d.get("model"):
        score += 0.2
    if d.get("brand"):
        score += 0.1
    if d.get("protocols"):
        score += 0.1
    if d.get("hostname"):
        score += 0.05
    if d.get("kind", "other") != "other":
        score += 0.05
    return round(min(score, 0.95), 2)


def classify(d: dict) -> str:
    """Hvad er det for en enhed? Ud fra protokoller, UPnP-type, mærke og model."""
    p = set(d.get("protocols") or [])
    text = " ".join(str(d.get(k) or "") for k in ("name", "brand", "model")) + " " + " ".join(d.get("types") or [])
    if "homeassistant" in p:
        return "hub"
    if "homeconnect" in p:
        return "appliance"
    if _TV.search(text) or "androidtv" in p or p & {"samsung", "lg"}:
        return "tv"
    if _SPEAKER.search(text) or "sonos" in p:
        return "speaker"
    if _APPLIANCE.search(text):
        return "appliance"
    if "MediaRenderer" in text:
        return "speaker" if "dlna" in p else "other"
    if p & {"cast", "spotify"}:
        return "speaker"
    if "printer" in p or "Printer" in text:
        return "printer"
    if "hue" in p:
        return "light"
    if "airplay" in p:
        return "computer" if re.search(r"mac|imac", text, re.I) else "speaker"
    if "rtsp" in p or "camera" in p or _CAMERA.search(text):
        return "camera"
    if _ROUTER.search(text):
        return "router"
    if _NAS.search(text):
        return "nas"
    if _CONSOLE.search(text):
        return "console"
    if _TABLET.search(text):
        return "tablet"
    if _PHONE.search(text):
        return "phone"
    if _COMPUTER.search(text) or p & {"workstation", "ssh"} or ("apple" in p and "deviceinfo" in p):
        return "computer"
    if p & {"smb", "afp"}:
        return "nas" if not re.search(r"mac|imac|windows|desktop|laptop", text, re.I) else "computer"
    if p & {"homekit", "matter"}:
        return "smart"
    if "firetv" in p:
        return "tv"
    return "other"


def abilities(d: dict) -> list[str]:
    """Hvad kan Jarvis gøre med enheden (bruges til knapperne i appen)."""
    p, can = set(d.get("protocols") or []), []
    if p & {"cast", "dlna"}:
        can += ["play_url", "play", "pause", "stop", "volume", "mute"]
    if "lg" in p:
        can += ["play", "pause", "stop", "volume", "mute", "off", "key", "play_url"]
    if "samsung" in p:
        can += ["volume_step", "mute", "off", "key", "play", "pause", "play_url"]
    if "cast" in p or "dlna" in p or "lg" in p:
        can.append("status")
    if d.get("mac") and not is_random_mac(d["mac"]) and d.get("kind") in (None, "tv", "computer", "nas", "console", "other"):
        can.append("on")
    if "airplay" in p:
        can.append("mirror")
    if p & {"homeconnect", "homekit", "matter", "hue"} or d.get("kind") == "appliance":
        can.append("via_ha")
    seen, out = set(), []
    for c in can:
        if c not in seen:
            seen.add(c)
            out.append(c)
    return out


def merge(found: list[dict]) -> list[dict]:
    """Samme adresse = samme enhed. Bedste navn vinder; protokoller, tjenester og porte lægges sammen."""
    by_ip: dict[str, dict] = {}
    for f in found:
        ip = f.get("ip") or ""
        if not is_lan(ip):
            continue
        d = by_ip.setdefault(ip, {"ip": ip, "name": "", "brand": "", "model": "", "protocols": [], "services": {}, "ports": {},
                                  "types": [], "key": ""})
        for k in ("brand", "model", "mac", "hostname", "cast_id", "udn"):
            if f.get(k) and not d.get(k):
                d[k] = f[k]
        name = (f.get("name") or "").strip()
        generic = re.fullmatch(r"[0-9a-f:\-]{12,}|\[?[A-Z]{2,}\]?[\w\-]*\d{4,}.*", d["name"] or "", re.I)
        if name and (not d["name"] or (generic and len(name) > 2)):
            d["name"] = name
        d["key"] = d["key"] or f.get("udn") or f.get("key") or ""
        d["protocols"] += [p for p in f.get("protocols") or [] if p not in d["protocols"]]
        d["services"].update(f.get("services") or {})
        d["ports"].update(f.get("ports") or {})
        d["types"] += [t for t in f.get("types") or [] if t not in d["types"]]
    out = []
    for d in by_ip.values():
        brand = d["brand"].lower()
        if "samsung" in brand and re.search(r"tv|RemoteControlReceiver|dial", " ".join(d["types"]) + d["model"], re.I):
            d["protocols"].append("samsung") if "samsung" not in d["protocols"] else None
        if ("lg" in brand.split() or "lge" in brand or "lg electronics" in brand) and re.search(r"tv|webos|MediaRenderer", " ".join(d["types"]) + d["model"] + d["name"], re.I):
            d["protocols"].append("lg") if "lg" not in d["protocols"] else None
        if "sonos" in brand and "sonos" not in d["protocols"]:
            d["protocols"].append("sonos")
        d["name"] = d["name"] or d["model"] or d["ip"]
        d["id"] = dev_id(d["key"] or d["ip"])
        d["kind"] = classify(d)
        d["can"] = abilities(d)
        d["stable_id"] = stable_id(d)
        d["os"] = os_guess(d)
        d["confidence"] = confidence(d)
        out.append(d)
    order = {"tv": 0, "speaker": 1, "appliance": 2, "hub": 3, "light": 4, "smart": 5, "printer": 6, "computer": 7, "other": 8}
    return sorted(out, key=lambda x: (order.get(x["kind"], 9), x["name"].lower()))


def brief(d: dict) -> dict:
    """Det appen får at se (ingen styre-adresser eller nøgler)."""
    how = ""
    if "via_ha" in d.get("can", []):
        how = "Styres gennem Home Assistant med producentens konto (ingen åben styring direkte på netværket)."
    elif not [c for c in d.get("can", []) if c != "via_ha"]:
        how = "Fundet, men den tilbyder ingen åben styring på netværket."
    return {"id": d["id"], "name": d["name"], "kind": d["kind"], "kind_label": KIND_LABEL.get(d["kind"], "Enhed"),
            "brand": d.get("brand", ""), "model": d.get("model", ""), "ip": d.get("ip", ""), "protocols": d.get("protocols", []),
            "can": d.get("can", []), "stable_id": d.get("stable_id") or stable_id(d), "mac": d.get("mac", ""),
            "hostname": d.get("hostname", ""), "os": d.get("os", ""), "confidence": d.get("confidence", confidence(d)),
            "state": d.get("state", ""), "services": sorted(set(d.get("protocols", [])) | set((d.get("services") or {}).keys()))[:20],
            **({"how": how} if how else {})}


def find_device(devices: list[dict], want: str) -> dict:
    """Find en enhed på id, adresse eller navn ("stue-tv", "tv", "sonos køkken")."""
    w = str(want or "").strip().lower()
    if not devices:
        raise NetError("Jeg kender ingen enheder endnu – søg efter enheder først")
    if not w:
        raise NetError("Hvilken enhed? " + ", ".join(d["name"] for d in devices[:12]))
    for d in devices:
        if w in (d["id"], d.get("ip", ""), str(d.get("stable_id", "")).lower()) or w == d["name"].lower():
            return d
    hits = [d for d in devices if w in d["name"].lower() or d["name"].lower() in w]
    if not hits:
        words = [x for x in re.split(r"[\s\-_']+", w) if len(x) > 1]
        kind = {"tv": "tv", "fjernsyn": "tv", "fjernsynet": "tv", "tv'et": "tv", "radio": "speaker", "radioen": "speaker",
                "højttaler": "speaker", "højttaleren": "speaker", "ovn": "appliance", "ovnen": "appliance"}
        hits = [d for d in devices if any(x in f"{d['name']} {d.get('brand', '')} {d.get('model', '')}".lower() for x in words)]
        if not hits:
            kinds = {kind[x] for x in words if x in kind}
            hits = [d for d in devices if d["kind"] in kinds]
    if len(hits) == 1:
        return hits[0]
    if not hits:
        raise NetError(f"Fandt ingen enhed, der hedder “{want}”. Jeg kender: " + ", ".join(d["name"] for d in devices[:12]))
    usable = [d for d in hits if [c for c in d.get("can", []) if c != "via_ha"]]
    if len(usable) == 1:
        return usable[0]
    raise NetError("Flere enheder passer: " + ", ".join(d["name"] for d in hits[:8]) + ". Hvilken?")


# ---------------------------------------------------------------------- Wake-on-LAN
def wol_packet(mac: str) -> bytes:
    raw = re.sub(r"[^0-9a-fA-F]", "", mac)
    if len(raw) != 12:
        raise NetError("Ugyldig MAC-adresse")
    return b"\xff" * 6 + bytes.fromhex(raw) * 16


def parse_arp(text: str) -> dict[str, str]:
    """`arp -a` (Mac/Linux/Windows) → {ip: mac}."""
    out = {}
    for line in text.splitlines():
        ip = re.search(r"\(?(\d{1,3}(?:\.\d{1,3}){3})\)?", line)
        mac = re.search(r"(?<![0-9a-fA-F])([0-9a-fA-F]{1,2}(?:[:\-][0-9a-fA-F]{1,2}){5})(?![0-9a-fA-F])", line)
        if ip and mac:
            parts = re.split(r"[:\-]", mac.group(1))
            m = ":".join(p.zfill(2).lower() for p in parts)
            if m not in ("ff:ff:ff:ff:ff:ff", "00:00:00:00:00:00"):
                out[ip.group(1)] = m
    return out


# ---------------------------------------------------------------------- WebSocket (lille klient)
def ws_frame(payload: bytes, opcode: int = 1, mask: bytes | None = None) -> bytes:
    mask = mask or os.urandom(4)
    n = len(payload)
    head = bytes([0x80 | opcode])
    if n < 126:
        head += bytes([0x80 | n])
    elif n < 65536:
        head += bytes([0x80 | 126]) + struct.pack(">H", n)
    else:
        head += bytes([0x80 | 127]) + struct.pack(">Q", n)
    return head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload))


def ws_parse(buf: bytes):
    """(opcode, data, brugte bytes) eller None, hvis rammen ikke er komplet endnu."""
    if len(buf) < 2:
        return None
    op, n, off = buf[0] & 0x0F, buf[1] & 0x7F, 2
    masked = bool(buf[1] & 0x80)
    if n == 126:
        if len(buf) < 4:
            return None
        n, off = struct.unpack(">H", buf[2:4])[0], 4
    elif n == 127:
        if len(buf) < 10:
            return None
        n, off = struct.unpack(">Q", buf[2:10])[0], 10
    if n > 2_000_000:
        raise NetError("For stort svar fra enheden")
    mask = b""
    if masked:
        mask, off = buf[off:off + 4], off + 4
    if len(buf) < off + n:
        return None
    data = buf[off:off + n]
    if masked:
        data = bytes(b ^ mask[i % 4] for i, b in enumerate(data))
    return op, data, off + n


def _lan_tls() -> ssl.SSLContext:
    """TV og Chromecast bruger deres eget (selvsignerede) certifikat. Bruges KUN mod adresser på hjemmenetværket."""
    c = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    c.check_hostname = False
    c.verify_mode = ssl.CERT_NONE
    return c


def _connect(ip: str, port: int, tls: bool, timeout: float):
    if not is_lan(ip):
        raise NetError("Jarvis taler kun med enheder på dit eget netværk")
    s = socket.create_connection((ip, port), timeout=timeout)
    if tls:
        s = _lan_tls().wrap_socket(s, server_hostname=ip)
    s.settimeout(timeout)
    return s


class WS:
    def __init__(self, url: str, timeout: float = 8):
        u = urllib.parse.urlsplit(url)
        tls, port = u.scheme == "wss", u.port or (443 if u.scheme == "wss" else 80)
        self.sock, self.buf = _connect(u.hostname or "", port, tls, timeout), b""
        key = base64.b64encode(os.urandom(16)).decode()
        path = (u.path or "/") + (f"?{u.query}" if u.query else "")
        self.sock.sendall((f"GET {path} HTTP/1.1\r\nHost: {u.hostname}:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                           f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        while b"\r\n\r\n" not in self.buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise NetError("Enheden lukkede forbindelsen")
            self.buf += chunk
        head, _, self.buf = self.buf.partition(b"\r\n\r\n")
        if b" 101" not in head.split(b"\r\n")[0]:
            raise NetError("Enheden afviste forbindelsen")

    def send(self, text: str) -> None:
        self.sock.sendall(ws_frame(text.encode()))

    def recv(self, timeout: float | None = None) -> str:
        if timeout is not None:
            self.sock.settimeout(timeout)
        parts = b""
        while True:
            f = ws_parse(self.buf)
            if f is None:
                chunk = self.sock.recv(65536)
                if not chunk:
                    raise NetError("Enheden lukkede forbindelsen")
                self.buf += chunk
                continue
            op, data, used = f
            self.buf = self.buf[used:]
            if op == 9:
                self.sock.sendall(ws_frame(data, 10))
            elif op == 8:
                raise NetError("Enheden lukkede forbindelsen")
            elif op in (0, 1, 2):
                parts += data
                return parts.decode("utf-8", "replace")

    def close(self) -> None:
        try:
            self.sock.sendall(ws_frame(b"", 8))
        except OSError:
            pass
        try:
            self.sock.close()
        except OSError:
            pass


# ---------------------------------------------------------------------- Google Cast (protobuf i hånden)
def _varint(n: int) -> bytes:
    out = b""
    while True:
        b, n = n & 0x7F, n >> 7
        out += bytes([b | (0x80 if n else 0)])
        if not n:
            return out


def _pb_str(num: int, s: str) -> bytes:
    raw = s.encode()
    return _varint((num << 3) | 2) + _varint(len(raw)) + raw


def cast_encode(namespace: str, payload: dict, dest: str = "receiver-0", src: str = "sender-0") -> bytes:
    """CastMessage med 4 bytes længde foran."""
    body = (_varint(1 << 3) + _varint(0) + _pb_str(2, src) + _pb_str(3, dest) + _pb_str(4, namespace)
            + _varint(5 << 3) + _varint(0) + _pb_str(6, json.dumps(payload, separators=(",", ":"))))
    return struct.pack(">I", len(body)) + body


def cast_decode(body: bytes) -> dict:
    out, off = {}, 0
    names = {2: "source", 3: "destination", 4: "namespace", 6: "payload"}

    def rd(o):
        v = shift = 0
        while True:
            b = body[o]
            o += 1
            v |= (b & 0x7F) << shift
            shift += 7
            if not b & 0x80:
                return v, o
    try:
        while off < len(body):
            tag, off = rd(off)
            num, wt = tag >> 3, tag & 7
            if wt == 0:
                _, off = rd(off)
            elif wt == 2:
                ln, off = rd(off)
                if num in names:
                    out[names[num]] = body[off:off + ln].decode("utf-8", "replace")
                off += ln
            else:
                break
    except IndexError:
        pass
    try:
        out["payload"] = json.loads(out.get("payload") or "{}")
    except ValueError:
        out["payload"] = {}
    return out


NS_CONN = "urn:x-cast:com.google.cast.tp.connection"
NS_BEAT = "urn:x-cast:com.google.cast.tp.heartbeat"
NS_RECV = "urn:x-cast:com.google.cast.receiver"
NS_MEDIA = "urn:x-cast:com.google.cast.media"
CAST_PLAYER = "CC1AD845"            # Googles standard-medieafspiller
CAST_PAGE = "84912283"              # DashCast: åben Cast-app, der viser en hjemmeside på fjernsynet (samme som pychromecast bruger)
NS_PAGE = "urn:x-cast:com.madmod.dashcast"


def mime_of(url: str, radio: bool = False) -> str:
    path = urllib.parse.urlsplit(url).path.lower()
    for ext, m in ((".m3u8", "application/x-mpegURL"), (".mpd", "application/dash+xml"), (".mp4", "video/mp4"), (".m4v", "video/mp4"),
                   (".webm", "video/webm"), (".mp3", "audio/mpeg"), (".aac", "audio/aac"), (".m4a", "audio/mp4"), (".ogg", "audio/ogg"),
                   (".flac", "audio/flac"), (".wav", "audio/wav"), (".jpg", "image/jpeg"), (".jpeg", "image/jpeg"), (".png", "image/png")):
        if path.endswith(ext):
            return m
    return "audio/mpeg" if radio else "video/mp4"


def is_page(url: str) -> bool:
    """Er adressen en hjemmeside (der skal vises i en browser på fjernsynet) og ikke en lyd- eller videofil?"""
    path = urllib.parse.urlsplit(url).path.lower()
    return path.endswith((".html", ".htm", "/")) or path == ""


class Cast:
    def __init__(self, ip: str, port: int = 8009, timeout: float = 8):
        self.sock, self.rid, self.linked = _connect(ip, port, True, timeout), 0, set()
        self._send(NS_CONN, {"type": "CONNECT"})

    def _send(self, ns: str, msg: dict, dest: str = "receiver-0") -> None:
        self.sock.sendall(cast_encode(ns, msg, dest))

    def _read(self) -> dict:
        def exact(n):
            b = b""
            while len(b) < n:
                c = self.sock.recv(n - len(b))
                if not c:
                    raise NetError("Enheden lukkede forbindelsen")
                b += c
            return b
        n = struct.unpack(">I", exact(4))[0]
        if n > 1_000_000:
            raise NetError("For stort svar fra enheden")
        return cast_decode(exact(n))

    def ask(self, ns: str, msg: dict, dest: str = "receiver-0", want: tuple = ()) -> dict:
        if dest != "receiver-0" and dest not in self.linked:
            self._send(NS_CONN, {"type": "CONNECT"}, dest)
            self.linked.add(dest)
        self.rid += 1
        self._send(ns, {**msg, "requestId": self.rid}, dest)
        end = time.monotonic() + 10
        while time.monotonic() < end:
            m = self._read()
            p = m.get("payload", {})
            if p.get("type") == "PING":
                self._send(NS_BEAT, {"type": "PONG"})
                continue
            if p.get("type") in ("LOAD_FAILED", "INVALID_REQUEST", "LAUNCH_ERROR", "LOAD_CANCELLED"):
                raise NetError(f"Enheden sagde nej ({p.get('type')}{': ' + str(p.get('reason')) if p.get('reason') else ''})")
            if p.get("requestId") == self.rid and (not want or p.get("type") in want):
                return p
        raise NetError("Enheden svarede ikke")

    def status(self) -> dict:
        return self.ask(NS_RECV, {"type": "GET_STATUS"}).get("status", {})

    def app(self, launch: bool = False) -> dict | None:
        apps = self.status().get("applications") or []
        a = next((x for x in apps if x.get("transportId") and not x.get("isIdleScreen")), None)
        if launch and (a is None or a.get("appId") != CAST_PLAYER):
            st = self.ask(NS_RECV, {"type": "LAUNCH", "appId": CAST_PLAYER}, want=("RECEIVER_STATUS",)).get("status", {})
            a = next((x for x in st.get("applications") or [] if x.get("appId") == CAST_PLAYER), None)
            if a is None:
                raise NetError("Kunne ikke starte afspilleren på enheden")
        return a

    def page(self, url: str) -> None:
        """Vis en hjemmeside på hele skærmen (Chromecast har ingen browser, man selv kan åbne)."""
        st = self.ask(NS_RECV, {"type": "LAUNCH", "appId": CAST_PAGE}, want=("RECEIVER_STATUS",)).get("status", {})
        a = next((x for x in st.get("applications") or [] if x.get("appId") == CAST_PAGE and x.get("transportId")), None)
        if a is None:
            raise NetError("Kunne ikke starte sidevisningen på enheden")
        self._send(NS_CONN, {"type": "CONNECT"}, a["transportId"])
        self.linked.add(a["transportId"])
        time.sleep(1.5)                                  # appen skal nå at lytte, før adressen sendes
        self._send(NS_PAGE, {"url": url, "force": True}, a["transportId"])      # force: gå helt over til siden (den må ikke ligge i en ramme)
        time.sleep(0.5)

    def media_session(self, a: dict) -> int | None:
        st = self.ask(NS_MEDIA, {"type": "GET_STATUS"}, a["transportId"]).get("status") or []
        return st[0].get("mediaSessionId") if st else None

    def close(self) -> None:
        try:
            self.sock.close()
        except OSError:
            pass


# ---------------------------------------------------------------------- DLNA / UPnP (SOAP)
def soap_body(service_type: str, action: str, args: dict) -> bytes:
    inner = "".join(f"<{k}>{xml_escape(str(v))}</{k}>" for k, v in args.items())
    return (f'<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
            f's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:{action} xmlns:u="{service_type}">{inner}'
            f"</u:{action}></s:Body></s:Envelope>").encode()


def soap_values(xml_text: str) -> dict:
    try:
        root = ET.fromstring(xml_text[:MAX_XML])
    except ET.ParseError:
        return {}
    return {_local(el.tag): (el.text or "").strip() for el in root.iter() if not list(el) and (el.text or "").strip()}


def didl(url: str, title: str, mime: str) -> str:
    cls = "object.item.audioItem.audioBroadcast" if mime.startswith("audio") else \
        "object.item.imageItem.photo" if mime.startswith("image") else "object.item.videoItem"
    return ('<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" '
            'xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/"><item id="1" parentID="0" restricted="1">'
            f"<dc:title>{xml_escape(title or 'Jarvis')}</dc:title><upnp:class>{cls}</upnp:class>"
            f'<res protocolInfo="http-get:*:{mime}:*">{xml_escape(url)}</res></item></DIDL-Lite>')


def sonos_uri(url: str, mime: str) -> str:
    """Sonos vil have netradio som x-rincon-mp3radio://"""
    return re.sub(r"^https?://", "x-rincon-mp3radio://", url) if mime.startswith("audio") and not url.lower().endswith((".m3u8",)) else url


def _soap(svc: dict, action: str, args: dict, timeout: float = 8) -> dict:
    url = svc["url"]
    if not is_lan(host_of(url)):
        raise NetError("Jarvis taler kun med enheder på dit eget netværk")
    req = urllib.request.Request(url, data=soap_body(svc["type"], action, args), method="POST", headers={
        "Content-Type": 'text/xml; charset="utf-8"', "SOAPACTION": f'"{svc["type"]}#{action}"'})
    try:
        with _opener().open(req, timeout=timeout) as r:
            return soap_values(r.read(MAX_XML).decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        detail = soap_values(e.read(MAX_XML).decode("utf-8", "replace")).get("errorDescription", "")
        raise NetError(f"Enheden afviste {action} ({e.code}{' ' + detail if detail else ''})") from None
    except OSError as e:
        raise NetError(f"Kan ikke nå enheden: {e}") from None


def _opener():
    """Ingen proxy og ingen omdirigering – vi taler kun direkte med enheden."""
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect)


# ====================================================================== lager (seneste søgning + godkendelser fra TV)
def _store_path():
    from jarvis_mac.config import HOME
    return HOME / "net.json"


def load_store() -> dict:
    try:
        d = json.loads(_store_path().read_text())
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def save_store(store: dict) -> None:
    p = _store_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(store, ensure_ascii=False))
    os.chmod(tmp, 0o600)
    tmp.replace(p)


# ====================================================================== søgning
def _listen(sock: socket.socket, seconds: float) -> list[tuple[bytes, str]]:
    out, end = [], time.monotonic() + seconds
    while True:
        left = end - time.monotonic()
        if left <= 0 or len(out) > 600:
            return out
        sock.settimeout(left)
        try:
            data, addr = sock.recvfrom(9000)
            out.append((data, addr[0]))
        except socket.timeout:
            return out
        except OSError:
            return out


def _udp() -> socket.socket:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 2)
    return s


def scan_ssdp(seconds: float = 3.0) -> list[dict]:
    with _udp() as s:
        for st in ("ssdp:all", "urn:schemas-upnp-org:device:MediaRenderer:1", "urn:dial-multiscreen-org:service:dial:1",
                   "urn:lge-com:service:webos-second-screen:1"):
            try:
                s.sendto(ssdp_request(st), SSDP_ADDR)
            except OSError:
                pass
        raw = _listen(s, seconds)
    locs, extra = {}, {}
    for data, src in raw:
        h = parse_ssdp(data)
        loc = h.get("location", "")
        if "webos-second-screen" in h.get("st", ""):
            extra.setdefault(src, set()).add("lg")
        if loc.startswith("http://") and is_lan(host_of(loc)):
            locs.setdefault(loc, src)

    def fetch(loc):
        try:
            with _opener().open(urllib.request.Request(loc, headers={"User-Agent": "Jarvis/1.0 UPnP/1.1"}), timeout=2.5) as r:
                d = parse_description(r.read(MAX_XML).decode("utf-8", "replace"), loc)
        except (OSError, ValueError):
            return None
        if not d:
            return None
        d["ip"] = host_of(loc)
        d["protocols"] = ["dlna"] if "AVTransport" in d["services"] or "RenderingControl" in d["services"] else []
        return d
    with ThreadPoolExecutor(max_workers=12) as ex:
        found = [d for d in ex.map(fetch, list(locs)[:60]) if d]
    for ip, protos in extra.items():
        found.append({"ip": ip, "protocols": sorted(protos)})
    return found


def scan_mdns(seconds: float = 3.0) -> list[dict]:
    with _udp() as s:
        q = dns_query(list(SERVICES))
        for _ in range(2):
            try:
                s.sendto(q, MDNS_ADDR)
            except OSError:
                pass
            time.sleep(0.15)
        raw = _listen(s, seconds)
    return mdns_devices([(src, parse_dns(data)) for data, src in raw])


def parse_proc_arp(text: str) -> dict[str, str]:
    """Linux /proc/net/arp → {ip: mac} (findes også på Raspberry Pi uden 'arp'-kommandoen)."""
    out = {}
    for line in text.splitlines()[1:]:
        parts = line.split()
        if len(parts) >= 4 and parts[2] != "0x0" and re.fullmatch(r"([0-9a-f]{2}:){5}[0-9a-f]{2}", parts[3].lower()):
            if parts[3].lower() not in ("00:00:00:00:00:00", "ff:ff:ff:ff:ff:ff"):
                out[parts[0]] = parts[3].lower()
    return out


def arp_table(run=None) -> dict[str, str]:
    import subprocess
    try:
        p = (run or subprocess.run)(["arp", "-a"], capture_output=True, text=True, timeout=6)
        got = parse_arp(p.stdout or "")
        if got:
            return got
    except (OSError, subprocess.SubprocessError):
        pass
    try:
        with open("/proc/net/arp") as f:
            return parse_proc_arp(f.read())
    except OSError:
        return {}


def local_network() -> dict:
    """Denne computers adresse og /24-netværk. Sender ingen pakker (UDP 'connect' vælger kun en rute)."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s_:
            s_.connect(("192.0.2.1", 9))          # TEST-NET-1: bruges kun til at finde den lokale adresse
            ip = s_.getsockname()[0]
    except OSError:
        return {}
    if not is_lan(ip):
        return {}
    net_ = ipaddress.ip_network(f"{ip}/24", strict=False)
    return {"ip": ip, "cidr": str(net_)}


def parse_nmap_grep(text: str) -> list[dict]:
    """`nmap -sn -oG -` → [{ip, hostname}] for værter, der svarede."""
    out = []
    for line in text.splitlines():
        m = re.match(r"Host:\s+(\d{1,3}(?:\.\d{1,3}){3})\s+\(([^)]*)\)\s+Status:\s+Up", line)
        if m and is_lan(m.group(1)):
            out.append({"ip": m.group(1), "hostname": m.group(2).strip()})
    return out


def nmap_sweep(cidr: str, run=None) -> list[dict]:
    """Valgfri ping-søgning med nmap – KUN på dette lokale /24-netværk, kun 'er du der?' (ingen port- eller login-forsøg)."""
    import shutil
    import subprocess
    try:
        net_ = ipaddress.ip_network(cidr, strict=False)
    except ValueError:
        return []
    if not net_.is_private or net_.prefixlen < 24 or not (run or shutil.which("nmap")):
        return []
    try:
        p = (run or subprocess.run)(["nmap", "-sn", "-n", "--max-retries", "1", "-T3", "-oG", "-", str(net_)],
                                    capture_output=True, text=True, timeout=60)
        return parse_nmap_grep(p.stdout or "")
    except (OSError, subprocess.SubprocessError):
        return []


def resolve_hostnames(ips: list[str], timeout: float = 2.0, lookup=None) -> dict[str, str]:
    """Omvendt DNS-opslag (routerens navne på enhederne). Tidsgrænse for det hele – hænger aldrig."""
    from concurrent.futures import wait as _wait
    lookup = lookup or (lambda ip: socket.gethostbyaddr(ip)[0])
    ips = [ip for ip in dict.fromkeys(ips) if is_lan(ip)][:64]
    if not ips:
        return {}
    out = {}
    ex = ThreadPoolExecutor(max_workers=min(16, len(ips)))
    futs = {ex.submit(lookup, ip): ip for ip in ips}
    done, _ = _wait(futs, timeout=timeout)
    for f in done:
        try:
            name = str(f.result() or "")
        except Exception:  # noqa: BLE001 – intet navn er helt normalt
            continue
        if name and not re.fullmatch(r"[\d.]+", name):
            out[futs[f]] = name[:120]
    ex.shutdown(wait=False, cancel_futures=True)
    return out


def host_only(ip: str, mac: str = "", hostname: str = "") -> dict:
    """En vært, der kun svarede på ARP/ping: vi ved, den er der, men ikke hvad den kan."""
    d = {"ip": ip, "name": (hostname.split(".")[0] if hostname else "") or ip, "brand": "", "model": "", "protocols": [],
         "services": {}, "ports": {}, "types": [], "key": "", "mac": mac, "hostname": hostname}
    d["id"] = dev_id(("mac:" + mac) if mac and not is_random_mac(mac) else "ip:" + ip)
    d["kind"] = classify(d)
    d["can"] = abilities(d)
    d["stable_id"] = stable_id(d)
    d["os"] = os_guess(d)
    d["confidence"] = confidence(d)
    return d


# ---------------------------------------------------------------------- Home Assistant-entiteter som enheder
HA_KIND = {"light": "light", "switch": "plug", "fan": "plug", "input_boolean": "plug", "media_player": "speaker", "climate": "thermostat",
           "sensor": "sensor", "binary_sensor": "sensor", "lock": "lock", "alarm_control_panel": "alarm", "camera": "camera",
           "cover": "cover", "vacuum": "appliance", "water_heater": "appliance"}
HA_CAN = {"light": ["on", "off", "set", "status"], "plug": ["on", "off", "status"], "thermostat": ["set", "on", "off", "status"],
          "sensor": ["status"], "lock": ["status"], "alarm": ["status"], "camera": ["snapshot", "status"], "cover": ["open", "close", "status"],
          "appliance": ["status"],
          "speaker": ["on", "off", "play", "pause", "stop", "next", "previous", "volume", "mute", "status"]}


def ha_entities(states: list, ha_ip: str = "", limit: int = 150) -> list[dict]:
    """Home Assistant-entiteter → enheder i registret. Låse og alarmer kan kun ses – aldrig låses op eller slås fra."""
    out = []
    for st in states or []:
        eid = str(st.get("entity_id", ""))
        dom = eid.split(".", 1)[0]
        kind = HA_KIND.get(dom)
        if not kind or not re.fullmatch(r"[a-z_]+\.[a-z0-9_]+", eid):
            continue
        attrs = st.get("attributes") or {}
        if dom in ("sensor", "binary_sensor") and not attrs.get("device_class"):
            continue                                 # kun "rigtige" sensorer (temperatur, bevægelse, dør …)
        if dom == "media_player" and re.search(r"tv|fjernsyn|bravia|webos|tizen", f"{eid} {attrs.get('friendly_name', '')}", re.I):
            kind = "tv"
        can = list(HA_CAN.get("speaker" if kind == "tv" else kind, ["status"]))
        unit = attrs.get("unit_of_measurement") or ""
        d = {"ip": ha_ip, "name": str(attrs.get("friendly_name") or eid)[:80], "brand": "", "model": dom, "protocols": ["homeassistant"],
             "services": {}, "ports": {}, "types": [], "key": "", "kind": kind, "can": can, "ha_entity": eid,
             "state": f"{st.get('state', '')}{(' ' + unit) if unit else ''}"[:60]}
        d["id"] = dev_id("ha:" + eid)
        d["stable_id"] = stable_id(d)
        d["os"] = ""
        d["confidence"] = confidence(d)
        out.append(d)
        if len(out) >= limit:
            break
    return out


def scan_ha(cfg: dict | None) -> list[dict]:
    """Hent entiteter fra brugerens egen Home Assistant (nøglen bliver på denne computer)."""
    cfg = cfg or {}
    url, token = str(cfg.get("ha_url") or "").rstrip("/"), str(cfg.get("ha_token") or "")
    if not url or not token:
        return []
    req = urllib.request.Request(url + "/api/states", headers={"Authorization": f"Bearer {token}"})
    try:
        with _opener().open(req, timeout=8) as r:
            states = json.loads(r.read(5_000_000) or b"[]")
    except (OSError, ValueError):
        return []
    host = host_of(url)
    try:
        ip = host if is_lan(host) else socket.gethostbyname(host)
    except OSError:
        ip = ""
    return ha_entities(states, ip if is_lan(ip) else "")


_SCAN_LOCK = _threading.Lock()


def scan(seconds: float = 4.0, *, ssdp=scan_ssdp, mdns=scan_mdns, arp=arp_table, cfg: dict | None = None,
         hosts=None, names=None, ha=None) -> list[dict]:
    """Find alt på netværket: SSDP + mDNS + ARP (+ nmap, hvis slået til) + Home Assistant-entiteter.
    Husker godkendelser (TV-nøgler) og MAC-adresser fra tidligere. Kun ét søg ad gangen."""
    seconds = max(2.0, min(float(seconds), 12.0))
    cfg = cfg or {}
    with _SCAN_LOCK:
        with ThreadPoolExecutor(max_workers=3) as ex:
            a, b = ex.submit(ssdp, seconds), ex.submit(mdns, seconds)
            h = ex.submit(hosts or (lambda: nmap_sweep(local_network().get("cidr", "")) if cfg.get("nmap") else []))
            found = a.result() + b.result()
            extra_hosts = h.result()
        macs = arp()
        for f in found:
            if macs.get(f.get("ip", "")):
                f["mac"] = macs[f["ip"]]
        devices = merge(found)
        seen_ips = {d["ip"] for d in devices}
        me = local_network().get("ip") if hosts is None else None
        host_names = {x["ip"]: x.get("hostname", "") for x in extra_hosts}
        for ip in list(macs) + list(host_names):
            if ip not in seen_ips and is_lan(ip) and ip != me and not ip.endswith(".255"):
                devices.append(host_only(ip, macs.get(ip, ""), host_names.get(ip, "")))
                seen_ips.add(ip)
        need = [d["ip"] for d in devices if not d.get("hostname")]
        for ip, name in (names or resolve_hostnames)(need).items():
            for d in devices:
                if d["ip"] == ip and not d.get("hostname"):
                    d["hostname"] = name
                    if d["name"] == ip:
                        d["name"] = name.split(".")[0]
                    d["kind"] = classify(d) if d["kind"] == "other" else d["kind"]
                    d["os"] = d.get("os") or os_guess(d)
                    d["stable_id"] = stable_id(d)
                    d["confidence"] = confidence(d)
        devices += (ha or scan_ha)(cfg)
        store = load_store()
        old = {d["id"]: d for d in store.get("devices", [])}
        for d in devices:
            if not d.get("mac") and old.get(d["id"], {}).get("mac"):       # slukket TV svarer ikke på ARP – husk adressen
                d["mac"] = old[d["id"]]["mac"]
                if "homeassistant" not in d.get("protocols", []):
                    d["can"] = abilities(d)
        store.update(devices=devices, ts=int(time.time()))
        save_store(store)
    order = {"tv": 0, "speaker": 1, "appliance": 2, "hub": 3, "light": 4, "plug": 5, "thermostat": 6, "cover": 7, "camera": 8,
             "sensor": 9, "lock": 10, "alarm": 11, "smart": 12, "printer": 13, "computer": 14, "nas": 15, "router": 16,
             "console": 17, "phone": 18, "tablet": 19, "other": 20}
    return sorted(devices, key=lambda x: (order.get(x["kind"], 21), x["name"].lower()))


# ====================================================================== styring
def _cast_do(d: dict, cmd: str, value) -> dict:
    c = Cast(d["ip"], int(d.get("ports", {}).get("cast") or 8009))
    try:
        if cmd in ("volume", "mute", "unmute", "volume_up", "volume_down"):
            if cmd in ("volume_up", "volume_down"):
                cur = float(c.status().get("volume", {}).get("level") or 0)
                value = round(max(0, min(1, cur + (0.06 if cmd == "volume_up" else -0.06))) * 100)
            vol = {"muted": cmd == "mute"} if cmd in ("mute", "unmute") else {"level": max(0, min(100, int(float(value)))) / 100}
            c.ask(NS_RECV, {"type": "SET_VOLUME", "volume": vol})
            return {"done": cmd, **({"volume": round(vol["level"] * 100)} if "level" in vol else {})}
        if cmd == "status":
            st = c.status()
            a = next((x for x in st.get("applications") or [] if not x.get("isIdleScreen")), None)
            return {"volume": round(float(st.get("volume", {}).get("level") or 0) * 100), "muted": bool(st.get("volume", {}).get("muted")),
                    "playing": (a or {}).get("displayName", ""), "text": (a or {}).get("statusText", "")}
        if cmd == "play_url" and value.get("page"):
            c.page(value["url"])
            return {"done": "play_url", "note": "Siden vises på fjernsynet"}
        if cmd == "play_url":
            a = c.app(launch=True)
            mime = value.get("mime") or mime_of(value["url"], value.get("radio"))
            c.ask(NS_MEDIA, {"type": "LOAD", "sessionId": a.get("sessionId"), "autoplay": True, "currentTime": 0, "media": {
                "contentId": value["url"], "contentType": mime, "streamType": "LIVE" if value.get("radio") else "BUFFERED",
                "metadata": {"metadataType": 0, "title": value.get("title") or "Jarvis"}}}, a["transportId"], want=("MEDIA_STATUS",))
            return {"done": "play_url"}
        a = c.app()
        if a is None:
            raise NetError("Der afspilles ikke noget på enheden lige nu")
        if cmd == "off":
            c.ask(NS_RECV, {"type": "STOP", "sessionId": a.get("sessionId")})
            return {"done": "stop", "note": "Appen på enheden er lukket (selve TV'et slukkes med TV'ets egen styring)"}
        ms = c.media_session(a)
        if ms is None:
            raise NetError("Der afspilles ikke noget på enheden lige nu")
        kind = {"play": "PLAY", "pause": "PAUSE", "stop": "STOP", "next": "QUEUE_NEXT", "previous": "QUEUE_PREV"}.get(cmd)
        if not kind:
            raise NetError("Det kan enheden ikke over Cast")
        c.ask(NS_MEDIA, {"type": kind, "mediaSessionId": ms}, a["transportId"])
        return {"done": cmd}
    finally:
        c.close()


def _dlna_do(d: dict, cmd: str, value) -> dict:
    av, rc = d.get("services", {}).get("AVTransport"), d.get("services", {}).get("RenderingControl")
    base = {"InstanceID": 0}
    if cmd in ("volume", "volume_up", "volume_down", "mute", "unmute", "status") and not rc and cmd != "status":
        raise NetError("Enheden har ingen lydstyring over DLNA")
    if cmd in ("volume_up", "volume_down"):
        cur = int(float(_soap(rc, "GetVolume", {**base, "Channel": "Master"}).get("CurrentVolume") or 0))
        cmd, value = "volume", cur + (5 if cmd == "volume_up" else -5)
    if cmd == "volume":
        v = max(0, min(100, int(float(value))))
        _soap(rc, "SetVolume", {**base, "Channel": "Master", "DesiredVolume": v})
        return {"done": "volume", "volume": v}
    if cmd in ("mute", "unmute"):
        _soap(rc, "SetMute", {**base, "Channel": "Master", "DesiredMute": 1 if cmd == "mute" else 0})
        return {"done": cmd}
    if cmd == "status":
        out = {}
        if rc:
            out["volume"] = int(float(_soap(rc, "GetVolume", {**base, "Channel": "Master"}).get("CurrentVolume") or 0))
        if av:
            out["state"] = _soap(av, "GetTransportInfo", base).get("CurrentTransportState", "")
        return out
    if not av:
        raise NetError("Enheden kan ikke afspille over DLNA")
    if cmd == "play_url" and value.get("page"):
        raise NetError("Enheden kan afspille lyd og video, men ikke vise en hjemmeside")
    if cmd == "play_url":
        mime = value.get("mime") or mime_of(value["url"], value.get("radio"))
        uri = sonos_uri(value["url"], mime) if "sonos" in d.get("protocols", []) else value["url"]
        try:
            _soap(av, "Stop", base)
        except NetError:
            pass
        _soap(av, "SetAVTransportURI", {**base, "CurrentURI": uri, "CurrentURIMetaData": didl(value["url"], value.get("title", ""), mime)})
        _soap(av, "Play", {**base, "Speed": 1})
        return {"done": "play_url"}
    act = {"play": "Play", "pause": "Pause", "stop": "Stop", "next": "Next", "previous": "Previous"}.get(cmd)
    if not act:
        raise NetError("Det kan enheden ikke over DLNA")
    _soap(av, act, {**base, **({"Speed": 1} if act == "Play" else {})})
    return {"done": cmd}


SAMSUNG_KEYS = {"volume_up": "KEY_VOLUP", "volume_down": "KEY_VOLDOWN", "mute": "KEY_MUTE", "unmute": "KEY_MUTE", "off": "KEY_POWER",
                "play": "KEY_PLAY", "pause": "KEY_PAUSE", "stop": "KEY_STOP", "next": "KEY_FF", "previous": "KEY_REWIND",
                "up": "KEY_UP", "down": "KEY_DOWN", "left": "KEY_LEFT", "right": "KEY_RIGHT", "ok": "KEY_ENTER", "back": "KEY_RETURN",
                "home": "KEY_HOME", "menu": "KEY_MENU", "exit": "KEY_EXIT", "channel_up": "KEY_CHUP", "channel_down": "KEY_CHDOWN",
                "source": "KEY_SOURCE", "info": "KEY_INFO"}


def _samsung_do(d: dict, cmd: str, value, store: dict) -> dict:
    page = cmd == "play_url"
    if page and not value.get("page"):
        raise NetError("Samsung-TV'et kan vise en hjemmeside, men ikke afspille en fil direkte")
    key = "" if page else SAMSUNG_KEYS.get(str(value).lower() if cmd == "key" else cmd)
    if not key and not page:
        raise NetError("Det kan Samsung-TV'et ikke over netværket" if cmd != "key" else f"Ukendt knap. Brug: {', '.join(KEYS)}")
    keys = store.setdefault("keys", {}).setdefault(d["id"], {})
    name = base64.b64encode(b"Jarvis").decode()
    url = f"wss://{d['ip']}:8002/api/v2/channels/samsung.remote.control?name={name}" + (f"&token={keys['samsung']}" if keys.get("samsung") else "")
    try:
        ws = WS(url, timeout=6)
    except OSError as e:
        raise NetError(f"TV'et svarer ikke (er det tændt?): {e}") from None
    try:
        first = json.loads(ws.recv(timeout=22) or "{}")
        if first.get("event") == "ms.channel.unauthorized":
            raise NetError("TV'et sagde nej. Vælg Tillad på TV'et, når det spørger om Jarvis – og prøv igen")
        if first.get("event") != "ms.channel.connect":
            raise NetError("TV'et svarede ikke som ventet")
        tok = (first.get("data") or {}).get("token")
        if tok and tok != keys.get("samsung"):
            keys["samsung"] = str(tok)
            save_store(store)
        if page:                                        # åbn TV'ets egen browser på adressen
            ws.send(json.dumps({"method": "ms.channel.emit", "params": {"event": "ed.apps.launch", "to": "host", "data": {
                "appId": "org.tizen.browser", "action_type": "NATIVE_LAUNCH", "metaTag": value["url"]}}}))
            time.sleep(0.4)
            return {"done": "play_url", "note": "Åbnet i TV'ets browser"}
        ws.send(json.dumps({"method": "ms.remote.control", "params": {"Cmd": "Click", "DataOfCmd": key, "Option": "false",
                                                                       "TypeOfRemote": "SendRemoteKey"}}))
        time.sleep(0.25)
        return {"done": cmd, "key": key}
    except socket.timeout:
        raise NetError("TV'et venter på dig: vælg Tillad på TV'et, når det spørger om Jarvis – og prøv igen") from None
    finally:
        ws.close()


LG_PERMS = ["LAUNCH", "LAUNCH_WEBAPP", "CONTROL_AUDIO", "CONTROL_DISPLAY", "CONTROL_INPUT_JOYSTICK", "CONTROL_INPUT_MEDIA_PLAYBACK",
            "CONTROL_INPUT_TV", "CONTROL_MOUSE_AND_KEYBOARD", "CONTROL_POWER", "READ_APP_STATUS", "READ_CURRENT_CHANNEL",
            "READ_INPUT_DEVICE_LIST", "READ_RUNNING_APPS", "READ_POWER_STATE", "WRITE_NOTIFICATION_TOAST"]
LG_URI = {"play": "ssap://media.controls/play", "pause": "ssap://media.controls/pause", "stop": "ssap://media.controls/stop",
          "next": "ssap://media.controls/fastForward", "previous": "ssap://media.controls/rewind",
          "volume_up": "ssap://audio/volumeUp", "volume_down": "ssap://audio/volumeDown", "off": "ssap://system/turnOff",
          "status": "ssap://audio/getVolume"}
LG_BUTTONS = {"up": "UP", "down": "DOWN", "left": "LEFT", "right": "RIGHT", "ok": "ENTER", "back": "BACK", "home": "HOME", "menu": "MENU",
              "exit": "EXIT", "channel_up": "CHANNELUP", "channel_down": "CHANNELDOWN", "info": "INFO"}


def lg_register(key: str = "") -> dict:
    return {"type": "register", "id": "reg0", "payload": {"forcePairing": False, "pairingType": "PROMPT",
                                                           **({"client-key": key} if key else {}),
                                                           "manifest": {"manifestVersion": 1, "permissions": LG_PERMS}}}


def _lg_do(d: dict, cmd: str, value, store: dict) -> dict:
    keys = store.setdefault("keys", {}).setdefault(d["id"], {})
    ws, last = None, None
    for url in (f"ws://{d['ip']}:3000", f"wss://{d['ip']}:3001"):
        try:
            ws = WS(url, timeout=5)
            break
        except (OSError, NetError) as e:
            last = e
    if ws is None:
        raise NetError(f"TV'et svarer ikke (er det tændt?): {last}")
    try:
        ws.send(json.dumps(lg_register(keys.get("lg", ""))))
        end = time.monotonic() + 22
        while True:
            if time.monotonic() > end:
                raise socket.timeout()
            m = json.loads(ws.recv(timeout=max(1, end - time.monotonic())) or "{}")
            if m.get("type") == "registered":
                ck = (m.get("payload") or {}).get("client-key")
                if ck and ck != keys.get("lg"):
                    keys["lg"] = str(ck)
                    save_store(store)
                break
            if m.get("type") == "error":
                raise NetError("TV'et sagde nej. Vælg Ja på TV'et, når det spørger om Jarvis – og prøv igen")

        def req(uri, payload=None):
            ws.send(json.dumps({"type": "request", "id": "r1", "uri": uri, "payload": payload or {}}))
            for _ in range(20):
                r = json.loads(ws.recv(timeout=8) or "{}")
                if r.get("id") == "r1":
                    if r.get("type") == "error":
                        raise NetError(f"TV'et afviste det: {r.get('error', '')}"[:200])
                    return r.get("payload") or {}
            raise NetError("TV'et svarede ikke")
        if cmd == "volume":
            v = max(0, min(100, int(float(value))))
            req("ssap://audio/setVolume", {"volume": v})
            return {"done": "volume", "volume": v}
        if cmd in ("mute", "unmute"):
            req("ssap://audio/setMute", {"mute": cmd == "mute"})
            return {"done": cmd}
        if cmd == "play_url":
            req("ssap://system.launcher/open", {"target": value["url"]})
            return {"done": "play_url", "note": "Åbnet i TV'ets browser"}
        if cmd == "key":
            btn = LG_BUTTONS.get(str(value).lower())
            if not btn:
                raise NetError(f"Ukendt knap. Brug: {', '.join(LG_BUTTONS)}")
            path = req("ssap://com.webos.service.networkinput/getPointerInputSocket").get("socketPath", "")
            if not path.startswith(("ws://", "wss://")) or host_of(path) != d["ip"]:
                raise NetError("TV'et gav ikke adgang til fjernbetjeningen")
            p = WS(path, timeout=5)
            try:
                p.send(f"type:button\nname:{btn}\n\n")
                time.sleep(0.15)
            finally:
                p.close()
            return {"done": "key", "key": btn}
        if cmd not in LG_URI:
            raise NetError("Det kan LG-TV'et ikke over netværket")
        r = req(LG_URI[cmd])
        return {"done": cmd, **({"volume": r.get("volume"), "muted": r.get("muted")} if cmd == "status" else {})}
    except socket.timeout:
        raise NetError("TV'et venter på dig: vælg Ja på TV'et, når det spørger om Jarvis – og prøv igen") from None
    finally:
        ws.close()


def wake(d: dict) -> dict:
    if not d.get("mac"):
        raise NetError("Jeg kender ikke enhedens netværksadresse endnu – søg efter enheder, mens den er tændt, så kan jeg tænde den næste gang")
    pkt = wol_packet(d["mac"])
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        for addr in ("255.255.255.255", re.sub(r"\.\d+$", ".255", d["ip"])):
            for port in (9, 7):
                try:
                    s.sendto(pkt, (addr, port))
                except OSError:
                    pass
    return {"done": "on", "note": "Tænd-signal sendt (kræver at 'tænd via netværk' er slået til på enheden)"}


# ---------------------------------------------------------------------- driver-register
class Driver:
    """Én måde at tale med en slags enhed på. Nye integrationer = ny Driver + en funktion."""

    def __init__(self, name, label, protocols, categories, actions, auth, run=None, notes=""):
        self.name, self.label, self.protocols, self.categories = name, label, tuple(protocols), tuple(categories)
        self.actions, self.auth, self.run, self.notes = tuple(actions), auth, run, notes

    def info(self) -> dict:
        return {"name": self.name, "label": self.label, "protocols": list(self.protocols), "categories": list(self.categories),
                "actions": list(self.actions), "auth": self.auth, "notes": self.notes}


MEDIA = ("play_url", "play", "pause", "stop", "next", "previous", "volume", "volume_up", "volume_down", "mute", "unmute", "status")
DRIVERS: dict[str, Driver] = {
    "cast": Driver("cast", "Google Cast", ["cast"], ["tv", "speaker"], MEDIA + ("off",), "ingen (åben på netværket)",
                   lambda d, c, v, st: _cast_do(d, c, v), "Chromecast, Google TV, Nest-højttalere"),
    "dlna": Driver("dlna", "DLNA/UPnP", ["dlna"], ["tv", "speaker"], MEDIA, "ingen (åben på netværket)",
                   lambda d, c, v, st: _dlna_do(d, c, v), "De fleste TV, netradioer, forstærkere og Sonos"),
    "samsung": Driver("samsung", "Samsung TV-fjernbetjening", ["samsung"], ["tv"],
                      ("off", "volume_up", "volume_down", "mute", "unmute", "play", "pause", "stop", "next", "previous", "key", "play_url"),
                      "TV'et spørger én gang – du trykker Tillad", lambda d, c, v, st: _samsung_do(d, c, v, st), "Tizen-TV fra 2016 og nyere"),
    "lg": Driver("lg", "LG webOS", ["lg"], ["tv"], ("off", "volume", "volume_up", "volume_down", "mute", "unmute", "play", "pause",
                                                   "stop", "next", "previous", "key", "play_url", "status"),
                 "TV'et spørger én gang – du trykker Ja", lambda d, c, v, st: _lg_do(d, c, v, st), "webOS-TV"),
    "wol": Driver("wol", "Wake-on-LAN", ["wol"], ["tv", "computer", "nas", "console"], ("on",), "ingen",
                  None, "Tænd – kræver at 'tænd via netværk' er slået til på enheden"),
    "airplay": Driver("airplay", "AirPlay-skærmdeling", ["airplay"], ["tv", "speaker"], ("mirror",), "macOS Skærmdublering",
                      None, "Kun når broen er en Mac (net_mirror)"),
    "homeassistant": Driver("homeassistant", "Home Assistant", ["homeassistant"],
                            ["light", "plug", "thermostat", "sensor", "lock", "alarm", "camera", "cover", "speaker", "tv", "appliance"],
                            ("on", "off", "set", "open", "close", "snapshot", "status") + MEDIA, "Langtidsnøgle – kun på broen",
                            None, "Låse kan aldrig låses op og alarmer aldrig slås fra"),
}


def drivers_info() -> list[dict]:
    return [d.info() for d in DRIVERS.values()]


# rækkefølge: hvilken protokol prøves først til hvad
_ORDER = {"off": ("samsung", "lg", "cast"), "key": ("samsung", "lg"), "volume": ("cast", "dlna", "lg"),
          "play_url": ("cast", "dlna", "lg", "samsung")}
_DEFAULT = ("cast", "dlna", "lg", "samsung")


def control(d: dict, cmd: str, value=None, store: dict | None = None, drivers: dict | None = None) -> dict:
    """Udfør en kommando på en enhed. Prøver enhedens drivere i en fornuftig rækkefølge."""
    if cmd not in COMMANDS and cmd != "play_url":
        raise NetError(f"Ukendt kommando. Brug: {', '.join(COMMANDS)}")
    if "homeassistant" in d.get("protocols", []):
        raise NetError("Home Assistant-enheder styres gennem Home Assistant (ha_service)")
    if not is_lan(d.get("ip", "")):
        raise NetError("Jarvis taler kun med enheder på dit eget netværk")
    if cmd == "on":
        return wake(d)
    if cmd == "volume" and value in (None, ""):
        raise NetError("Hvilken lydstyrke (0–100)?")
    store = store if store is not None else load_store()
    if drivers is None:
        drv = {k: (lambda r: (lambda d_, c, v: r(d_, c, v, store)))(x.run) for k, x in DRIVERS.items() if x.run}
    else:
        drv = drivers
    have = [p for p in _ORDER.get(cmd, _DEFAULT) if p in d.get("protocols", []) and p in drv]
    if not have:
        if "via_ha" in d.get("can", []):
            raise NetError(f"{d['name']} har ingen åben styring på netværket. Den styres gennem Home Assistant med producentens konto")
        if "airplay" in d.get("protocols", []):
            raise NetError(f"{d['name']} er en AirPlay-enhed: Jarvis kan dele Mac'ens skærm til den, men ikke fjernstyre den direkte")
        raise NetError(f"{d['name']} tilbyder ikke den slags styring på netværket")
    errors = []
    for p in have:
        try:
            return {**drv[p](d, cmd, value), "via": p, "device": d["name"]}
        except NetError as e:
            errors.append(str(e))
        except (OSError, ValueError, KeyError) as e:
            errors.append(f"{p}: {e}"[:160])
    raise NetError(errors[0] if len(errors) == 1 else " · ".join(dict.fromkeys(errors))[:400])


HA_NEVER = {("lock", "unlock"), ("lock", "open"), ("alarm_control_panel", "alarm_disarm")}


def ha_command(d: dict, cmd: str, value=None) -> tuple[str, dict]:
    """Kommando på en Home Assistant-enhed → (handling, argumenter) til de eksisterende ha_*-handlinger. Ren funktion."""
    eid = str(d.get("ha_entity") or "")
    dom = eid.split(".", 1)[0]
    if not re.fullmatch(r"[a-z_]+\.[a-z0-9_]+", eid):
        raise NetError("Ukendt Home Assistant-enhed")
    if cmd not in d.get("can", []) and not (cmd in ("volume_up", "volume_down", "unmute") and "volume" in d.get("can", [])):
        if dom in ("lock", "alarm_control_panel"):
            raise NetError("Jarvis låser aldrig op og slår aldrig alarmen fra – gør det selv i låsens eller alarmens app")
        raise NetError(f"{d.get('name', eid)} kan ikke det")
    if cmd == "status":
        return "ha_states", {"filter": eid}
    if cmd == "snapshot":
        return "ha_camera", {"entity_id": eid}
    svc, data = None, {}
    if cmd in ("on", "off"):
        svc = "turn_on" if cmd == "on" else "turn_off"
    elif dom == "media_player":
        svc = {"play": "media_play", "pause": "media_pause", "stop": "media_stop", "next": "media_next_track",
               "previous": "media_previous_track", "volume_up": "volume_up", "volume_down": "volume_down"}.get(cmd)
        if cmd == "volume":
            svc, data = "volume_set", {"volume_level": max(0, min(100, int(float(value)))) / 100}
        elif cmd in ("mute", "unmute"):
            svc, data = "volume_mute", {"is_volume_muted": cmd == "mute"}
    elif dom == "light" and cmd == "set":
        svc, data = "turn_on", {"brightness_pct": max(1, min(100, int(float(value))))}
    elif dom == "climate" and cmd == "set":
        t = float(str(value).replace(",", "."))
        if not 5 <= t <= 30:
            raise NetError("Temperaturen skal være mellem 5 og 30 °C")
        svc, data = "set_temperature", {"temperature": t}
    elif dom == "cover" and cmd in ("open", "close"):
        svc = "open_cover" if cmd == "open" else "close_cover"
    if not svc or (dom, svc) in HA_NEVER:
        raise NetError(f"{d.get('name', eid)} kan ikke det")
    return "ha_service", {"domain": dom, "service": svc, "entity_id": eid, "data": data}


# ====================================================================== radio
def pick_station(stations: list[dict], want: str) -> dict | None:
    """Bedste kanal: præcist navn først, ellers den mest lyttede med en brugbar adresse."""
    w = want.strip().lower()
    ok = [s for s in stations if str(s.get("url_resolved") or s.get("url") or "").startswith(("http://", "https://"))]
    if not ok:
        return None
    exact = [s for s in ok if str(s.get("name", "")).strip().lower() == w]
    pool = exact or [s for s in ok if str(s.get("name", "")).lower().startswith(w)] or ok
    return max(pool, key=lambda s: int(s.get("clickcount") or 0))


def radio_lookup(name: str, country: str = "DK", fetch=None) -> dict:
    """Slå en radiokanal op i det åbne kanalregister radio-browser.info → {name, url}."""
    def default_fetch(url):
        req = urllib.request.Request(url, headers={"User-Agent": "Jarvis/1.0"})
        with urllib.request.urlopen(req, timeout=8) as r:  # noqa: S310 – fast, offentlig adresse
            return json.loads(r.read(400_000))
    fetch = fetch or default_fetch
    q = urllib.parse.urlencode({"name": name[:60], "hidebroken": "true", "order": "clickcount", "reverse": "true", "limit": 15})
    for extra in (f"&countrycode={country}", ""):
        try:
            st = pick_station(fetch(f"https://all.api.radio-browser.info/json/stations/search?{q}{extra}") or [], name)
        except (OSError, ValueError) as e:
            raise NetError(f"Kunne ikke slå radiokanalen op: {e}") from None
        if st:
            return {"name": str(st.get("name", name)).strip()[:80], "url": st.get("url_resolved") or st.get("url")}
    raise NetError(f"Fandt ingen radiokanal, der hedder “{name}”")


# ====================================================================== handlinger (kaldes fra actions.py)
def act_scan(a: dict, ctx) -> dict:
    devices = scan(float(a.get("seconds") or 4), cfg=getattr(ctx, "cfg", None))
    return {"devices": [brief(d) for d in devices], "count": len(devices), "text": summary(devices),
            "network": {**local_network(), "drivers": drivers_info()}}


def summary(devices: list[dict]) -> str:
    if not devices:
        return "Jeg fandt ingen enheder. Er hjemmebasen på samme netværk (wifi) som dine enheder?"
    lines = []
    for d in devices[:30]:
        extra = " ".join(x for x in (d.get("brand", ""), d.get("model", "")) if x and x.lower() not in d["name"].lower())
        can = [c for c in d.get("can", []) if c != "via_ha"]
        lines.append(f"• {d['name']} – {KIND_LABEL.get(d['kind'], 'Enhed')}{' (' + extra + ')' if extra else ''}"
                     f"{'' if can else ' · kun fundet' + (' – styres via Home Assistant' if 'via_ha' in d.get('can', []) else '')}")
    return f"{len(devices)} enheder på netværket:\n" + "\n".join(lines)


_CFG: dict = {}       # broens indstillinger (sættes af agent.py), så automatisk gen-søgning også tager Home Assistant med


def _known(a: dict) -> tuple[dict, dict]:
    store = load_store()
    if not store.get("devices"):
        scan(4, cfg=_CFG.get("cfg"))
        store = load_store()
    try:
        return find_device(store.get("devices", []), str(a.get("device") or "")), store
    except NetError:
        if time.time() - float(store.get("ts") or 0) < 120:
            raise
        scan(4, cfg=_CFG.get("cfg"))              # måske er enheden kommet til siden sidst
        store = load_store()
        return find_device(store.get("devices", []), str(a.get("device") or "")), store


def act_control(a: dict, ctx) -> dict:
    d, store = _known(a)
    cmd = str(a.get("command") or "").lower()
    if "homeassistant" in d.get("protocols", []):
        from jarvis_mac import actions as A          # genbrug de eksisterende Home Assistant-handlinger (og deres spærringer)
        action, args = ha_command(d, cmd, a.get("value"))
        try:
            res = A.HANDLERS[action](args, ctx)
        except A.ActionError as e:
            raise NetError(str(e)) from None
        return {**res, "via": "homeassistant", "device": d["name"], "done": cmd}
    return control(d, cmd, a.get("value"), store)


def act_play(a: dict, ctx) -> dict:
    d, store = _known(a)
    url, radio, title = str(a.get("url") or "").strip(), str(a.get("radio") or "").strip(), str(a.get("title") or "")
    if radio and not url:
        st = radio_lookup(radio)
        url, title = st["url"], title or st["name"]
    if not url.lower().startswith(("http://", "https://")):
        raise NetError("Angiv en adresse (https://…) eller navnet på en radiokanal")
    page = is_page(url) and not radio                    # en hjemmeside (fx Jarvis på fjernsynet) vises i en browser, ikke i en afspiller
    r = control(d, "play_url", {"url": url, "title": title, "radio": bool(radio), "page": page}, store)
    return {**r, "playing": title or url, "url": url}


def mirror_goal(name: str) -> str:
    return (f"Del denne Macs skærm til “{name}” med Skærmdublering: klik på Kontrolcenter i menulinjen øverst til højre, "
            f"klik på Skærmdublering, og vælg “{name}” på listen. Bliver der vist en kode på TV'et, så sig det til brugeren med tell "
            f"og vent. Er skærmen allerede delt til “{name}”, er du færdig. Svar done, når “{name}” er valgt.")
