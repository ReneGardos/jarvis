# Universal Phone Bridge (iPhone + Android)

Code: `backend/app/infra/engines/phone.py`, routes in `backend/app/api/routes/infra.py`, Android side in
`mac/jarvis_mac/android.py`. Phones live in the existing device registry (`devices`, platform `ios` / `android`).
No paid phone service is used (Phone Harness and Bland stay blocked in zero-cost mode).

## iPhone

iOS does not let one app control another, so JARVIS never claims "remote control of the iPhone". What works:
the **Shortcuts app** calls JARVIS over HTTPS with a per-phone key.

1. App → **Infrastruktur → Telefoner → Tilføj iPhone**. The key (`jph_…`) is shown **once**; only its SHA-256 is stored.
2. On the iPhone, create a shortcut "Spørg Jarvis":
   * *Ask for Input* (Text)
   * *Get Contents of URL* → `https://<your-server>/api/phone-bridge/ask`, Method **POST**, Header
     `Authorization: Bearer jph_…`, Request Body **JSON** `{ "text": <Provided Input> }`
   * *Get Dictionary Value* `text` → *Show Result* (or *Speak Text*)
   * "Hey Siri, Spørg Jarvis" now works (voice via Siri dictation).
3. Share sheet shortcut "Send til Jarvis": *Receive Text/URLs/Files from Share Sheet* → POST to
   `/api/phone-bridge/share` with `{ "text": …, "url": … }` (or `filename` + `data_base64` for a file ≤ 10 MB).
   Shared items become a to-do in **Opgaver**; files go to `data/infra/phone/<user>/inbox`.
4. Optional: an iOS **Personal Automation** (time, arrival, Focus …) that runs a shortcut calling
   `/api/phone-bridge/inbox` (notifications + pending approvals) or `/api/phone-bridge/workflow` (`{"automation_id": n}`).

Permissions per iPhone (default on: ask, share, notify; off: workflows, approvals). Routines must also be listed on
the phone (`workflows`). Approving HIGH-risk actions from the phone needs the `approvals` permission.

**Push-style notifications (free):** ntfy (`NTFY_TOPIC`, free iOS/Android app) and Web Push to the installed PWA –
both already in JARVIS and used by every infra event.

## Android

Jarvis finds Android phones by itself and builds the connection by itself. Nothing runs on the phone except Android.

**What happens automatically**
* Jarvis til Mac (1.5+) fetches Google's free ADB (platform-tools) itself if it is missing – no Homebrew, no sudo – and
  reports its new abilities when it starts (no new pairing of the Mac).
* Phones with *Wireless debugging* announce themselves on the home network (mDNS). Every computer with Jarvis looks for
  them when you open Infrastruktur → Telefoner, and every 10 minutes in the background.
* Phones you have approved are reconnected and registered by themselves – also when the phone gets a new IP or port
  (they are recognised by their serial number, not their address).
* A phone in a USB cable where you tapped *Allow* shows up with a one-tap **Tilføj**.

**What only you can do (Android requires it, once per phone)**
1. Turn on *Wireless debugging* (Settings → About → tap *Build number* 7× → Developer options → Wireless debugging).
2. In the app tap **Forbind Android**; a QR code appears. On the phone: *Wireless debugging → Pair device with QR code*,
   scan it. The Mac pairs, connects and the phone appears – no addresses, ports or 6-digit codes to type.

Operations after that: `info` · `screenshot` · `notifications` (titles only, opt-in on the Mac) · `pull`
(DCIM/Pictures/Download/Documents/Movies) · `launch` · `input` (tap/swipe/text/key) · `push`.
Default permission: `info` only. `input`, `launch` and `push` are **HIGH** and need your yes every time.

Safety on the Mac, independent of the server: only phones on the Mac's allow-list (added by QR pairing or USB approval)
are ever addressed, ADB is called with argument lists (never a shell string), fixed operations only, restricted paths.
A phone you removed is never added back automatically. AccessibilityService-based control is **not** implemented.

Manual fallback (old way, still in the API): `POST /api/infra/phones/android/pair` with pairing address + code.

## Revocation

**Fjern adgang** (or `DELETE /api/infra/phones/{id}`) clears the key at once (`401` on the next call), cancels the
phone's open tasks and, for Android, tells the Mac to forget and disconnect the phone.

## Troubleshooting

* `401 Nøglen er ugyldig` – the phone was removed; add it again and update the shortcut header.
* `403 … tilladelsen` – turn the permission on under Infrastruktur → Telefoner.
* "Ingen computer med Jarvis er online" – start Jarvis til Mac (1.5+).
* QR code not picked up – the phone and the Mac must be on the same Wi-Fi; guest networks often block mDNS.
* Phone not found – Wireless debugging switches itself off on some phones after a while; turn it on again.
