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

    def test_service_worker_names_the_kind_of_update_without_health_details(self):
        text = self.lola.get("/sw.js").get_data(as_text=True)
        self.assertIn("/notifications/latest", text)
        self.assertIn("requireInteraction", text)
        self.assertNotIn("medicine:", text)

    def test_latest_notification_gives_a_headline_not_names(self):
        r = self.lola.get("/notifications/latest")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()["title"], "")

    def test_settings_page_has_switches_and_no_test_button(self):
        for c in (self.lola, self.admin):
            html = c.get("/settings").get_data(as_text=True)
            self.assertIn("push.js", html)
            self.assertIn("data-push-switch", html)
            self.assertNotIn("Send a test", html)
            self.assertIn("Account and privacy", html)
        self.assertIn("data-sound-switch", self.lola.get("/settings").get_data(as_text=True))
        self.assertIn("System checks", self.admin.get("/settings").get_data(as_text=True))
        self.assertNotIn("System checks", self.lola.get("/settings").get_data(as_text=True))

    def test_reminders_page_points_to_settings_instead_of_cards(self):
        html = self.lola.get("/reminders").get_data(as_text=True)
        self.assertNotIn("data-soundcard", html)
        self.assertNotIn('id="push"', html)
        self.assertIn('href="/settings"', html)

    def test_popup_and_toast_sit_outside_the_page_container(self):
        html = self.lola.get("/").get_data(as_text=True)
        self.assertGreater(html.index('id="toast"'), html.index("</main>"))
        page_end = html.index("</footer>")
        self.assertGreater(html.index('id="toast"'), page_end)

    def test_setup_notices_move_from_dashboard_to_settings(self):
        dash = self.admin.get("/").get_data(as_text=True)
        self.assertNotIn("Privacy details are not filled in", dash)
        self.assertIn("Privacy details are not filled in", self.admin.get("/settings").get_data(as_text=True))
        self.assertIn("Privacy details are not filled in", self.admin.get("/admin/alerts").get_data(as_text=True))

    def test_medicine_today_card_has_no_clock_chip(self):
        html = self.admin.get("/").get_data(as_text=True)
        head = html.split("Medicine reminders today", 1)[0][-200:]
        self.assertNotIn('class="chip"', head)

    def test_calendar_file_carries_each_reminder_time_with_an_alarm(self):
        self.post(self.lola, "/reminders/new", medicine="Losartan", dosage="50 mg", amount="1 tablet", every_day="1",
                  time=["08:00", "20:00"], meal="after", start_date="2026-12-10", end_date="", instructions="")
        self.assertIn("Download calendar alarms", self.lola.get("/settings").get_data(as_text=True))
        r = self.lola.get("/reminders/calendar.ics")
        self.assertEqual(r.status_code, 200)
        self.assertIn("text/calendar", r.headers["Content-Type"])
        text = r.get_data(as_text=True)
        self.assertEqual(text.count("BEGIN:VEVENT"), 2)
        self.assertEqual(text.count("BEGIN:VALARM"), 2)
        self.assertIn("DTSTART:20261210T080000", text)
        self.assertIn("DTSTART:20261210T200000", text)
        self.assertIn("RRULE:FREQ=DAILY", text)
        self.assertIn("Time to take your medicine: Losartan 50 mg", text)
        self.assertNotIn("Lola", text)

    def test_calendar_file_is_private_to_the_signed_in_person(self):
        self.post(self.lola, "/reminders/new", medicine="Losartan", dosage="50 mg", amount="1 tablet", every_day="1",
                  time=["08:00"], meal="", start_date="2026-12-10", end_date="", instructions="")
        self.assertNotIn("Losartan", self.admin.get("/reminders/calendar.ics").get_data(as_text=True))
        self.assertNotIn("Download calendar alarms", self.admin.get("/settings").get_data(as_text=True))
        self.assertEqual(self.app.test_client().get("/reminders/calendar.ics").status_code, 302)

    def test_long_calendar_lines_are_folded(self):
        import devicesettings
        folded = devicesettings.fold("SUMMARY:" + "x" * 200)
        self.assertTrue(all(len(line) <= 75 for line in folded.split("\r\n")))


    def test_reminder_form_uses_a_12_hour_picker_and_never_the_24_hour_input(self):
        html = self.lola.get("/reminders/new").get_data(as_text=True)
        self.assertNotIn('type="time"', html)
        self.assertIn('data-timeval', html)
        self.assertIn('<option value="AM" selected>AM</option>', html)
        self.assertIn('name="time" value="08:00"', html)

    def test_picker_shows_afternoon_times_as_pm(self):
        self.post(self.lola, "/reminders/new", medicine="Losartan", dosage="50 mg", amount="1 tablet", every_day="1",
                  time=["20:05"], meal="", start_date="2026-12-10", end_date="", instructions="")
        rid = re.search(r'/reminders/(\d+)/edit', self.lola.get("/reminders").get_data(as_text=True))
        page = self.lola.get(f"/reminders/{rid.group(1)}/edit").get_data(as_text=True)
        self.assertIn('name="time" value="20:05"', page)
        self.assertIn('<option value="8" selected>8</option>', page)
        self.assertIn('<option value="05" selected>05</option>', page)
        self.assertIn('<option value="PM" selected>PM</option>', page)

    def test_chat_times_use_12_hours(self):
        import chat
        self.assertEqual(chat.clock12("2026-12-13 14:05:09"), "2:05 PM")
        self.assertEqual(chat.clock12("2026-12-13 00:30:00"), "12:30 AM")
        self.assertEqual(chat.clock12("2026-12-13 12:00:00"), "12:00 PM")


if __name__ == "__main__":
    unittest.main()
