"""Enheder på netværket – ren logik + styring mod falske enheder (ingen rigtig netværkstrafik)."""
import os
import json
import struct

import pytest

from jarvis_mac import actions as A
from jarvis_mac import config, net

DESC = """<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device>
<deviceType>urn:schemas-upnp-org:device:MediaRenderer:1</deviceType><friendlyName>[LG] webOS TV OLED55</friendlyName>
<manufacturer>LG Electronics</manufacturer><modelName>OLED55C2</modelName><UDN>uuid:abc-123</UDN>
<serviceList><service><serviceType>urn:schemas-upnp-org:service:AVTransport:1</serviceType><controlURL>/AVTransport/ctl</controlURL></service>
<service><serviceType>urn:schemas-upnp-org:service:RenderingControl:1</serviceType><controlURL>RenderingControl/ctl</controlURL></service>
</serviceList></device></root>"""


def test_is_lan_only_private_addresses():
    assert net.is_lan("192.168.1.20") and net.is_lan("10.0.0.5") and net.is_lan("172.16.4.4")
    for bad in ("8.8.8.8", "127.0.0.1", "0.0.0.0", "224.0.0.251", "evil.example", "", "169.254.169.254.1"):
        assert not net.is_lan(bad)


def test_ssdp_request_and_parse():
    assert b'MAN: "ssdp:discover"' in net.ssdp_request() and net.ssdp_request("x", 3).count(b"\r\n\r\n") == 1
    h = net.parse_ssdp(b"HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.20:1400/xml/d.xml\r\nST: upnp:rootdevice\r\nUSN: uuid:1\r\n\r\n")
    assert h["location"] == "http://192.168.1.20:1400/xml/d.xml" and h["st"] == "upnp:rootdevice"


def test_parse_description_services_get_full_urls():
    d = net.parse_description(DESC, "http://192.168.1.30:1234/desc.xml")
    assert d["name"] == "[LG] webOS TV OLED55" and d["brand"] == "LG Electronics" and d["udn"] == "uuid:abc-123"
    assert d["services"]["AVTransport"]["url"] == "http://192.168.1.30:1234/AVTransport/ctl"
    assert d["services"]["RenderingControl"]["url"] == "http://192.168.1.30:1234/RenderingControl/ctl"
    assert net.parse_description("<ikke xml", "http://x") == {} and net.parse_description("<root/>", "http://x") == {}


def _rr(name, rtype, rdata):
    return net.dns_name(name) + struct.pack(">HHIH", rtype, 1, 120, len(rdata)) + rdata


def _mdns_packet():
    inst = "Stue-TV-abc._googlecast._tcp.local"
    txt = b"".join(bytes([len(x)]) + x for x in (b"fn=Stue TV", b"md=Chromecast Ultra"))
    recs = [_rr("_googlecast._tcp.local", 12, net.dns_name(inst)),
            _rr(inst, 33, struct.pack(">HHH", 0, 0, 8009) + net.dns_name("stue.local")),
            _rr(inst, 16, txt), _rr("stue.local", 1, bytes([192, 168, 1, 44]))]
    return struct.pack(">HHHHHH", 0, 0x8400, 0, len(recs), 0, 0) + b"".join(recs)


def test_mdns_query_parse_and_devices():
    q = net.dns_query(["_googlecast._tcp.local", "_airplay._tcp.local"])
    assert struct.unpack(">H", q[4:6])[0] == 2 and q.endswith(struct.pack(">HH", 12, 0x8001))
    recs = net.parse_dns(_mdns_packet())
    assert [r["type"] for r in recs] == ["PTR", "SRV", "TXT", "A"] and recs[1]["port"] == 8009 and recs[3]["ip"] == "192.168.1.44"
    devs = net.mdns_devices([("192.168.1.99", recs)])
    assert devs[0]["ip"] == "192.168.1.44" and devs[0]["name"] == "Stue TV" and devs[0]["model"] == "Chromecast Ultra"
    assert devs[0]["ports"] == {"cast": 8009}
    # uden A-post bruges afsenderens adresse; RAOP-navne renses
    raop = struct.pack(">HHHHHH", 0, 0x8400, 0, 1, 0, 0) + _rr("_raop._tcp.local", 12, net.dns_name("AABBCC112233@Køkken._raop._tcp.local"))
    d = net.mdns_devices([("192.168.1.50", net.parse_dns(raop))])[0]
    assert d["ip"] == "192.168.1.50" and d["name"] == "Køkken" and d["protocols"] == ["airplay"]


