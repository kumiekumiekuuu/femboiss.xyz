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

function refreshStatus(extra) {
  const perm = "Notification" in window ? Notification.permission : "unsupported";
  const lines = [
    "running " + (isStandalone() ? "installed :3" : "in browser"),
    "notifications: " + perm
  ];
  if (extra) lines.push(extra);
  statusEl.textContent = lines.join(" · ");
}

async function init() {
  const cats = loadCats();
  document.querySelectorAll("[data-cat]").forEach((box) => {
    box.checked = !!cats[box.dataset.cat];
    box.addEventListener("change", () => {
      const c = loadCats(); c[box.dataset.cat] = box.checked; saveCats(c);
      syncSubscription();
    });
  });

  if ("serviceWorker" in navigator) {
    try { registration = await navigator.serviceWorker.register("sw.js"); }
    catch (e) { refreshStatus("service worker failed: " + e.message); }
  }

  if (isStandalone()) {
    $("#installBtn").disabled = true;
    $("#installBtn").textContent = "installed :3";
  } else if (isIOS()) {
    $("#installHint").textContent = "on iphone: tap share, then add to home screen. open it from there and notifs unlock (ios 16.4+)";
  }
  refreshStatus();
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
  const perm = await Notification.requestPermission();
  refreshStatus(perm === "granted" ? "notifs on, welcome to the crew :3" : "notifs " + perm);
  if (perm === "granted") syncSubscription();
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
    icon: "icon-192.png",
    badge: "icon-192.png",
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
    refreshStatus("server push not connected yet, test notif still works");
    return;
  }
  try {
    if (!registration) registration = await navigator.serviceWorker.ready;
    let sub = await registration.pushManager.getSubscription();
    if (!sub) {
      sub = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cfg.VAPID_PUBLIC_KEY)
      });
    }
    await fetch(cfg.PUSH_BACKEND_URL.replace(/\/$/, "") + "/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subscription: sub.toJSON(), categories: loadCats() })
    });
    refreshStatus("subscribed to server push :3");
  } catch (e) {
    refreshStatus("push subscribe failed: " + e.message);
  }
}

init();
