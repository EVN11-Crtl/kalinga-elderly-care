(function () {
  const card = document.getElementById("push");
  const meta = name => (document.querySelector('meta[name="' + name + '"]') || {}).content || "";
  const setMeta = (name, value) => { const tag = document.querySelector('meta[name="' + name + '"]'); if (tag) tag.content = value; };
  const decode = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const hash = async text => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))))
    .map(byte => byte.toString(16).padStart(2, "0")).join("");
  const remember = on => {
    try { on ? localStorage.setItem("kalinga-push", meta("push-user")) : localStorage.removeItem("kalinga-push"); } catch (e) { }
  };
  const remembered = () => { try { return localStorage.getItem("kalinga-push"); } catch (e) { return null; } };
  const keyText = (card && card.dataset.key) || meta("push-key");
  if (!keyText) return;
  const key = decode(keyText);
  const sameKey = sub => {
    const old = new Uint8Array(sub.options.applicationServerKey || []);
    return old.length === key.length && old.every((byte, i) => byte === key[i]);
  };
  const capable = window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window
    && "Notification" in window && !!(window.crypto && crypto.subtle);
  const eligible = () => capable && !!meta("push-user") && remembered() === meta("push-user")
    && Notification.permission === "granted";

  const sync = async registration => {
    let sub = await registration.pushManager.getSubscription();
    if (sub && sameKey(sub) && meta("push-on") === "1" && meta("push-device") === await hash(sub.endpoint)) return sub;
    if (sub && !sameKey(sub)) { await sub.unsubscribe(); sub = null; }
    sub = sub || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const resp = await fetch("/push/subscribe", { method: "POST", body: new URLSearchParams({ csrf: meta("csrf"), endpoint: sub.endpoint }) });
    if (!resp.ok || resp.redirected) throw new Error("not saved");
    setMeta("push-on", "1");
    setMeta("push-device", await hash(sub.endpoint));
    return sub;
  };
  const resync = () => { if (eligible()) navigator.serviceWorker.ready.then(sync).catch(() => { }); };

  if (!card) {
    resync();
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") resync(); });
    return;
  }

  const status = card.querySelector("[data-status]");
  const toggle = card.querySelector("[data-push-switch]");
  const probe = document.querySelector("[data-push-test]");
  const probeStatus = document.querySelector("[data-test-status]");
  const sentLine = document.querySelector("[data-delivery-sent]");
  const seenLine = document.querySelector("[data-delivery-seen]");
  const hintLine = document.querySelector("[data-delivery-hint]");

  const say = text => { status.textContent = text; };
  const show = isOn => {
    toggle.disabled = false;
    toggle.checked = isOn;
    if (probe) probe.disabled = !isOn;
    say(isOn ? "On for this device." : "Off for this device.");
  };
  const post = async (path, data) => {
    const resp = await fetch(path, { method: "POST", body: new URLSearchParams({ csrf: card.dataset.csrf, ...data }) });
    if (resp.redirected) { location.reload(); throw new Error("signed out"); }
    const answer = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(answer.error || answer.message || "That did not work. Reload the page and try again.");
    return answer;
  };

  const iphone = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const installed = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  if (!window.isSecureContext) return say("Notifications need the secure (https) address of the portal.");
  if (iphone && !installed) return say("On iPhone, first add the portal to your Home Screen (Share, then “Add to Home Screen”), open it from there, and come back to this page. Needs iOS 16.4 or newer.");
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    return say("This browser cannot show notifications from websites.");

  const blocked = "Notifications are blocked for this site. Allow them in your browser's site settings, then reload.";
  let worker;
  navigator.serviceWorker.ready.then(async registration => {
    worker = registration;
    if (Notification.permission === "denied") return say(blocked);
    let synced = false;
    if (eligible()) { try { await sync(worker); synced = true; } catch (e) { } }
    const sub = await worker.pushManager.getSubscription();
    const on = !!sub && sameKey(sub) && Notification.permission === "granted" && (synced || card.dataset.on === "1");
    if (on) remember(true);
    show(on);
  }).catch(() => say("Notifications could not start. Reload the page."));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && worker) resync(); });

  const turnOn = async () => {
    if (await Notification.requestPermission() !== "granted") { toggle.checked = false; return say(blocked); }
    say("Turning on…");
    let sub = await worker.pushManager.getSubscription();
    if (sub && !sameKey(sub)) { await sub.unsubscribe(); sub = null; }
    try {
      sub = sub || await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    } catch (e) {
      throw new Error("The browser could not reach its notification service. Check the internet connection and try again.");
    }
    await post("/push/subscribe", { endpoint: sub.endpoint });
    setMeta("push-on", "1");
    setMeta("push-device", await hash(sub.endpoint));
    remember(true);
    show(true);
  };
  const turnOff = async () => {
    await post("/push/unsubscribe", {});
    const sub = await worker.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
    setMeta("push-on", "0");
    setMeta("push-device", "");
    remember(false);
    show(false);
  };
  toggle.addEventListener("change", async () => {
    const wanted = toggle.checked;
    toggle.disabled = true;
    try { await (wanted ? turnOn() : turnOff()); } catch (e) { toggle.checked = !wanted; say(e.message); }
    if (Notification.permission !== "denied") toggle.disabled = false;
  });

  const wait = ms => new Promise(done => setTimeout(done, ms));
  const paint = state => {
    sentLine.textContent = "Last message sent to this phone: " + state.sent + ".";
    seenLine.textContent = "Last message received by this phone: " + state.seen + ".";
    hintLine.textContent = state.hint || "";
    hintLine.hidden = !state.hint;
  };
  if (probe) probe.addEventListener("click", async () => {
    probe.disabled = true;
    probeStatus.textContent = "Sending…";
    try {
      const answer = await post("/push/test", {});
      probeStatus.textContent = answer.message + " Lock the screen or open another app to watch it arrive.";
      let state = null;
      for (let round = 0; round < 15; round++) {
        await wait(3000);
        const resp = await fetch("/push/status", { cache: "no-store" });
        if (!resp.ok || resp.redirected) break;
        state = await resp.json();
        paint(state);
        if (state.arrived) break;
      }
      probeStatus.textContent = state && state.arrived
        ? "It reached this phone."
        : "It was sent but has not reached this phone yet. See the tips above.";
    } catch (e) { probeStatus.textContent = e.message; }
    probe.disabled = !toggle.checked;
  });
})();
