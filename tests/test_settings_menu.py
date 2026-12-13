import os
import re
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from app import create_app

PW = "test-password-123"


class SettingsMenuTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.app = create_app({"DATA_DIR": self.tmp.name, "TESTING": True})
        self.app.test_cli_runner().invoke(args=["create-admin", "--email", "admin@t.test", "--name", "Admin A", "--password", PW])
        self.admin = self.login("admin@t.test")
        self.post(self.admin, "/admin", action="create", role="senior", email="lola@t.test", name="Lola L",
                  member_no="L1", password=PW)
        self.lola = self.login("lola@t.test")

    def tearDown(self):
        self.tmp.cleanup()

    def post(self, c, url, **data):
        c.get("/history" if self.signed(c) else "/login")
        with c.session_transaction() as s:
            data["csrf"] = s.get("csrf", "")
        return c.post(url, data=data, content_type="multipart/form-data")

    def signed(self, c):
        with c.session_transaction() as s:
            return "uid" in s

    def login(self, email):
        c = self.app.test_client()
        self.post(c, "/login", email=email, password=PW)
        return c

    def header(self, c, path="/"):
        html = c.get(path).get_data(as_text=True)
        return re.search(r"<header>.*?</header>", html, re.S).group(0)

    def test_header_has_only_bell_and_dots_for_every_role(self):
        for c in (self.lola, self.admin):
            head = self.header(c)
            self.assertIn('class="quick"', head)
            self.assertIn('for="menu" class="dots"', head)
            self.assertIn('class="panel"', head)
            quick = re.search(r'<div class="quick">.*?</div>', head, re.S).group(0)
            self.assertIn("bell", quick)
            self.assertNotIn("Sign out", quick)

    def test_sign_out_and_profile_live_inside_the_panel(self):
        for c in (self.lola, self.admin):
            panel = self.header(c).split('<div class="panel">', 1)[1]
            self.assertIn("Sign out", panel)
            self.assertIn('class="me"', panel)

    def test_patient_panel_holds_history_and_account_and_tabs_stay_outside(self):
        head = self.header(self.lola)
        panel = head.split('<div class="panel">', 1)[1]
        self.assertIn('class="plinks"', panel)
        self.assertNotIn("AI Reader", panel)
        self.assertIn("AI Reader", head.split('<div class="panel">', 1)[0])

    def test_staff_panel_holds_the_whole_menu(self):
        panel = self.header(self.admin).split('<div class="panel">', 1)[1]
        for label in ("Dashboard", "Statistics", "Users", "Activity log"):
            self.assertIn(label, panel)

    def test_alarm_uses_a_soft_sound_file(self):
        html = self.lola.get("/").get_data(as_text=True)
        self.assertIn("data-chime=", html)
        r = self.lola.get("/static/chime.mp3")
        self.assertEqual(r.status_code, 200)
        self.assertLess(len(r.get_data()), 200_000)
        with open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static", "reminders.js")) as f:
            script = f.read()
        self.assertIn("showModal", script)
        self.assertNotIn("createOscillator", script)

    def test_service_worker_rings_for_doses_without_health_details(self):
        r = self.lola.get("/sw.js")
        text = r.get_data(as_text=True)
        self.assertIn("/reminders/alarms", text)
        self.assertIn("requireInteraction", text)
        self.assertNotIn("medicine:", text)

    def test_reminders_page_offers_phone_notifications(self):
        html = self.lola.get("/reminders").get_data(as_text=True)
        self.assertIn("push.js", html)
        self.assertIn("phone is locked", html)


if __name__ == "__main__":
    unittest.main()