def test_parse_dns_survives_garbage_and_pointer_loops():
    assert net.parse_dns(b"") == [] and net.parse_dns(b"\x00" * 5) == []
    loop = struct.pack(">HHHHHH", 0, 0x8400, 0, 1, 0, 0) + b"\xc0\x0c" + struct.pack(">HHIH", 12, 1, 1, 2) + b"\xc0\x0c"
    assert net.parse_dns(loop) == []
    assert net.parse_dns(_mdns_packet()[:40]) in ([], net.parse_dns(_mdns_packet()[:40]))


def test_merge_classify_and_abilities():
    lg = {**net.parse_description(DESC, "http://192.168.1.30:1234/desc.xml"), "ip": "192.168.1.30", "protocols": ["dlna"], "mac": "a8:bb:cc:dd:ee:ff"}
    found = [lg, {"ip": "192.168.1.30", "protocols": ["airplay"], "name": "LG TV"},
             {"ip": "192.168.1.44", "protocols": ["cast"], "name": "Stue TV", "model": "Chromecast Ultra", "ports": {"cast": 8009}},
             {"ip": "192.168.1.60", "protocols": ["dlna"], "name": "Køkken", "brand": "Sonos, Inc.", "model": "Sonos One",
              "services": {"AVTransport": {"type": "t", "url": "http://192.168.1.60:1400/a"}}},
             {"ip": "192.168.1.70", "protocols": ["homeconnect"], "name": "Bosch Oven 1234", "brand": "BSH"},
             {"ip": "192.168.1.80", "protocols": ["homeassistant"], "name": "Home"},
             {"ip": "8.8.8.8", "protocols": ["cast"], "name": "Fremmed"}, {"ip": "", "name": "Ingen adresse"}]
    devs = net.merge(found)
    by = {d["ip"]: d for d in devs}
    assert "8.8.8.8" not in by and len(devs) == 5 and devs[0]["kind"] == "tv"
    tv = by["192.168.1.30"]
    assert tv["kind"] == "tv" and set(tv["protocols"]) == {"dlna", "airplay", "lg"} and tv["id"] == net.dev_id("uuid:abc-123")
    assert {"play_url", "volume", "off", "key", "on", "mirror"} <= set(tv["can"])
    assert by["192.168.1.44"]["kind"] == "tv" and "on" not in by["192.168.1.44"]["can"]
    assert by["192.168.1.60"]["kind"] == "speaker" and "sonos" in by["192.168.1.60"]["protocols"]
    oven = by["192.168.1.70"]
    assert oven["kind"] == "appliance" and oven["can"] == ["via_ha"] and "Home Assistant" in net.brief(oven)["how"]
    assert by["192.168.1.80"]["kind"] == "hub"
    b = net.brief(tv)
    assert "AVTransport/ctl" not in json.dumps(b) and b["mac"] == "a8:bb:cc:dd:ee:ff" and b["stable_id"] == "udn:abc-123" and b["kind_label"] == "TV"
    assert "5 enheder" in net.summary(devs) and "styres via Home Assistant" in net.summary(devs)
    assert "ingen enheder" in net.summary([])


def _devs():
    return net.merge([{"ip": "192.168.1.44", "protocols": ["cast"], "name": "Stue TV", "model": "Chromecast"},
                      {"ip": "192.168.1.60", "protocols": ["dlna"], "name": "Køkken", "brand": "Sonos", "model": "One",
                       "services": {"AVTransport": {"type": "urn:av", "url": "http://192.168.1.60:1400/av"},
                                    "RenderingControl": {"type": "urn:rc", "url": "http://192.168.1.60:1400/rc"}}},
                      {"ip": "192.168.1.61", "protocols": ["dlna"], "name": "Sonos Bad", "brand": "Sonos"},
                      {"ip": "192.168.1.70", "protocols": ["homeconnect"], "name": "Bosch ovn"}])


