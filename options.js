const defaults = { active: true, onlyArtwork: true, avatars: false, otherImages: false, blackout: false, hidePanel: true, artworkVolume: true, hideLikes: true, hidePlaylist: false, miniSize: 400, miniPosition: "bottom-right", miniAuto: false, externalDownload: false, downloadTarget: "website", downloadSite: "", downloadAppTemplate: "", menuStartMix: false, menuPlayNext: false, menuAddQueue: true, menuLike: false, menuDownload: true, menuPlaylist: true, menuRemoveQueue: false, menuArtist: false, menuShare: true, menuReport: true, menuPin: false, menuDismiss: false, menuStats: false };
const switches = [...document.querySelectorAll("[data-setting]")];
let settings = { ...defaults };
function render() {
  const power = document.getElementById("power");
  power.setAttribute("aria-checked", String(settings.active));
  const site = document.getElementById("download-site");
  site.value = settings.downloadSite;
  site.disabled = !settings.active;
  for (const [id, key] of [["mini-size", "miniSize"], ["mini-position", "miniPosition"]]) {
    const select = document.getElementById(id);
    select.value = String(settings[key]);
    select.disabled = !settings.active;
  }
  const target = document.getElementById("download-target");
  target.value = settings.downloadTarget;
  target.disabled = !settings.active;
  document.getElementById("website-settings").hidden = settings.downloadTarget !== "website";
  document.getElementById("app-settings").hidden = settings.downloadTarget !== "app";
  const appTemplate = document.getElementById("app-template");
  appTemplate.value = settings.downloadAppTemplate;
  appTemplate.disabled = !settings.active;
  for (const input of switches) {
    input.checked = settings[input.dataset.setting];
    input.disabled = !settings.active;
  }
}
function normalizeSettings(raw) {
  const result = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, raw?.[key] ?? value]));
  if (![320, 400, 480, 560, 640].includes(result.miniSize)) result.miniSize = result.miniSize > 640 ? 640 : 400;
  if (!["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"].includes(result.miniPosition)) result.miniPosition = "bottom-right";
  if (!["website", "app"].includes(result.downloadTarget)) result.downloadTarget = "app";
  return result;
}
function save() {
  render();
  chrome.storage.local.set({ settings });
}
chrome.storage.local.get(["settings"], result => {
  settings = normalizeSettings(result.settings);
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
for (const [id, key] of [["mini-size", "miniSize"], ["mini-position", "miniPosition"]]) {
  document.getElementById(id).addEventListener("change", event => {
    settings[key] = key === "miniSize" ? Number(event.target.value) : event.target.value;
    save();
  });
}
document.getElementById("download-target").addEventListener("change", event => {
  settings.downloadTarget = event.target.value === "app" ? "app" : "website";
  document.getElementById("download-status").textContent = "";
  save();
});
function validAppTemplate(value) {
  const match = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value);
  return !!match && !["http", "https", "file", "javascript", "data", "about", "chrome", "blob"].includes(match[1].toLowerCase()) &&
    value.includes("{url}") && !/[\s\x00-\x1f]/.test(value);
}
const appTemplate = document.getElementById("app-template");
appTemplate.addEventListener("change", () => {
  const value = appTemplate.value.trim();
  const status = document.getElementById("download-status");
  if (value && !validAppTemplate(value)) {
    status.textContent = "Enter a registered app link containing {url}.";
    appTemplate.value = settings.downloadAppTemplate;
    return;
  }
  settings.downloadAppTemplate = value;
  status.textContent = value ? "Application link saved." : "Application link cleared.";
  save();
});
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
    settings = normalizeSettings(changes.settings.newValue);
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
      if (key === "downloadTarget" && ["app", "website"].includes(candidate)) restored[key] = candidate;
      if (key === "downloadSite" && typeof candidate === "string") restored[key] = validDownloadSite(candidate);
      if (key === "downloadAppTemplate" && typeof candidate === "string" && validAppTemplate(candidate)) restored[key] = candidate;
    }
    if (!["app", "website"].includes(data.settings.downloadTarget) && restored.downloadSite) restored.downloadTarget = "website";
    if ([320, 400, 480, 560, 640].includes(data.settings.miniSize)) restored.miniSize = data.settings.miniSize;
    if (["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"].includes(data.settings.miniPosition)) restored.miniPosition = data.settings.miniPosition;
    settings = restored;
    save();
    backupStatus.textContent = "Backup imported.";
  } catch (_) {
    backupStatus.textContent = "Could not import this backup.";
  }
  fileInput.value = "";
});
