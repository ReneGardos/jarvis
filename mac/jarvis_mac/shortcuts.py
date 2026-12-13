"""iPhone-genveje, som Mac'en selv bygger og signerer – så iPhonen kun skal trykke "Tilføj genvej".

To genveje:
  · "Spørg Jarvis"     – spørg (skriv eller diktér, også "Hey Siri, Spørg Jarvis") → svaret vises/læses op
  · "Send til Jarvis"  – fra Del-arket: tekst og links lægges i Jarvis som en opgave

macOS' egen kommando `shortcuts sign --mode anyone` signerer filen (kræver macOS 12+ og at man er logget ind med et
Apple-ID). En usigneret genvej kan iOS ikke importere. Telefonens nøgle ligger i filen – linket til filen er derfor
hemmeligt og udløber hurtigt (serveren).
"""
from __future__ import annotations

import base64
import plistlib
import tempfile
import uuid
from pathlib import Path

OBJ = "￼"          # pladsholder for en variabel i en tekst (Genveje-formatet)


def _text(s: str) -> dict:
    return {"Value": {"string": s}, "WFSerializationType": "WFTextTokenString"}


def _var_text(output_uuid: str, output_name: str, kind: str = "ActionOutput") -> dict:
    att = {"Type": kind} if kind == "ExtensionInput" else {"OutputUUID": output_uuid, "OutputName": output_name, "Type": kind}
    return {"Value": {"string": OBJ, "attachmentsByRange": {"{0, 1}": att}}, "WFSerializationType": "WFTextTokenString"}


def _dict(items: list[tuple[str, dict]]) -> dict:
    return {"Value": {"WFDictionaryFieldValueItems": [{"WFItemType": 0, "WFKey": _text(k), "WFValue": v} for k, v in items]},
            "WFSerializationType": "WFDictionaryFieldValue"}


def _post(url: str, token: str, field: str, value: dict, uid: str) -> dict:
    return {"WFWorkflowActionIdentifier": "is.workflow.actions.downloadurl", "WFWorkflowActionParameters": {
        "UUID": uid, "WFURL": url, "WFHTTPMethod": "POST", "WFHTTPBodyType": "JSON", "ShowHeaders": True,
        "WFHTTPHeaders": _dict([("Authorization", _text(f"Bearer {token}"))]), "WFJSONValues": _dict([(field, value)])}}


def _base(actions: list[dict], *, share: bool, glyph: int, color: int) -> dict:
    return {"WFWorkflowClientVersion": "2302.0.4", "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900",
            "WFWorkflowIcon": {"WFWorkflowIconStartColor": color, "WFWorkflowIconGlyphNumber": glyph},
            "WFWorkflowImportQuestions": [], "WFWorkflowHasShortcutInputVariables": share,
            "WFWorkflowTypes": ["ActionExtension"] if share else ["NCWidget", "WatchKit"],
            "WFWorkflowInputContentItemClasses": ["WFStringContentItem", "WFURLContentItem"] if share else [],
            "WFWorkflowActions": actions}


def ask_shortcut(base_url: str, token: str) -> dict:
    """Spørg Jarvis: Bed om input → POST /api/phone-bridge/ask → vis 'text' fra svaret."""
    u_ask, u_post, u_get = (str(uuid.uuid4()).upper() for _ in range(3))
    return _base([
        {"WFWorkflowActionIdentifier": "is.workflow.actions.ask",
         "WFWorkflowActionParameters": {"UUID": u_ask, "WFAskActionPrompt": "Hvad vil du spørge Jarvis om?"}},
        _post(base_url.rstrip("/") + "/api/phone-bridge/ask", token, "text", _var_text(u_ask, "Provided Input"), u_post),
        {"WFWorkflowActionIdentifier": "is.workflow.actions.getvalueforkey", "WFWorkflowActionParameters": {
            "UUID": u_get, "WFDictionaryKey": "text",
            "WFInput": {"Value": {"OutputUUID": u_post, "OutputName": "Contents of URL", "Type": "ActionOutput"},
                        "WFSerializationType": "WFTextTokenAttachment"}}},
        {"WFWorkflowActionIdentifier": "is.workflow.actions.showresult",
         "WFWorkflowActionParameters": {"Text": _var_text(u_get, "Dictionary Value")}},
    ], share=False, glyph=59511, color=431817727)


def share_shortcut(base_url: str, token: str) -> dict:
    """Send til Jarvis (Del-arket): det delte → POST /api/phone-bridge/share → kort besked."""
    u_post = str(uuid.uuid4()).upper()
    return _base([
        _post(base_url.rstrip("/") + "/api/phone-bridge/share", token, "text", _var_text("", "Shortcut Input", "ExtensionInput"), u_post),
        {"WFWorkflowActionIdentifier": "is.workflow.actions.notification",
         "WFWorkflowActionParameters": {"WFNotificationActionTitle": "Jarvis", "WFNotificationActionBody": "Gemt i Jarvis"}},
    ], share=True, glyph=59446, color=4271458815)


def build_signed(workflow: dict, name: str, ctx) -> bytes:
    """Skriv genvejen som binær plist og lad macOS signere den. Kaster ActionError hvis signeringen ikke kan lade sig gøre."""
    from jarvis_mac.actions import ActionError
    with tempfile.TemporaryDirectory() as d:
        src, out = Path(d) / f"{name}-u.shortcut", Path(d) / f"{name}.shortcut"
        src.write_bytes(plistlib.dumps(workflow, fmt=plistlib.FMT_BINARY))
        try:
            ctx.sh(["shortcuts", "sign", "--mode", "anyone", "--input", str(src), "--output", str(out)], timeout=60)
        except ActionError as e:
            raise ActionError(f"Mac'en kunne ikke signere genvejen ({e}). Er du logget ind med dit Apple-ID på Mac'en?") from None
        if not out.exists() or out.stat().st_size == 0:
            raise ActionError("Signeringen gav ingen fil")
        return out.read_bytes()


def build_iphone_shortcuts(a, ctx):
    """Handling: byg begge genveje til én iPhone. args: base_url (https), token (jph_…)."""
    from jarvis_mac.actions import ActionError
    base, token = str(a.get("base_url", "")), str(a.get("token", ""))
    if not base.startswith("https://") or not token.startswith("jph_") or len(token) > 120:
        raise ActionError("Ugyldig adresse eller nøgle")
    return {"files": {
        "spoerg": base64.b64encode(build_signed(ask_shortcut(base, token), "Spørg Jarvis", ctx)).decode(),
        "send": base64.b64encode(build_signed(share_shortcut(base, token), "Send til Jarvis", ctx)).decode(),
    }}