def test_find_device_by_id_name_kind_and_ambiguity():
    devs = _devs()
    assert net.find_device(devs, "stue tv")["ip"] == "192.168.1.44"
    assert net.find_device(devs, devs[1]["id"])["name"] == "Køkken" and net.find_device(devs, "192.168.1.70")["kind"] == "appliance"
    assert net.find_device(devs, "tv'et")["name"] == "Stue TV" and net.find_device(devs, "ovnen")["name"] == "Bosch ovn"
    assert net.find_device(devs, "skru op i køkkenet på køkken")["name"] == "Køkken"
    with pytest.raises(net.NetError, match="Flere enheder"):
        net.find_device(devs, "højttaleren")
    assert net.find_device(devs, "sonos")["name"] == "Sonos Bad"
    with pytest.raises(net.NetError, match="Fandt ingen"):
        net.find_device(devs, "garagen")
    with pytest.raises(net.NetError, match="søg efter enheder"):
        net.find_device([], "tv")


def test_wol_and_arp():
    p = net.wol_packet("AA-bb:cc:dd:ee:ff")
    assert len(p) == 102 and p[:6] == b"\xff" * 6 and p[6:12] == bytes.fromhex("aabbccddeeff")
    with pytest.raises(net.NetError):
        net.wol_packet("aa:bb")
    mac_out = "? (192.168.1.30) at a:bb:c:dd:ee:ff on en0 ifscope [ethernet]\n? (192.168.1.255) at ff:ff:ff:ff:ff:ff on en0"
    win_out = "  192.168.1.44          1c-5a-3e-00-11-22     dynamic"
    assert net.parse_arp(mac_out) == {"192.168.1.30": "0a:bb:0c:dd:ee:ff"} and net.parse_arp(win_out) == {"192.168.1.44": "1c:5a:3e:00:11:22"}


def test_websocket_frames_roundtrip():
    for size in (5, 300, 70000):
        f = net.ws_frame(b"x" * size, mask=b"\x01\x02\x03\x04")
        op, data, used = net.ws_parse(f)
        assert (op, data, used) == (1, b"x" * size, len(f))
        assert net.ws_parse(f[:-1]) is None
    assert net.ws_parse(b"\x81\x02hi" + b"rest") == (1, b"hi", 4) and net.ws_parse(b"\x81") is None


def test_cast_message_roundtrip_and_mime():
    raw = net.cast_encode(net.NS_RECV, {"type": "GET_STATUS", "requestId": 7}, dest="receiver-0")
    assert struct.unpack(">I", raw[:4])[0] == len(raw) - 4
    m = net.cast_decode(raw[4:])
    assert m == {"source": "sender-0", "destination": "receiver-0", "namespace": net.NS_RECV, "payload": {"type": "GET_STATUS", "requestId": 7}}
    assert net.cast_decode(b"\xff\xff")["payload"] == {}
    assert net.mime_of("https://x.dk/live/p3.mp3?a=1") == "audio/mpeg" and net.mime_of("https://x.dk/a.m3u8") == "application/x-mpegURL"
    assert net.mime_of("https://x.dk/stream", radio=True) == "audio/mpeg" and net.mime_of("https://x.dk/film") == "video/mp4"


def test_soap_didl_sonos_and_lg_register():
    body = net.soap_body("urn:rc", "SetVolume", {"InstanceID": 0, "Channel": "Master", "DesiredVolume": "5<6"}).decode()
    assert '<u:SetVolume xmlns:u="urn:rc">' in body and "<DesiredVolume>5&lt;6</DesiredVolume>" in body
    assert net.soap_values("<e><b><CurrentVolume>23</CurrentVolume></b></e>") == {"CurrentVolume": "23"} and net.soap_values("x") == {}
    d = net.didl("http://a/b?x=1&y=2", "P3 <live>", "audio/mpeg")
    assert "audioBroadcast" in d and "&amp;y=2" in d and "P3 &lt;live&gt;" in d
    assert net.sonos_uri("https://live.dk/p3.mp3", "audio/mpeg") == "x-rincon-mp3radio://live.dk/p3.mp3"
    assert net.sonos_uri("https://live.dk/film.mp4", "video/mp4") == "https://live.dk/film.mp4"
    r = net.lg_register("nøgle")
    assert r["payload"]["client-key"] == "nøgle" and "CONTROL_POWER" in r["payload"]["manifest"]["permissions"]
    assert "client-key" not in net.lg_register()["payload"]


