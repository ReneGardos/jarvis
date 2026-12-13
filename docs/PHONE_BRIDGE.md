# Universal Phone Bridge (iPhone + Android)

Code: `backend/app/infra/engines/phone.py`, routes in `backend/app/api/routes/infra.py`, Android side in
`mac/jarvis_mac/android.py`. Phones live in the existing device registry (`devices`, platform `ios` / `android`).
No paid phone service is used (Phone Harness and Bland stay blocked in zero-cost mode).

## iPhone

iOS does not let one app control another, so JARVIS never claims "remote control of the iPhone". What works: two
Shortcuts that call JARVIS with the phone's own key – and **your Mac builds and signs them for you**.

1. App → **Infrastruktur → Telefoner → Tilføj iPhone**.
2. Your Mac (Jarvis til Mac 1.6+, macOS 12+, signed in with your Apple ID) builds *Spørg Jarvis* and *Send til Jarvis*
   with the key inside and signs them (`shortcuts sign --mode anyone`).
3. The app shows two QR codes. Scan them with the iPhone camera → Safari → **Tilføj genvej**. Done:
   "Hey Siri, Spørg Jarvis", and *Send til Jarvis* in the share sheet (text and links become a to-do in Opgaver).

The links are signed and expire after 30 minutes; then the files (which contain the key) are wiped from the server.
The key is stored only as SHA-256. No Mac online → the app shows the key and the manual steps instead:
*Get Contents of URL* → `POST https://<server>/api/phone-bridge/ask`, header `Authorization: Bearer jph_…`, JSON
`{"text": …}`; share sheet → `/api/phone-bridge/share`.

Also available to a Shortcut: `/api/phone-bridge/inbox` (notifications, and pending approvals with the `approvals`
permission) and `/api/phone-bridge/workflow` (`{"automation_id": n}`, routines allowed for that phone). Permissions per
iPhone: ask, share, notify on; workflows, approvals off. Push notifications: ntfy and Web Push (already in JARVIS).

## Jarvis til Mac updates itself

From 1.6 the helper asks the server for the newest version when it starts and updates itself (`git pull` in
`~/jarvis` + `pip install` in its own environment, then launchd restarts it; `auto_update` in its config).
Older helpers (1.4/1.5) show **Opdatér** under Telefoner: one tap runs the same update through the helper's Terminal
action (it may ask "OK" on the Mac). If neither is possible, run the install line from Mere → Computer once more.

## Android

Jarvis finds Android phones by itself and builds the connection by itself. Nothing runs on the phone except Android.

**What happens automatically**
* Jarvis til Mac (1.5+, updates itself from 1.6) fetches Google's free ADB (platform-tools) itself if it is missing – no Homebrew, no sudo – and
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
