"""iPhone-genveje bygget og signeret på Mac'en, og selvopdatering – testet uden Mac (falsk `shortcuts`/`git`)."""
import base64
import plistlib
import subprocess
import sys

import pytest

from jarvis_mac import actions, shortcuts, update
from jarvis_mac.actions import Ctx


def runner(calls, fail_sign=False, heads=("aaa111", "bbb222")):
    seq = list(heads)

    def run(args, input=None, timeout=30):
        calls.append(list(args))
        if args[0] == "shortcuts":
            if fail_sign:
                return subprocess.CompletedProcess(args, 1, "", "Error: not signed in")
            out = args[args.index("--output") + 1]
            src = open(args[args.index("--input") + 1], "rb").read()
            open(out, "wb").write(b"AEA1" + src)              # "signeret" = noget andet end input
            return subprocess.CompletedProcess(args, 0, "", "")
        if args[:2] == ["git", "-C"] and args[3] == "rev-parse":
            return subprocess.CompletedProcess(args, 0, seq.pop(0) if seq else heads[-1], "")
        return subprocess.CompletedProcess(args, 0, "", "")
    return run


def test_ask_shortcut_posts_the_input_with_the_phone_key_and_shows_the_answer():
    wf = shortcuts.ask_shortcut("https://jarvis.example.dk/", "jph_abc")
    acts = wf["WFWorkflowActions"]
    assert [a["WFWorkflowActionIdentifier"] for a in acts] == ["is.workflow.actions.ask", "is.workflow.actions.downloadurl",
                                                             "is.workflow.actions.getvalueforkey", "is.workflow.actions.showresult"]
    post = acts[1]["WFWorkflowActionParameters"]
    assert post["WFURL"] == "https://jarvis.example.dk/api/phone-bridge/ask" and post["WFHTTPMethod"] == "POST"
    hdr = post["WFHTTPHeaders"]["Value"]["WFDictionaryFieldValueItems"][0]
    assert hdr["WFKey"]["Value"]["string"] == "Authorization" and hdr["WFValue"]["Value"]["string"] == "Bearer jph_abc"
    body = post["WFJSONValues"]["Value"]["WFDictionaryFieldValueItems"][0]
    att = body["WFValue"]["Value"]["attachmentsByRange"]["{0, 1}"]
    assert body["WFKey"]["Value"]["string"] == "text" and att["OutputUUID"] == acts[0]["WFWorkflowActionParameters"]["UUID"]
    assert acts[2]["WFWorkflowActionParameters"]["WFInput"]["Value"]["OutputUUID"] == post["UUID"]
    share = shortcuts.share_shortcut("https://jarvis.example.dk", "jph_abc")
    assert share["WFWorkflowTypes"] == ["ActionExtension"] and "WFURLContentItem" in share["WFWorkflowInputContentItemClasses"]
    plistlib.loads(plistlib.dumps(wf, fmt=plistlib.FMT_BINARY))          # gyldig binær plist


def test_mac_signs_both_shortcuts_and_refuses_bad_input():
    calls = []
    c = Ctx(cfg={"enabled": [], "_test_mac": True, "android": False}, run=runner(calls))
    ok, res, err = actions.execute("iphone_shortcuts", {"base_url": "https://jarvis.example.dk", "token": "jph_x"}, c)
    assert ok, err
    for k in ("spoerg", "send"):
        raw = base64.b64decode(res["files"][k])
        assert raw.startswith(b"AEA1") and plistlib.loads(raw[4:])["WFWorkflowActions"]
    assert sum(1 for x in calls if x[:4] == ["shortcuts", "sign", "--mode", "anyone"]) == 2
    ok, _, err = actions.execute("iphone_shortcuts", {"base_url": "http://x", "token": "jph_x"}, c)
    assert not ok and "Ugyldig" in err
    c2 = Ctx(cfg={"enabled": [], "_test_mac": True, "android": False}, run=runner([], fail_sign=True))
    ok, _, err = actions.execute("iphone_shortcuts", {"base_url": "https://x.dk", "token": "jph_x"}, c2)
    assert not ok and "Apple-ID" in err


def test_self_update_pulls_installs_and_asks_for_restart(tmp_path):
    repo = tmp_path / "jarvis"
    (repo / ".git").mkdir(parents=True)
    (repo / "mac").mkdir()
    (repo / "mac" / "pyproject.toml").write_text("[project]\n")
    calls = []
    c = Ctx(cfg={"repo_dir": str(repo)}, run=runner(calls))
    assert update.newer("1.6.0", "1.5.0") and not update.newer("1.5.0", "1.5.0") and not update.newer("", "1.0")
    assert update.maybe_update(c.cfg, "1.6.0", "1.5.0", c) is True
    assert ["git", "-C", str(repo), "pull", "--ff-only", "-q"] in calls
    assert any(x[:4] == [sys.executable, "-m", "pip", "install"] for x in calls)
    calls.clear()
    same = Ctx(cfg={"repo_dir": str(repo)}, run=runner(calls, heads=("ccc", "ccc")))
    assert update.self_update({}, same)["updated"] is False and not any("pip" in x for x in calls)
    assert update.maybe_update({**c.cfg, "auto_update": False}, "9.9", "1.0", c) is False
    with pytest.raises(Exception):
        update.self_update({}, Ctx(cfg={"repo_dir": str(tmp_path / "nope")}, run=runner([])))
