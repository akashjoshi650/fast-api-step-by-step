{
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}

const btn = document.getElementById("installBtn");
let deferred = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();              // show our own button instead of the browser's mini bar
  deferred = e;
  btn.hidden = false;
});
btn.addEventListener("click", async () => {
  if (!deferred) return;
  deferred.prompt();
  await deferred.userChoice;
  deferred = null;
  btn.hidden = true;
});
window.addEventListener("appinstalled", () => { btn.hidden = true; });

let note = null;
function showOffline() {
  if (navigator.onLine) { note?.remove(); note = null; return; }
  if (note) return;
  note = document.createElement("div");
  note.className = "offline";
  note.setAttribute("role", "status");
  note.textContent = "You're offline. Everything in the guide still works.";
  document.body.appendChild(note);
}
window.addEventListener("online", showOffline);
window.addEventListener("offline", showOffline);
showOffline();
}