def test_control_picks_protocol_falls_back_and_refuses():
    calls = []

    def ok(name):
        def f(d, c, v):
            calls.append((name, c, v))
            return {"done": c}
        return f

    def bad(d, c, v):
        raise net.NetError("svarer ikke")
    tv = {"id": "1", "name": "TV", "ip": "192.168.1.30", "protocols": ["dlna", "cast", "lg", "samsung"], "can": []}
    drv = {"cast": bad, "dlna": ok("dlna"), "lg": ok("lg"), "samsung": ok("samsung")}
    assert net.control(tv, "volume", 30, {}, drv)["via"] == "dlna" and calls[-1] == ("dlna", "volume", 30)       # cast fejler → DLNA
    assert net.control(tv, "off", None, {}, drv)["via"] == "samsung"
    assert net.control(tv, "key", "home", {}, drv)["via"] == "samsung"
    with pytest.raises(net.NetError, match="svarer ikke"):
        net.control({**tv, "protocols": ["cast"]}, "pause", None, {}, drv)
    with pytest.raises(net.NetError, match="Ukendt kommando"):
        net.control(tv, "self_destruct", None, {}, drv)
    with pytest.raises(net.NetError, match="eget netværk"):
        net.control({**tv, "ip": "93.184.216.34"}, "pause", None, {}, drv)
    with pytest.raises(net.NetError, match="lydstyrke"):
        net.control(tv, "volume", None, {}, drv)
    with pytest.raises(net.NetError, match="Home Assistant"):
        net.control({"id": "2", "name": "Ovn", "ip": "192.168.1.70", "protocols": ["homeconnect"], "can": ["via_ha"]}, "on" if False else "off", None, {}, drv)
    with pytest.raises(net.NetError, match="AirPlay"):
        net.control({"id": "3", "name": "Apple TV", "ip": "192.168.1.71", "protocols": ["airplay"], "can": ["mirror"]}, "pause", None, {}, drv)
    with pytest.raises(net.NetError, match="netværksadresse"):
        net.control(tv, "on", None, {}, drv)


def test_dlna_driver_sends_the_right_soap(monkeypatch):
    sent = []

    def fake(svc, action, args, timeout=8):
        sent.append((svc["url"], action, args))
        return {"CurrentVolume": "20", "CurrentTransportState": "PLAYING"}
    monkeypatch.setattr(net, "_soap", fake)
    d = _devs()[1]
    assert net._dlna_do(d, "volume_up", None) == {"done": "volume", "volume": 25}
    assert net._dlna_do(d, "status", None) == {"volume": 20, "state": "PLAYING"}
    sent.clear()
    net._dlna_do(d, "play_url", {"url": "https://live.dk/p3.mp3", "title": "P3", "radio": True})
    assert [s[1] for s in sent] == ["Stop", "SetAVTransportURI", "Play"]
    assert sent[1][2]["CurrentURI"] == "x-rincon-mp3radio://live.dk/p3.mp3" and "P3" in sent[1][2]["CurrentURIMetaData"]
    with pytest.raises(net.NetError):
        net._dlna_do({"services": {}}, "play", None)


def test_soap_refuses_addresses_outside_the_home():
    with pytest.raises(net.NetError, match="eget netværk"):
        net._soap({"url": "http://example.com/ctl", "type": "urn:x"}, "Play", {})


def test_radio_station_choice_and_lookup():
    st = [{"name": "DR P3", "url_resolved": "https://a/p3", "clickcount": 5}, {"name": "P3", "url": "https://b/p3", "clickcount": 2},
          {"name": "P3 død", "url_resolved": "", "clickcount": 99}, {"name": "P3 Norge", "url_resolved": "ftp://x", "clickcount": 500}]
    assert net.pick_station(st, "p3")["url"] == "https://b/p3" and net.pick_station(st, "dr")["name"] == "DR P3"
    assert net.pick_station([], "p3") is None
    urls = []

    def fetch(u):
        urls.append(u)
        return [] if "countrycode" in u else st
    assert net.radio_lookup("P3", fetch=fetch) == {"name": "P3", "url": "https://b/p3"} and len(urls) == 2 and "name=P3" in urls[0]
    with pytest.raises(net.NetError, match="Fandt ingen"):
        net.radio_lookup("findes ikke", fetch=lambda u: [])


