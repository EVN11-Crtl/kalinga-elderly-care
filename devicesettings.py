from flask import g, render_template


def register(app, h):
    @app.route("/settings")
    @h.need()
    def settings():
        checks = []
        if g.user["role"] == "admin":
            checks = [a for a in h.alert_list(True) if a.get("setup")]
        return render_template("settings.html", checks=checks)
