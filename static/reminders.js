(() => {
  const url = document.body.dataset.alarm;
  if (!url) return;
  const csrf = (document.querySelector('meta[name="csrf"]') || {}).content || "";
  const KEY = "kalinga-sound";
  const store = {
    get() { try { return localStorage.getItem(KEY) !== "off"; } catch (e) { return true; } },
    set(on) { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (e) {} }
  };

  let audio = null;
  let unlocked = false;
  let ringing = null;
  let overlay = null;
  let flash = 0;
  let timer = 0;
  let current = [];
  const baseTitle = document.title;
  const vibrate = pattern => {
    if (navigator.vibrate && navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate(pattern);
  };

  const sound = () => {
    if (!audio) {
      audio = new Audio(document.body.dataset.chime || "/static/chime.mp3");
      audio.preload = "auto";
      audio.loop = true;
    }
    return audio;
  };

  const unlock = () => {
    if (unlocked) return;
    const el = sound();
    el.muted = true;
    const tried = el.play();
    const settle = () => { el.pause(); el.currentTime = 0; el.muted = false; };
    if (tried && tried.then) {
      tried.then(() => { settle(); unlocked = true; const hint = document.getElementById("alarm-hint"); if (hint) hint.hidden = true; }).catch(() => { el.muted = false; });
    }
  };
  ["pointerdown", "keydown", "touchstart"].forEach(name => document.addEventListener(name, unlock, { passive: true }));

  const mediaCard = on => {
    if (!("mediaSession" in navigator)) return;
    try {
      if (on) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: "Time to take your medicine", artist: "Kalinga", artwork: [{ src: "/static/icon-192.png", sizes: "192x192", type: "image/png" }] });
        navigator.mediaSession.playbackState = "playing";
        ["pause", "stop"].forEach(action => navigator.mediaSession.setActionHandler(action, () => { if (audio) audio.pause(); }));
      } else {
        navigator.mediaSession.playbackState = "none";
        navigator.mediaSession.metadata = null;
      }
    } catch (e) {}
  };

  const startSound = () => {
    if (!store.get()) return;
    const el = sound();
    el.volume = 1;
    const tried = el.play();
    if (tried && tried.catch) tried.catch(() => {});
    mediaCard(true);
  };

  const stopSound = () => {
    if (audio) { audio.pause(); audio.currentTime = 0; }
    mediaCard(false);
  };

  const preview = () => {
    const el = sound();
    el.loop = false;
    el.currentTime = 0;
    const tried = el.play();
    if (tried && tried.catch) tried.catch(() => {});
    clearTimeout(preview.stop);
    preview.stop = setTimeout(() => { el.pause(); el.currentTime = 0; el.loop = true; }, 3200);
  };

  const stopRinging = () => {
    clearInterval(flash);
    flash = 0;
    document.title = baseTitle;
    stopSound();
    vibrate(0);
  };

  const phoneAlert = () => {
    if (!("Notification" in window) || Notification.permission !== "granted" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.ready.then(registration => registration.showNotification("Time to take your medicine", {
      body: "Open Kalinga to answer.", icon: "/static/icon-192.png", badge: "/static/icon-192.png", tag: "kalinga-dose",
      renotify: true, requireInteraction: true, vibrate: [300, 150, 300, 150, 600], data: { url: "/reminders" }
    })).catch(() => {});
  };

  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };

  const send = async (id, action, minutes) => {
    const body = new FormData();
    body.append("csrf", csrf);
    body.append("action", action);
    if (minutes) body.append("minutes", String(minutes));
    const resp = await fetch(`/reminders/doses/${id}/answer`, {
      method: "POST", body, credentials: "same-origin", headers: { "X-Requested-With": "fetch" }
    });
    if (!resp.ok) throw new Error("failed");
    return resp.json();
  };

  const close = () => {
    if (overlay) { try { if (overlay.close) overlay.close(); } catch (e) {} overlay.remove(); overlay = null; }
    ringing = null;
    stopRinging();
    document.body.classList.remove("alarming");
  };

  const answer = async (alarm, action, minutes, buttons) => {
    buttons.forEach(b => { b.disabled = true; });
    try {
      const result = await send(alarm.id, action, minutes);
      close();
      const note = document.getElementById("alarm-done");
      if (note) { note.textContent = result.message; note.hidden = false; setTimeout(() => { note.hidden = true; }, 6000); }
      if (document.querySelector(".doselist")) location.reload(); else poll();
    } catch (e) {
      buttons.forEach(b => { b.disabled = false; });
      const err = overlay && overlay.querySelector(".alarm-error");
      if (err) { err.textContent = "Could not save. Check your internet and try again."; err.hidden = false; }
    }
  };

  const show = (alarms) => {
    const alarm = alarms[0];
    if (ringing === alarm.id && overlay) {
      const more = overlay.querySelector(".alarm-more");
      more.textContent = alarms.length > 1 ? `${alarms.length - 1} more medicine${alarms.length > 2 ? "s" : ""} after this one` : "";
      return;
    }
    close();
    ringing = alarm.id;
    overlay = make("dialog", "alarm");
    overlay.setAttribute("role", "alertdialog");
    overlay.addEventListener("cancel", event => event.preventDefault());
    overlay.setAttribute("aria-labelledby", "alarm-title");
    const card = make("div", "alarm-card");
    const asked = !!alarm.asked_by;
    card.append(make("p", "alarm-kicker", asked ? `${alarm.asked_by} is checking on you` : (alarm.late ? "You may have missed this" : "Time to take your medicine")));
    card.append(make("p", "alarm-time", alarm.time));
    const title = make("h2", "", `${alarm.medicine}${alarm.dosage ? " " + alarm.dosage : ""}`);
    title.id = "alarm-title";
    card.append(title);
    if (alarm.amount) card.append(make("p", "alarm-amount", `Take ${alarm.amount}`));
    const extra = [alarm.meal, alarm.instructions].filter(Boolean).join(" · ");
    if (extra) card.append(make("p", "alarm-extra", extra));
    if (asked) card.append(make("p", "alarm-extra", alarm.note ? `Message: ${alarm.note}` : "Did you take it already?"));
    const actions = make("div", "alarm-actions");
    const buttons = [];
    const add = (text, cls, fn) => {
      const b = make("button", cls, text);
      b.type = "button";
      b.addEventListener("click", () => { unlock(); fn(buttons); });
      buttons.push(b); actions.append(b);
      return b;
    };
    const first = add(asked ? "Yes, I took it" : "I took it", "big", (bs) => answer(alarm, "taken", 0, bs));
    if (asked) {
      add("Not yet", "secondary big", (bs) => answer(alarm, "notyet", 0, bs));
    } else {
      add("Remind me in 10 minutes", "secondary big", (bs) => answer(alarm, "snooze", 10, bs));
      add("Skip this dose", "secondary big", (bs) => answer(alarm, "skipped", 0, bs));
    }
    card.append(actions);
    card.append(make("p", "alarm-error", ""));
    card.querySelector(".alarm-error").hidden = true;
    card.append(make("p", "alarm-more", alarms.length > 1 ? `${alarms.length - 1} more medicine${alarms.length > 2 ? "s" : ""} after this one` : ""));
    const hint = make("button", "linklike", "Tap here to turn on the alarm sound");
    hint.type = "button"; hint.id = "alarm-hint"; hint.hidden = unlocked || !store.get();
    hint.addEventListener("click", () => { unlock(); startSound(); });
    card.append(hint);
    overlay.append(card);
    const busy = document.getElementById("busy");
    if (busy) busy.hidden = true;
    document.body.append(overlay);
    if (overlay.showModal) { try { overlay.showModal(); } catch (e) { overlay.setAttribute("open", ""); } } else overlay.setAttribute("open", "");
    document.body.classList.add("alarming");
    first.focus({ preventScroll: true });
    unlock();
    startSound();
    vibrate([300, 150, 300, 150, 600]);
    let on = false;
    flash = setInterval(() => { on = !on; document.title = on ? "⏰ Time for your medicine" : baseTitle; }, 1000);
    if (document.hidden) phoneAlert();
  };

  const poll = async () => {
    clearTimeout(timer);
    let wait = 30000;
    try {
      const resp = await fetch(url, { cache: "no-store", credentials: "same-origin" });
      if (resp.status === 401 || resp.status === 403) return;
      if (resp.ok) {
        const data = await resp.json();
        current = data.alarms || [];
        wait = Math.max(15, data.every || 40) * 1000;
        if (current.length) show(current); else close();
      }
    } catch (e) {}
    timer = setTimeout(poll, wait);
  };

  const card = document.querySelector("[data-soundcard]");
  if (card) {
    card.hidden = false;
    const toggle = card.querySelector("[data-sound-toggle]");
    const paint = () => { toggle.textContent = store.get() ? "Sound is on. Tap to turn off" : "Sound is off. Tap to turn on"; };
    toggle.addEventListener("click", () => { store.set(!store.get()); paint(); unlock(); });
    card.querySelector("[data-sound-test]").addEventListener("click", () => { unlock(); preview(); });
    paint();
  }

  const done = make("p", "flash", "");
  done.id = "alarm-done"; done.hidden = true; done.setAttribute("role", "status");
  const main = document.querySelector("main");
  if (main) main.prepend(done);

  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
  window.addEventListener("focus", poll);
  window.addEventListener("pageshow", poll);
  window.addEventListener("online", poll);
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("message", poll);
  poll();
})();