def _cfg(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "HOME", tmp_path)
    return A.Ctx({**config.DEFAULTS})


def test_scan_stores_devices_and_remembers_mac(tmp_path, monkeypatch):
    _cfg(tmp_path, monkeypatch)
    tv = {"ip": "192.168.1.30", "protocols": ["dlna"], "name": "Stue TV", "udn": "uuid:1"}
    devs = net.scan(2, ssdp=lambda s: [dict(tv)], mdns=lambda s: [], arp=lambda: {"192.168.1.30": "a8:bb:cc:dd:ee:ff"})
    assert devs[0]["mac"] == "a8:bb:cc:dd:ee:ff" and "on" in devs[0]["can"]
    again = net.scan(2, ssdp=lambda s: [dict(tv)], mdns=lambda s: [], arp=lambda: {})          # slukket/uden ARP: adressen huskes
    assert again[0]["mac"] == "a8:bb:cc:dd:ee:ff" and "on" in again[0]["can"]
    st = net.load_store()
    assert st["devices"][0]["name"] == "Stue TV" and (os.name == "nt" or (tmp_path / "net.json").stat().st_mode & 0o777 == 0o600)


def test_actions_through_execute(tmp_path, monkeypatch):
    c = _cfg(tmp_path, monkeypatch)
    monkeypatch.setattr(net, "scan", lambda s=4, cfg=None: net.save_store({"devices": _devs(), "ts": 9e12}) or _devs())
    ok, res, err = A.execute("net_scan", {}, c)
    assert ok and res["count"] == 4 and res["devices"][0]["name"] == "Stue TV" and "1400/av" not in json.dumps(res)   # ingen styre-adresser
    seen = []
    monkeypatch.setattr(net, "control", lambda d, cmd, value=None, store=None, drivers=None: seen.append((d["name"], cmd, value)) or {"done": cmd})
    assert A.execute("net_control", {"device": "køkken", "command": "PAUSE"}, c)[0] and seen[-1] == ("Køkken", "pause", None)
    monkeypatch.setattr(net, "radio_lookup", lambda name: {"name": "DR P3", "url": "https://live.dk/p3.mp3"})
    ok, res, _ = A.execute("net_play", {"device": "Stue TV", "radio": "p3"}, c)
    assert ok and res["playing"] == "DR P3" and seen[-1][1] == "play_url" and seen[-1][2]["radio"] is True
    ok, _, err = A.execute("net_play", {"device": "Stue TV", "url": "file:///etc/passwd"}, c)
    assert not ok and "adresse" in err
    ok, _, err = A.execute("net_control", {"device": "garagen", "command": "pause"}, c)
    assert not ok and "Fandt ingen" in err
    ok, _, err = A.execute("net_mirror", {"device": "Stue TV"}, c)
    assert not ok and ("Mac" in err or "AirPlay" in err)
    off = A.Ctx({**config.DEFAULTS, "network": False})
    assert A.execute("net_scan", {}, off) == (False, {}, "'net_scan' er slået fra på denne Mac")


def test_hub_on_other_computers_only_reports_what_works():
    caps = config.capabilities({**config.DEFAULTS})
    assert {"net_scan", "net_control", "net_play", "net_mirror", "look"} <= set(caps)
    hub = config.here(caps, mac=False)
    from jarvis_mac.android import HANDLERS as ANDROID          # ADB virker på alle styresystemer (finder telefoner af sig selv)
    assert set(hub) == {"ha_states", "ha_service", "ha_overview", "ha_camera", "net_scan", "net_control", "net_play", "self_update"} | set(ANDROID)
    assert config.here(caps, mac=True) == caps
    assert "Kontrolcenter" in net.mirror_goal("Stue TV") and "Stue TV" in net.mirror_goal("Stue TV")


