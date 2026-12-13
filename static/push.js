
(function () {
  const card = document.getElementById("push");
  const meta = name => (document.querySelector('meta[name="' + name + '"]') || {}).content || "";
  const decode = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
  const remember = on => {
    try { on ? localStorage.setItem("kalinga-push", meta("push-user")) : localStorage.removeItem("kalinga-push"); } catch (e) { }
  };
  const remembered = () => { try { return localStorage.getItem("kalinga-push"); } catch (e) { return null; } };
  if (!card) {
    const user = meta("push-user");
    if (!user || remembered() !== user || !meta("push-key")) return;
    if (!window.isSecureContext || !("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return;
    if (Notification.permission !== "granted") return;
    const wanted = decode(meta("push-key"));
    navigator.serviceWorker.ready.then(async registration => {
      let sub = await registration.pushManager.getSubscription();
      const old = sub ? new Uint8Array(sub.options.applicationServerKey || []) : [];
      const fine = sub && old.length === wanted.length && old.every((byte, i) => byte === wanted[i]);
      if (fine && meta("push-on") === "1") return;
      if (sub && !fine) { await sub.unsubscribe(); sub = null; }
      sub = sub || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
      await fetch("/push/subscribe", { method: "POST", body: new URLSearchParams({ csrf: meta("csrf"), endpoint: sub.endpoint }) });
    }).catch(() => { });
    return;
  }
  const status = card.querySelector("[data-status]");
  const toggle = card.querySelector("[data-push-switch]");

  const say = text => { status.textContent = text; };
  const show = isOn => {
    toggle.disabled = false;
    toggle.checked = isOn;
    say(isOn ? "On for this device." : "Off for this device.");
  };
  const post = async (path, data) => {
    const resp = await fetch(path, { method: "POST", body: new URLSearchParams({ csrf: card.dataset.csrf, ...data }) });
    if (resp.redirected) { location.reload(); throw new Error("signed out"); }
    const answer = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(answer.error || answer.message || "That did not work. Reload the page and try again.");
    return answer;
  };
  const key = decode(card.dataset.key);
  const sameKey = sub => {
    const old = new Uint8Array(sub.options.applicationServerKey || []);
    return old.length === key.length && old.every((byte, i) => byte === key[i]);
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
    const sub = await worker.pushManager.getSubscription();
    const on = card.dataset.on === "1" && !!sub && sameKey(sub) && Notification.permission === "granted";
    if (on) remember(true);
    show(on);
  }).catch(() => say("Notifications could not start. Reload the page."));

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
    remember(true);
    show(true);
  };
  const turnOff = async () => {
    await post("/push/unsubscribe", {});
    const sub = await worker.pushManager.getSubscription();
    if (sub) await sub.unsubscribe();
    remember(false);
    show(false);
  };
  toggle.addEventListener("change", async () => {
    const wanted = toggle.checked;
    toggle.disabled = true;
    try { await (wanted ? turnOn() : turnOff()); } catch (e) { toggle.checked = !wanted; say(e.message); }
    if (Notification.permission !== "denied") toggle.disabled = false;
  });
})();
