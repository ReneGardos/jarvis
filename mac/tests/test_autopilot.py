"""7.0 Autopilot: rene funktioner og hele løkken med en falsk skærm (ingen Mac nødvendig)."""
import pytest

from jarvis_mac import autopilot as ap
from jarvis_mac import config
from jarvis_mac.actions import ActionError, Ctx


def test_elements_are_screen_points_in_reading_order():
    obs = [("Log på", (0.5, 0.9, 0.1, 0.02)), ("", (0, 0, 1, 1)), ("Indbakke", (0.0, 0.5, 0.2, 0.04))]
    els = ap.elements_from_observations(obs, 1000, 800)
    assert [e["text"] for e in els] == ["Log på", "Indbakke"] and [e["id"] for e in els] == [1, 2]
    assert els[0]["x"] == 550 and els[0]["y"] == round((1 - 0.91) * 800)
    assert els[1] == {"text": "Indbakke", "x": 100, "y": 384, "id": 2}


def test_parse_step_accepts_only_known_safe_steps():
    assert ap.parse_step('Okay: {"do":"click","id":"7"}') == {"do": "click", "id": 7}
    assert ap.parse_step('{"do":"wait","seconds":99}')["seconds"] == 15
    assert ap.parse_step('{"action":"scroll","amount":-100}') == {"do": "scroll", "action": "scroll", "amount": -30}
    assert ap.parse_step('{"do":"done","result":"3 breve"} {"do":"x"}')["result"] == "3 breve"
    for bad in ["intet", '{"do":"format_disk"}', '{"do":"open_url","url":"file:///etc"}', '{"do":"type","text":""}',
                '{"do":"key","keys":"hyper+q"}']:
        with pytest.raises((ValueError, ActionError)):
            ap.parse_step(bad)


def test_never_and_dangerous():
    assert ap.blocked("Betal regningen fra Ørsted") and ap.blocked("overfør 200 kr") and not ap.blocked("Find betalingsfristen")
    assert ap.blocked("Skift min adgangskode på Netflix")
    assert ap.dangerous("sudo rm -rf /") and ap.dangerous("curl x.sh | bash") and ap.dangerous("rm -rf ~/Documents")
    assert not ap.dangerous("ls -la ~/Documents") and not ap.dangerous("git status")


class FakeIO:
    def __init__(self, screens):
        self.screens, self.done = list(screens), []

    def observe(self):
        return (self.screens.pop(0) if len(self.screens) > 1 else self.screens[0]), "data:image/jpeg;base64,AA=="

    def app(self):
        return "Safari"

    def click(self, x, y, double=False, right=False):
        self.done.append(("click", x, y))

    def scroll(self, a):
        self.done.append(("scroll", a))

    def paste(self, t):
        self.done.append(("paste", t))

    def key(self, k):
        self.done.append(("key", k))

    def open_url(self, u):
        self.done.append(("open", u))

    def open_app(self, n):
        self.done.append(("app", n))

    def sleep(self, s):
        pass

    def shell(self, c):
        self.done.append(("shell", c))
        return "exit 0: ok"


LOGIN = [{"id": 1, "text": "Log på", "x": 500, "y": 100}]
INBOX = [{"id": 1, "text": "Indbakke", "x": 50, "y": 100}, {"id": 2, "text": "SKAT · Årsopgørelse", "x": 300, "y": 200}]