# ------------------------------------------------------------------ 2.0: identitet, ARP, nmap, Home Assistant, overvågning
def test_stable_identity_and_random_macs():
    assert net.is_random_mac("da:a1:19:00:11:22") and not net.is_random_mac("a8:bb:cc:dd:ee:ff") and not net.is_random_mac("x")
    assert net.stable_id({"udn": "uuid:ABC-1", "mac": "a8:bb:cc:dd:ee:ff"}) == "udn:abc-1"
    assert net.stable_id({"cast_id": "F00D", "ip": "192.168.1.4"}) == "cast:f00d"
    assert net.stable_id({"mac": "A8:BB:CC:DD:EE:FF", "ip": "192.168.1.4"}) == "mac:a8:bb:cc:dd:ee:ff"
    # telefonens tilfældige MAC er ikke en identitet → navnet bruges, og IP kun som sidste udvej
    assert net.stable_id({"mac": "da:a1:19:00:11:22", "hostname": "Renes-iPhone.lan", "ip": "192.168.1.9"}) == "host:renes-iphone.lan"
    assert net.stable_id({"ip": "192.168.1.9"}) == "ip:192.168.1.9"
    assert net.stable_id({"ha_entity": "light.stue"}) == "ha:light.stue"
    assert net.confidence({"ip": "1"}) < 0.3 < net.confidence({"udn": "x", "model": "m", "brand": "b", "protocols": ["dlna"], "kind": "tv"})


def test_more_categories_and_os():
    c = lambda **k: net.classify({"protocols": [], **k})  # noqa: E731
    assert c(name="Hikvision DS-2CD") == "camera" and c(protocols=["rtsp"], name="x") == "camera"
    assert c(name="FRITZ!Box 7590", types=["urn:schemas-upnp-org:device:InternetGatewayDevice:1"]) == "router"
    assert c(name="DiskStation", brand="Synology") == "nas" and c(name="PS5-123") == "console"
    assert c(name="Renés iPad") == "tablet" and c(name="Renes-iPhone") == "phone" and c(name="DESKTOP-4KQ2") == "computer"
    assert c(protocols=["apple", "deviceinfo"], name="Renés MacBook Pro", model="MacBookPro18,3") == "computer"
    assert net.os_guess({"name": "DESKTOP-4KQ2"}) == "Windows" and net.os_guess({"model": "MacBookPro18,3"}) == "macOS"
    assert net.os_guess({"name": "Renes-iPhone"}) == "iOS" and net.os_guess({"name": "printer"}) == ""


def test_arp_sources_nmap_and_hostnames():
    proc = "IP address HW type Flags HW address Mask Device\n192.168.1.20 0x1 0x2 a8:bb:cc:00:11:22 * wlan0\n192.168.1.21 0x1 0x0 00:00:00:00:00:00 * wlan0\n"
    assert net.parse_proc_arp(proc) == {"192.168.1.20": "a8:bb:cc:00:11:22"}
    grep = "# Nmap\nHost: 192.168.1.1 (router.lan)\tStatus: Up\nHost: 192.168.1.30 ()\tStatus: Up\nHost: 8.8.8.8 (x)\tStatus: Up\n"
    assert net.parse_nmap_grep(grep) == [{"ip": "192.168.1.1", "hostname": "router.lan"}, {"ip": "192.168.1.30", "hostname": ""}]
    calls = []

    class P:
        stdout = grep
    assert len(net.nmap_sweep("192.168.1.0/24", run=lambda *a, **k: calls.append(a[0]) or P())) == 2
    assert calls[0][:2] == ["nmap", "-sn"] and calls[0][-1] == "192.168.1.0/24"
    for bad in ("8.8.8.0/24", "10.0.0.0/8", "ikke-et-net"):            # aldrig internettet, aldrig hele store net
        assert net.nmap_sweep(bad, run=lambda *a, **k: P()) == []
    names = net.resolve_hostnames(["192.168.1.2", "192.168.1.3", "8.8.8.8"], lookup=lambda ip: {"192.168.1.2": "tv.lan"}.get(ip) or 1 / 0)
    assert names == {"192.168.1.2": "tv.lan"}

    def slow(ip):
        import time as t
        t.sleep(5)
    import time as t
    t0 = t.monotonic()
    assert net.resolve_hostnames(["192.168.1.2"], timeout=0.3, lookup=slow) == {} and t.monotonic() - t0 < 2


