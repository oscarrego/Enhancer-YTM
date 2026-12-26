const defaults = { active: true, onlyArtwork: true, avatars: false, otherImages: false, blackout: false, hidePanel: true, artworkVolume: true, hideLikes: true, externalDownload: false, downloadSite: "", menuStartMix: false, menuPlayNext: false, menuAddQueue: true, menuLike: false, menuDownload: true, menuPlaylist: true, menuRemoveQueue: false, menuArtist: false, menuShare: true, menuReport: true, menuPin: false, menuDismiss: false, menuStats: false };
const switches = [...document.querySelectorAll("[data-setting]")];
let settings = { ...defaults };
function render() {
  const power = document.getElementById("power");
  power.setAttribute("aria-checked", String(settings.active));
  const site = document.getElementById("download-site");
  site.value = settings.downloadSite;
  site.disabled = !settings.active;
  for (const input of switches) {
    input.checked = settings[input.dataset.setting];
    input.disabled = !settings.active;
  }
}
function save() {
  render();
  chrome.storage.local.set({ settings });
}
chrome.storage.local.get(["settings"], result => {
  settings = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, result.settings?.[key] ?? value]));
  render();
});
document.getElementById("power").addEventListener("click", () => {
  settings.active = !settings.active;
  save();
});
for (const input of switches) input.addEventListener("change", () => {
  settings[input.dataset.setting] = input.checked;
  save();
});
function validDownloadSite(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch (_) { return ""; }
}
const downloadSite = document.getElementById("download-site");
downloadSite.addEventListener("change", () => {
  const value = downloadSite.value.trim();
  const valid = validDownloadSite(value);
  if (value && !valid) {
    document.getElementById("download-status").textContent = "Enter a valid HTTP or HTTPS URL.";
    downloadSite.value = settings.downloadSite;
    return;
  }
  settings.downloadSite = valid;
  document.getElementById("download-status").textContent = valid ? "App URL saved." : "No app URL configured.";
  save();
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) {
    settings = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, changes.settings.newValue?.[key] ?? value]));
    render();
  }
});
const links = [...document.querySelectorAll(".sidebar a")];
const canvas = document.querySelector("main");
let flashTimer = 0;
let currentFlash = null;
function navigateTo(id, smooth = true) {
  const section = document.getElementById(id);
  if (!section || !canvas.contains(section)) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const top = canvas.scrollTop + section.getBoundingClientRect().top -
    canvas.getBoundingClientRect().top - 12;
  canvas.scrollTo({ top, behavior: smooth && !reduced ? "smooth" : "auto" });
  for (const link of links) {
    if (link.hash === "#" + id) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
  clearTimeout(flashTimer);
  currentFlash?.classList.remove("section-flash");
  const flash = () => {
    currentFlash = section;
    section.classList.remove("section-flash");
    void section.offsetWidth;
    section.classList.add("section-flash");
  };
  flashTimer = setTimeout(flash, smooth && !reduced ? 320 : 0);
}
for (const link of links) link.addEventListener("click", event => {
  event.preventDefault();
  const id = link.hash.slice(1);
  history.replaceState(null, "", "#" + id);
  navigateTo(id);
});
document.addEventListener("animationend", event => {
  if (event.target.classList?.contains("section-flash")) event.target.classList.remove("section-flash");
});
if (location.hash) requestAnimationFrame(() => navigateTo(location.hash.slice(1), false));
const fileInput = document.getElementById("backup-file");
const backupStatus = document.getElementById("backup-status");
document.getElementById("export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ format: 1, settings }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "enhancer-yt-music-settings.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  backupStatus.textContent = "Backup exported.";
});
document.getElementById("import").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  if (!file) return;
  try {
    if (file.size > 65536) throw new Error("File too large");
    const data = JSON.parse(await file.text());
    if (data.format !== 1 || !data.settings || typeof data.settings !== "object") throw new Error("Invalid backup");
    const restored = { ...defaults };
    for (const [key, value] of Object.entries(defaults)) {
      const candidate = data.settings[key];
      if (typeof value === "boolean" && typeof candidate === "boolean") restored[key] = candidate;
      if (key === "downloadSite" && typeof candidate === "string") restored[key] = validDownloadSite(candidate);
    }
    settings = restored;
    save();
    backupStatus.textContent = "Backup imported.";
  } catch (_) {
    backupStatus.textContent = "Could not import this backup.";
  }
  fileInput.value = "";
});
