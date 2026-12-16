(() => {
  const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const MEALS = { before: ", before meals", after: ", after meals", with: ", with food" };
  const label = (hhmm) => {
    const h = parseInt(hhmm.slice(0, 2), 10);
    return `${h % 12 || 12}:${hhmm.slice(3, 5)} ${h >= 12 ? "PM" : "AM"}`;
  };
  const words = (parts) => parts.length <= 2 ? parts.join(" and ") : parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
  const dayText = (value) => {
    const d = new Date(value + "T00:00:00");
    return isNaN(d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };

  const setup = (box) => {
    const p = box.dataset.prefix || "";
    const field = (name) => box.querySelector(`[name="${p}${name}"]`);
    const rows = box.querySelector("[data-times]");
    const every = box.querySelector("[data-everyday]");
    const week = box.querySelector("[data-weekdays]");
    const out = box.querySelector("[data-summary]");

    const times = () => [...rows.querySelectorAll("input[data-timeval]")].map(i => i.value).filter(Boolean)
      .filter((v, i, all) => all.indexOf(v) === i).sort();

    const summary = () => {
      const amount = field("amount").value.trim();
      const name = [field("medicine").value.trim(), field("dosage").value.trim()].filter(Boolean).join(" ");
      const what = amount && name ? `${amount} of ${name}` : (amount || name || "your medicine");
      const t = times();
      const when = t.length ? words(t.map(label)) : "the times you choose";
      let every_ = "every day";
      if (!every.checked) {
        const picked = [...week.querySelectorAll("input:checked")].map(i => WEEK[+i.value]);
        every_ = picked.length ? "on " + words(picked) : "on the days you choose";
      }
      const meal = box.querySelector(`input[name="${p}meal"]:checked`);
      let text = `Take ${what} at ${when}, ${every_}${meal ? (MEALS[meal.value] || "") : ""}.`;
      const end = field("end_date").value;
      if (end) { const e = dayText(end); if (e) text += ` Until ${e}.`; }
      out.textContent = text;
    };

    const syncRemove = () => {
      const all = rows.querySelectorAll(".timerow");
      all.forEach(r => { r.querySelector("[data-remove-time]").hidden = all.length < 2; });
    };

    const option = (value, text, chosen) => {
      const o = document.createElement("option");
      o.value = value; o.textContent = text; o.selected = chosen;
      return o;
    };
    const select = (name, text) => {
      const el = document.createElement("select");
      el.setAttribute(name, ""); el.setAttribute("aria-label", text);
      return el;
    };
    const readRow = (row) => {
      const h = parseInt(row.querySelector("[data-h]").value, 10) % 12;
      const pm = row.querySelector("[data-ap]").dataset.value === "PM";
      return String(h + (pm ? 12 : 0)).padStart(2, "0") + ":" + row.querySelector("[data-m]").value;
    };
    const addRow = (value) => {
      const hour = parseInt(value.slice(0, 2), 10);
      const row = document.createElement("div");
      row.className = "timerow";
      const hidden = document.createElement("input");
      hidden.type = "hidden"; hidden.name = p + "time"; hidden.value = value; hidden.setAttribute("data-timeval", "");
      const clock = document.createElement("div");
      clock.className = "clock"; clock.setAttribute("role", "group");
      clock.setAttribute("aria-label", "Time " + (rows.children.length + 1));
      const h = select("data-h", "Hour");
      for (let i = 1; i <= 12; i++) h.append(option(String(i), String(i), (hour % 12 || 12) === i));
      const colon = document.createElement("span");
      colon.textContent = ":"; colon.setAttribute("aria-hidden", "true");
      const m = select("data-m", "Minutes");
      for (let i = 0; i < 60; i++) { const t = String(i).padStart(2, "0"); m.append(option(t, t, t === value.slice(3, 5))); }
      const ap = document.createElement("div");
      ap.className = "ampm"; ap.setAttribute("role", "group"); ap.setAttribute("aria-label", "AM or PM");
      ap.setAttribute("data-ap", ""); ap.dataset.value = hour < 12 ? "AM" : "PM";
      ["AM", "PM"].forEach(v => {
        const b = document.createElement("button");
        b.type = "button"; b.dataset.v = v; b.textContent = v;
        b.setAttribute("aria-pressed", String(ap.dataset.value === v));
        ap.append(b);
      });
      clock.append(h, colon, m, ap);
      const remove = document.createElement("button");
      remove.type = "button"; remove.className = "secondary small"; remove.textContent = "Remove";
      remove.setAttribute("data-remove-time", "");
      row.append(hidden, clock, remove);
      rows.append(row);
      syncRemove();
      return h;
    };

    const setTimes = (list) => {
      rows.textContent = "";
      list.forEach(addRow);
    };

    box.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || !box.contains(button)) return;
      const half = button.closest("[data-ap]");
      if (half) {
        half.dataset.value = button.dataset.v;
        half.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b === button)));
        const row = half.closest(".timerow");
        row.querySelector("[data-timeval]").value = readRow(row);
        summary();
        return;
      }
      if (button.hasAttribute("data-add-time")) {
        const last = times().pop() || "08:00";
        const hour = (parseInt(last.slice(0, 2), 10) + 4) % 24;
        addRow(String(hour).padStart(2, "0") + last.slice(2)).focus();
        summary();
      } else if (button.hasAttribute("data-remove-time")) {
        button.closest(".timerow").remove();
        syncRemove(); summary();
      } else if (button.dataset.preset) {
        setTimes(button.dataset.preset.split(","));
        summary();
      }
    });

    every.addEventListener("change", () => { week.hidden = every.checked; summary(); });
    const changed = (event) => {
      const row = event.target.closest(".timerow");
      if (row && event.target.matches("select")) row.querySelector("[data-timeval]").value = readRow(row);
      summary();
    };
    box.addEventListener("input", changed);
    box.addEventListener("change", changed);
    syncRemove();
    summary();
  };

  document.querySelectorAll("[data-remfields]").forEach(setup);

  document.querySelectorAll("[data-use]").forEach((box) => {
    const body = box.closest("fieldset").querySelector("[data-itembody]");
    const apply = () => {
      body.classList.toggle("off", !box.checked);
      body.querySelectorAll("input, button, select").forEach(el => { el.disabled = !box.checked; });
    };
    box.addEventListener("change", apply);
    apply();
  });
})();