def test_home_assistant_entities_and_commands():
    states = [{"entity_id": "light.stue", "state": "on", "attributes": {"friendly_name": "Stue lampe"}},
              {"entity_id": "lock.hoveddoer", "state": "locked", "attributes": {"friendly_name": "Hoveddør"}},
              {"entity_id": "sensor.random", "state": "3", "attributes": {}},
              {"entity_id": "sensor.temp", "state": "21.5", "attributes": {"device_class": "temperature", "unit_of_measurement": "°C"}},
              {"entity_id": "media_player.stue_tv", "state": "off", "attributes": {"friendly_name": "Stue TV"}},
              {"entity_id": "climate.bad", "state": "heat", "attributes": {}}, {"entity_id": "bad id", "state": "x"}]
    ents = {d["ha_entity"]: d for d in net.ha_entities(states, "192.168.1.5")}
    assert set(ents) == {"light.stue", "lock.hoveddoer", "sensor.temp", "media_player.stue_tv", "climate.bad"}
    assert ents["lock.hoveddoer"]["can"] == ["status"] and ents["media_player.stue_tv"]["kind"] == "tv"
    assert ents["sensor.temp"]["state"] == "21.5 °C" and ents["light.stue"]["stable_id"] == "ha:light.stue"
    hc = net.ha_command
    assert hc(ents["light.stue"], "off") == ("ha_service", {"domain": "light", "service": "turn_off", "entity_id": "light.stue", "data": {}})
    assert hc(ents["light.stue"], "set", "40")[1]["data"] == {"brightness_pct": 40}
    assert hc(ents["media_player.stue_tv"], "volume", 30)[1] == {"domain": "media_player", "service": "volume_set",
                                                                "entity_id": "media_player.stue_tv", "data": {"volume_level": 0.3}}
    assert hc(ents["climate.bad"], "set", "22,5")[1]["data"] == {"temperature": 22.5}
    assert hc(ents["lock.hoveddoer"], "status") == ("ha_states", {"filter": "lock.hoveddoer"})
    for cmd in ("open", "off", "on"):
        with pytest.raises(net.NetError, match="låser aldrig op"):
            hc(ents["lock.hoveddoer"], cmd)
    with pytest.raises(net.NetError, match="mellem 5 og 30"):
        hc(ents["climate.bad"], "set", 80)
    with pytest.raises(net.NetError, match="Home Assistant"):
        net.control(ents["light.stue"], "off", None, {})


def test_ha_control_goes_through_existing_actions(tmp_path, monkeypatch):
    c = _cfg(tmp_path, monkeypatch)
    ent = net.ha_entities([{"entity_id": "light.stue", "state": "on", "attributes": {"friendly_name": "Stue lampe"}}])[0]
    net.save_store({"devices": [ent], "ts": 9e12})
    sent = []
    monkeypatch.setattr(A, "_ha", lambda ctx, m, path, body=None: sent.append((m, path, body)) or [{"entity_id": "light.stue"}])
    ok, res, err = A.execute("net_control", {"device": "ha:light.stue", "command": "off"}, c)
    assert ok and res["via"] == "homeassistant" and sent == [("POST", "/api/services/light/turn_off", {"entity_id": "light.stue"})], (err, sent)