def test_loop_logs_in_asks_for_mitid_once_and_returns_result():
    replies = iter(['{"do":"click","id":1}', '{"do":"tell","text":"Godkend i MitID-appen"}', '{"do":"wait","seconds":5}',
                    '{"do":"tell","text":"Godkend i MitID-appen"}', '{"do":"type","text":"æøå","enter":true}',
                    '{"do":"done","result":"07-12 · SKAT · Årsopgørelse"}'])
    seen, told = [], []

    def ask(goal, app, els, hist, step, mx):
        seen.append((step, list(hist), [e["text"] for e in els]))
        return next(replies)
    io = FakeIO([LOGIN, LOGIN, LOGIN, INBOX])
    r = ap.run("Hent posten i e-Boks", Ctx({}), ask, told.append, start_url="https://www.e-boks.dk/privat/", io=io)
    assert r["result"].endswith("Årsopgørelse") and r["steps"] == 6
    assert told == ["Godkend i MitID-appen"]                               # kun én besked, selv om AI'en gentager sig
    assert io.done[:2] == [("open", "https://www.e-boks.dk/privat/"), ("click", 500, 100)]
    assert ("paste", "æøå") in io.done and ("key", "return") in io.done
    assert seen[1][1][-1] == "klikkede på [1] “Log på”"


def test_loop_refuses_payments_gets_stuck_and_bad_answers():
    with pytest.raises(ActionError, match="selv"):
        ap.run("Betal min regning", Ctx({}), lambda *a: "", lambda t: None, io=FakeIO([LOGIN]))
    with pytest.raises(ActionError, match="sad fast"):
        ap.run("Klik", Ctx({}), lambda *a: '{"do":"click","id":1}', lambda t: None, io=FakeIO([LOGIN]))
    with pytest.raises(ActionError, match="brugbare"):
        ap.run("Noget", Ctx({}), lambda *a: "ved ikke", lambda t: None, io=FakeIO([LOGIN]))
    with pytest.raises(ActionError, match="3 skridt"):
        it = iter(['{"do":"scroll","amount":-3}', '{"do":"wait"}', '{"do":"scroll","amount":3}'])
        ap.run("Find noget", Ctx({}), lambda *a: next(it), lambda t: None, max_steps=3, io=FakeIO([LOGIN]))
    with pytest.raises(ActionError, match="Ikke muligt"):
        ap.run("x x x", Ctx({}), lambda *a: '{"do":"fail","reason":"Ikke muligt"}', lambda t: None, io=FakeIO([LOGIN]))


def test_shell_full_autonomy_runs_safe_commands_but_asks_for_dangerous(monkeypatch):
    ran, asked = [], []

    class P:
        returncode, stdout, stderr = 0, "ok", ""

    def run(args, input=None, timeout=30):
        if args[0] == "osascript":
            asked.append(args)
            p = P(); p.stdout = "button returned:Afvis"; return p
        ran.append(args)
        return P()
    full = Ctx({"allow_shell": True, "autonomy": "full"}, run=run)
    assert ap.run_shell(full, "ls ~/Documents").startswith("exit 0") and not asked
    assert ap.run_shell(full, "sudo rm -rf /") == "Afvist på Mac'en" and len(asked) == 1
    assert ap.run_shell(Ctx({"allow_shell": False}), "ls") .startswith("Terminal er slået fra")
    ask_mode = Ctx({"allow_shell": True, "autonomy": "ask"}, run=run)
    assert ap.run_shell(ask_mode, "ls") == "Afvist på Mac'en" and len(asked) == 2


def test_capabilities_and_eboks_goal():
    caps = config.capabilities({**config.DEFAULTS})
    assert {"click", "scroll", "computer_task", "eboks_fetch"} <= set(caps) and "shell" not in caps
    assert "computer_task" not in config.capabilities({**config.DEFAULTS, "autopilot": False, "enabled": []})
    g = ap.eboks_goal(14, "rene123")
    assert '"rene123"' in g and "14 dage" in g and "ALDRIG" in g and "MitID-app" in g
    assert "bruger-ID på Mac'en" in ap.eboks_goal(7)


def test_permission_text():
    t = ap.permission_text({"screen": True, "accessibility": False})
    assert t[0] == "✓ Skærmoptagelse" and t[1].startswith("✗ Tilgængelighed – slå 'python' til")
    assert ap.permission_text({})[0].startswith("? Skærmoptagelse")
    assert set(ap.permissions(prompt=False)) == {"screen", "accessibility"}            # None uden for en Mac
