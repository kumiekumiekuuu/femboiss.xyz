const $ = (s) => document.querySelector(s);
const statusEl = $("#status");
let deferredInstall = null;
let registration = null;

const DEFAULT_CATS = { announcements: true, events: true, daily_yuri: false, bump_crew: false };

function loadCats() {
  try { return Object.assign({}, DEFAULT_CATS, JSON.parse(localStorage.getItem("fo_cats") || "{}")); }
  catch (_) { return Object.assign({}, DEFAULT_CATS); }
}
function saveCats(cats) { localStorage.setItem("fo_cats", JSON.stringify(cats)); }

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}
function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }

let subState = localStorage.getItem("fo_subscribed") === "1" ? "subscribed" : "unknown";
let subError = "";

function renderSubState() {
  const btn = $("#enableBtn");
  const confirm = $("#subConfirm");
  if (subState === "subscribed") {
    btn.textContent = "notifications on :3";
    if (confirm) confirm.textContent = "you are subscribed to server push :3 tap the button again anytime to resync";
  } else if (subState === "working") {
    btn.textContent = "subscribing...";
    if (confirm) confirm.textContent = "one sec, registering this phone...";
  } else if (subState === "error") {
    btn.textContent = "enable notifications (tap to retry)";
    if (confirm) confirm.textContent = "subscribe failed: " + subError;
  } else {
    btn.textContent = "enable notifications";
    if (confirm) confirm.textContent = "";
  }
}

function refreshStatus(extra) {
  const perm = "Notification" in window ? Notification.permission : "unsupported";
  const lines = [
    "running " + (isStandalone() ? "installed :3" : "in browser"),
    "notifications: " + perm
  ];
  if (subState === "subscribed") lines.push("subscribed to server push :3");
  if (extra) lines.push(extra);
  statusEl.textContent = lines.join(" · ");
  renderSubState();
}

async function init() {
  const cats = loadCats();
  document.querySelectorAll("[data-cat]").forEach((box) => {
    box.checked = !!cats[box.dataset.cat];
    box.addEventListener("change", () => {
      const c = loadCats(); c[box.dataset.cat] = box.checked; saveCats(c);
      if ("Notification" in window && Notification.permission === "granted") syncSubscription();
    });
  });

  if ("serviceWorker" in navigator) {
    // When a new service worker takes control, reload once so this session
    // runs the fresh app.js/config.js instead of the stale cached pair.
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading || sessionStorage.getItem("fo_sw_reloaded")) return;
      reloading = true;
      sessionStorage.setItem("fo_sw_reloaded", "1");
      location.reload();
    });
    try {
      registration = await navigator.serviceWorker.register("sw.js");
      if (registration.waiting) registration.waiting.postMessage({ type: "SKIP_WAITING" });
      registration.addEventListener("updatefound", () => {
        const nw = registration.installing;
        if (nw) nw.addEventListener("statechange", () => {
          if (nw.state === "installed" && navigator.serviceWorker.controller) {
            nw.postMessage({ type: "SKIP_WAITING" });
          }
        });
      });
      await registration.update().catch(() => {});
    } catch (e) { refreshStatus("service worker failed: " + e.message); }
  }

  if (isStandalone()) {
    $("#installBtn").disabled = true;
    $("#installBtn").textContent = "installed :3";
  } else if (isIOS()) {
    $("#installHint").textContent = "on iphone: tap share, then add to home screen. open it from there and notifs unlock (ios 16.4+)";
  }
  refreshStatus();
  // Permission already granted: register/refresh the server subscription
  // on open, no tap needed. This also heals stale-config sessions.
  if ("Notification" in window && Notification.permission === "granted") {
    syncSubscription();
  }
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
});

$("#installBtn").addEventListener("click", async () => {
  if (deferredInstall) {
    deferredInstall.prompt();
    const choice = await deferredInstall.userChoice;
    deferredInstall = null;
    refreshStatus(choice.outcome === "accepted" ? "installing, see you on the home screen :3" : "maybe later then");
  } else if (isIOS()) {
    $("#installHint").textContent = "tap the share button in safari, scroll, add to home screen :3";
  } else {
    $("#installHint").textContent = "open the browser menu and tap install app / add to home screen";
  }
});

$("#enableBtn").addEventListener("click", async () => {
  if (!("Notification" in window)) { refreshStatus("this browser cannot do notifications TwT"); return; }
  // Always attempt subscribe + POST on tap, even if permission was
  // already granted and even if we think we are subscribed (resync).
  const perm = Notification.permission === "granted"
    ? "granted"
    : await Notification.requestPermission();
  if (perm !== "granted") { refreshStatus("notifs " + perm); return; }
  await syncSubscription();
});

$("#testBtn").addEventListener("click", async () => {
  if (!("Notification" in window)) { refreshStatus("no notification support here TwT"); return; }
  if (Notification.permission !== "granted") {
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { refreshStatus("allow notifs first pls"); return; }
  }
  if (!registration) registration = await navigator.serviceWorker.ready;
  await registration.showNotification("femboy order :3", {
    body: "test notif works. imagine this is a bump reminder",
    icon: "https://femboiss.xyz/app/icon-192.png",
    badge: "https://femboiss.xyz/app/badge-96.png",
    data: { url: "./" }
  });
  refreshStatus("test sent, check your notifications :3");
});

// Real server push. Dormant until config.js has a VAPID public key + backend URL.
function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function syncSubscription() {
  const cfg = window.FO_CONFIG || {};
  if (!cfg.VAPID_PUBLIC_KEY || !cfg.PUSH_BACKEND_URL) {
    subState = "error";
    subError = "server push not connected in this copy of the app, close and reopen it";
    refreshStatus(subError);
    return false;
  }
  subState = "working"; subError = "";
  refreshStatus();
  try {
    if (!registration) registration = await navigator.serviceWorker.ready;
    const wantedKey = urlBase64ToUint8Array(cfg.VAPID_PUBLIC_KEY);
    let sub = await registration.pushManager.getSubscription();
    if (sub && sub.options && sub.options.applicationServerKey) {
      const existing = new Uint8Array(sub.options.applicationServerKey);
      const sameKey = existing.length === wantedKey.length &&
        existing.every((b, i) => b === wantedKey[i]);
      if (!sameKey) { await sub.unsubscribe(); sub = null; }
    }
    if (!sub) {
      sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: wantedKey
      });
    }
    const res = await fetch(cfg.PUSH_BACKEND_URL.replace(/\/$/, "") + "/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), categories: loadCats() })
    });
    let data = {};
    try { data = await res.json(); } catch (_) {}
    if (!res.ok || data.ok !== true) {
      throw new Error("server said " + res.status + (data.error ? " " + data.error : ""));
    }
    subState = "subscribed";
    localStorage.setItem("fo_subscribed", "1");
    refreshStatus("welcome to the crew :3");
    return true;
  } catch (e) {
    subState = "error";
    subError = e.message || String(e);
    localStorage.removeItem("fo_subscribed");
    refreshStatus("push subscribe failed: " + subError);
    return false;
  }
}

init();
