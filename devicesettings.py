import re
from datetime import datetime, timezone

from flask import Response, g, jsonify, render_template, request

import reminders

PUSH_COOKIE = "kalinga_push"
DAYS = ("MO", "TU", "WE", "TH", "FR", "SA", "SU")
STAMP = "%Y-%m-%d %H:%M:%S"


def when(text):
    try:
        moment = datetime.strptime(text, STAMP)
    except (TypeError, ValueError):
        return None
    return moment.strftime("%b %d, %I:%M %p").replace(" 0", " ")


def fold(line):
    out = []
    while len(line.encode()) > 74:
        cut = 74
        while len(line[:cut].encode()) > 74:
            cut -= 1
        out.append(line[:cut])
        line = " " + line[cut:]
    out.append(line)
    return "\r\n".join(out)


def escape(text):
    return re.sub(r"([,;\\])", r"\\\1", str(text or "")).replace("\n", " ")


def calendar(rows, stamp):
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kalinga Elderly Care//Reminders//EN", "CALSCALE:GREGORIAN",
             "X-WR-CALNAME:Kalinga medicine reminders"]
    for r in rows:
        days = reminders.days_of(r)
        what = " ".join(x for x in (r["medicine"], r["dosage"]) if x)
        rule = "FREQ=DAILY" if days is None else "FREQ=WEEKLY;BYDAY=" + ",".join(DAYS[d] for d in sorted(days))
        if r["end_date"]:
            rule += ";UNTIL=" + str(r["end_date"]).replace("-", "") + "T235959"
        for t in reminders.times_of(r):
            lines += ["BEGIN:VEVENT", f"UID:kalinga-{r['id']}-{t.replace(':', '')}@kalinga", f"DTSTAMP:{stamp}",
                      f"DTSTART:{str(r['start_date']).replace('-', '')}T{t.replace(':', '')}00", "DURATION:PT10M",
                      f"RRULE:{rule}", f"SUMMARY:{escape('Time to take your medicine: ' + what)}",
                      "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT0S", "DESCRIPTION:Time to take your medicine",
                      "END:VALARM", "END:VEVENT"]
    lines.append("END:VCALENDAR")
    return "\r\n".join(fold(x) for x in lines) + "\r\n"


def register(app, h):
    def mine():
        return h.q("SELECT * FROM reminders WHERE user_id=? AND active=1 ORDER BY id", g.user["id"])

    def delivery_for(device):
        row = device and h.one("SELECT s.digest, l.sent_at, l.status, l.seen_at FROM push_subs s "
                               "LEFT JOIN push_log l ON l.digest=s.digest WHERE s.digest=? AND s.user_id=?",
                               device, g.user["id"])
        if not row:
            return {"on": False, "sent": "nothing yet", "seen": "nothing yet", "hint": None, "arrived": False}
        sent, seen = when(row["sent_at"]), when(row["seen_at"])
        hint = None
        if not sent:
            sent = "nothing yet"
        elif row["status"] is not None and not 200 <= int(row["status"]) < 300:
            sent += ", but the notification service refused it"
            hint = "Turn Phone notifications off, then on again."
        else:
            sent += ", accepted by the notification service"
        if not seen:
            seen = "nothing yet"
        arrived = bool(row["sent_at"] and row["seen_at"] and row["seen_at"] >= row["sent_at"])
        if row["sent_at"] and not arrived and not hint:
            hint = ("The message was sent but did not reach this phone. In your phone settings, allow notifications "
                    "for your browser, turn off silent mode, and set the browser's battery use to Unrestricted.")
        return {"on": True, "sent": sent, "seen": seen, "hint": hint, "arrived": arrived}

    @app.route("/push/status")
    @h.need()
    def push_status():
        return jsonify(delivery_for(request.cookies.get(PUSH_COOKIE)))

    @app.route("/settings")
    @h.need()
    def settings():
        checks = []
        if g.user["role"] == "admin":
            checks = [a for a in h.alert_list(True) if a.get("setup")]
        return render_template("settings.html", checks=checks, delivery=delivery_for(request.cookies.get(PUSH_COOKIE)),
                               reminder_count=len(mine()),
                               email_ready=h.box.mail_ready(), sms_ready=h.box.sms_ready())

    @app.route("/reminders/calendar.ics")
    @h.need()
    def reminders_calendar():
        body = calendar(mine(), datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"))
        return Response(body, mimetype="text/calendar", headers={
            "Content-Disposition": 'attachment; filename="kalinga-reminders.ics"', "Cache-Control": "no-store"})
