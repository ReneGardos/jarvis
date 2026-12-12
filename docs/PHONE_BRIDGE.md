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

Uses Google's free **ADB** on the Mac (Jarvis til Mac). Nothing runs on the phone except Android itself.

1. Mac: `cd mac && ./install.sh --android` (installs `android-platform-tools` with Homebrew and turns Android on).
2. Phone: Settings → About → tap *Build number* 7× → Developer options → **Wireless debugging** → on.
3. App: **Infrastruktur → Telefoner → Android**: choose the Mac, type the *pairing* address:port + 6-digit code from
   "Pair device with pairing code", and the *connect* address:port from the Wireless debugging screen.
   The phone itself asks the owner to allow the Mac the first time – this cannot be bypassed.

Operations: `info` (model, Android version, battery) · `screenshot` · `notifications` (titles only, opt-in on the Mac)
· `pull` (DCIM/Pictures/Download/Documents/Movies only) · `launch` (package name) · `input` (tap/swipe/text/key)
· `push` (into Download/Jarvis, ≤ 1 MB via the server).
Default permission: `info` only. `input`, `launch` and `push` are **HIGH** and need the user's yes every time.

Safety on the Mac, independent of the server: off by default, only phones on the Mac's allow-list, ADB is called
with argument lists (never a shell string), only fixed operations, restricted file paths.
AccessibilityService-based control is **not** implemented (it needs a companion app; see INTEGRATION_STATUS).

## Revocation

**Fjern adgang** (or `DELETE /api/infra/phones/{id}`) clears the key at once (`401` on the next call), cancels the
phone's open tasks and, for Android, tells the Mac to forget and disconnect the phone.

## Troubleshooting

* `401 Nøglen er ugyldig` – the phone was removed; add it again and update the shortcut header.
* `403 … tilladelsen` – turn the permission on under Infrastruktur → Telefoner.
* Android "Mac'en er ikke online" – start Jarvis til Mac; the task retries with backoff.
* `adb pair` fails – the pairing port/code changes each time the dialog opens; use the current one.