def test_scan_adds_arp_hosts_hostnames_and_ha(tmp_path, monkeypatch):
    _cfg(tmp_path, monkeypatch)
    tv = {"ip": "192.168.1.30", "protocols": ["dlna"], "name": "Stue TV", "udn": "uuid:1"}
    ha = net.ha_entities([{"entity_id": "light.stue", "state": "on", "attributes": {}}])
    devs = net.scan(2, ssdp=lambda s: [dict(tv)], mdns=lambda s: [], hosts=lambda: [{"ip": "192.168.1.40", "hostname": "nas.lan"}],
                    arp=lambda: {"192.168.1.30": "a8:bb:cc:dd:ee:01", "192.168.1.50": "da:00:00:00:00:01", "192.168.1.255": "ff:ff:ff:ff:ff:fe"},
                    names=lambda ips: {"192.168.1.50": "Renes-iPhone.lan"}, ha=lambda cfg: ha)
    by = {d["stable_id"]: d for d in devs}
    assert set(by) == {"udn:1", "host:nas.lan", "host:renes-iphone.lan", "ha:light.stue"}, set(by)
    phone = by["host:renes-iphone.lan"]
    assert phone["kind"] == "phone" and phone["os"] == "iOS" and phone["can"] == [] and phone["confidence"] < 0.5
    assert by["udn:1"]["mac"] == "a8:bb:cc:dd:ee:01" and "on" in by["udn:1"]["can"]


def test_driver_registry_is_complete():
    info = {d["name"]: d for d in net.drivers_info()}
    assert set(info) == {"cast", "dlna", "samsung", "lg", "wol", "airplay", "homeassistant"}
    assert all(i["actions"] and i["auth"] for i in info.values())
    assert set(c for i in info.values() for c in i["actions"]) <= set(net.COMMANDS) | {"play_url", "mirror"}


def test_monitor_scans_on_schedule_network_change_and_remote_config():
    from jarvis_mac.agent import Monitor
    clock = {"t": 0.0}
    nets = {"cidr": "192.168.1.0/24", "ip": "192.168.1.9"}
    sent = []

    class C:
        def sync_network(self, body):
            sent.append(body)
            return {"scan_minutes": 30}
    m = Monitor({"network_scan_minutes": 15}, C(), scan=lambda: [{"ip": "192.168.1.30", "name": "TV", "kind": "tv", "can": [],
                                                                  "protocols": [], "id": "x"}],
                network=lambda: dict(nets), clock=lambda: clock["t"])
    assert not m.due()                         # venter 20 s efter start
    clock["t"] = 25
    assert m.due()
    m.run_once()
    assert sent[-1]["devices"][0]["stable_id"] == "ip:192.168.1.30" and sent[-1]["full"] and m.minutes == 30
    clock["t"] = 60
    assert not m.due()
    nets["cidr"] = "10.0.0.0/24"               # computeren har skiftet netværk → søg straks
    assert m.due()

    class Down:
        def sync_network(self, body):
            raise OSError("ingen forbindelse")
    m2 = Monitor({"network_scan_minutes": 15}, Down(), scan=lambda: 1 / 0, network=lambda: {}, clock=lambda: 100.0)
    body = m2.run_once()
    assert body["full"] is False and "ZeroDivisionError" in body["error"] and m2.failures == 1 and m2.next_at > 100 + 15 * 60
    assert Monitor({"network_scan_minutes": 0}, C(), scan=list, network=dict, clock=lambda: 1e9).due() is False


def test_bridge_never_runs_the_same_action_twice():
    from jarvis_mac import agent
    reported = []

    class C:
        def report(self, aid, ok, res, err=""):
            reported.append(aid)
    c = A.Ctx({**config.DEFAULTS, "enabled": ["say"]}, run=lambda *a, **k: __import__("subprocess").CompletedProcess(a, 0, "", ""))
    agent.handle_batch(C(), [{"id": 991, "action": "battery"}], c)
    agent.handle_batch(C(), [{"id": 991, "action": "battery"}, {"id": 992, "action": "battery"}], c)
    assert reported == [991, 992]


def test_keys_from_self_setup_never_shown_in_notifications(monkeypatch):
    from jarvis_mac import autopilot as ap
    told = []
    monkeypatch.setattr(ap, "run", lambda *a, **k: {"result": "NØGLE: thinqpat_abcdef1234567890", "steps": 3, "log": []})
    monkeypatch.setattr(A, "_tell", lambda ctx, t: told.append(t))
    res = A.computer_task({"task": "lav nøgle", "start_url": "https://connect-pat.lgthinq.com"}, A.Ctx({**config.DEFAULTS}))
    assert res["result"].endswith("1234567890")                  # serveren får nøglen …
    assert told == ["Færdig: NØGLE: [skjult]"]                   # … men den vises aldrig i en notifikation

