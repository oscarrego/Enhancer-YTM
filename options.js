const defaults = { active: true, onlyArtwork: true, avatars: false, otherImages: false, blackout: false, hidePanel: true, artworkVolume: true, hideLikes: true, hidePlaylist: false, miniPosition: "bottom-right", miniAuto: false, externalDownload: false, downloadSite: "", menuStartMix: false, menuPlayNext: false, menuAddQueue: true, menuLike: false, menuDownload: true, menuPlaylist: true, menuRemoveQueue: false, menuArtist: false, menuShare: true, menuReport: true, menuPin: false, menuDismiss: false, menuStats: false };
defaults.volumeStyle = "classic";
defaults.audioVisualizer = false;
defaults.visualizerAlignment = "center";
defaults.visualizerBars = 16;
defaults.volumeStep = 5;
const volumeSteps = [1, 3, 5, 10, 20];
const stepSlider = document.getElementById("volume-step");
const styleSelect = document.getElementById("volume-style");
const visualizerSelects = [
  [document.getElementById("visualizer-alignment"), "visualizerAlignment"],
  [document.getElementById("visualizer-bars"), "visualizerBars"]
];
const switches = [...document.querySelectorAll("[data-setting]")];
let settings = { ...defaults };
function render() {
  stepSlider.value = String(volumeSteps.indexOf(settings.volumeStep));
  const stepDisabled = !settings.active || !settings.artworkVolume;
  stepSlider.disabled = stepDisabled;
  const stepControl = document.getElementById("step-control");
  if (stepDisabled) stepControl.title = !settings.active ? "Turn on Enhancer to adjust" : "Turn on right-click volume control to adjust";
  else stepControl.removeAttribute("title");
  stepSlider.style.setProperty("--step-progress", (Number(stepSlider.value) * 25) + "%");
  stepSlider.setAttribute("aria-valuetext", settings.volumeStep + "%");
  document.getElementById("volume-step-value").textContent = settings.volumeStep + "%";
  for (const [select, key] of visualizerSelects) {
    select.value = String(settings[key]);
    select.disabled = !settings.active;
  }
  styleSelect.value = settings.volumeStyle;
  styleSelect.disabled = !settings.active;
  const power = document.getElementById("power");
  power.setAttribute("aria-checked", String(settings.active));
  const site = document.getElementById("download-site");
  site.value = settings.downloadSite;
  site.disabled = !settings.active;
  for (const [id, key] of [["mini-position", "miniPosition"]]) {
    const select = document.getElementById(id);
    select.value = String(settings[key]);
    select.disabled = !settings.active;
  }
  for (const input of switches) {
    input.checked = settings[input.dataset.setting];
    input.disabled = !settings.active;
  }
}
function normalizeSettings(raw) {
  const result = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, raw?.[key] ?? value]));
  if (!volumeSteps.includes(result.volumeStep)) result.volumeStep = 5;
  delete result.visualizerBaseline;
  if (!["center", "bottom"].includes(result.visualizerAlignment)) result.visualizerAlignment = "center";
  if (![12, 16, 20].includes(result.visualizerBars)) result.visualizerBars = 16;
  if (!["classic", "bars", "dial"].includes(result.volumeStyle)) result.volumeStyle = "classic";
  if (![320, 400, 480].includes(result.miniSize)) result.miniSize = result.miniSize > 480 ? 480 : 400;
  if (result.miniPosition === "top-center") result.miniPosition = "top-right";
  if (result.miniPosition === "bottom-center") result.miniPosition = "bottom-right";
  if (!["top-left", "top-right", "bottom-left", "bottom-right"].includes(result.miniPosition)) result.miniPosition = "bottom-right";
  result.downloadSite = typeof result.downloadSite === "string" ? result.downloadSite : "";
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
stepSlider.addEventListener("input", () => {
  settings.volumeStep = volumeSteps[Number(stepSlider.value)] ?? 5;
  render();
});
stepSlider.addEventListener("change", save);
styleSelect.addEventListener("change", () => {
  settings.volumeStyle = styleSelect.value;
  save();
});
for (const [select, key] of visualizerSelects) select.addEventListener("change", () => {
  settings[key] = key === "visualizerBars" ? Number(select.value) : select.value;
  save();
});
function validDownloadSite(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch (_) { return ""; }
}
for (const [id, key] of [["mini-position", "miniPosition"]]) {
  document.getElementById(id).addEventListener("change", event => {
    settings[key] = key === "miniSize" ? Number(event.target.value) : event.target.value;
    save();
  });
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
  document.getElementById("download-status").textContent = valid ? "Website URL saved." : "No website URL configured.";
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
      if (key === "downloadSite" && typeof candidate === "string") restored[key] = validDownloadSite(candidate);
    }
    if (volumeSteps.includes(data.settings.volumeStep)) restored.volumeStep = data.settings.volumeStep;
    if (["classic", "bars", "dial"].includes(data.settings.volumeStyle)) restored.volumeStyle = data.settings.volumeStyle;
    if (["center", "bottom"].includes(data.settings.visualizerAlignment)) restored.visualizerAlignment = data.settings.visualizerAlignment;
    if ([12, 16, 20].includes(data.settings.visualizerBars)) restored.visualizerBars = data.settings.visualizerBars;
    if (["top-left", "top-right", "bottom-left", "bottom-right"].includes(data.settings.miniPosition)) restored.miniPosition = data.settings.miniPosition;
    else if (data.settings.miniPosition === "top-center") restored.miniPosition = "top-right";
    else if (data.settings.miniPosition === "bottom-center") restored.miniPosition = "bottom-right";
    settings = restored;
    save();
    backupStatus.textContent = "Backup imported.";
  } catch (_) {
    backupStatus.textContent = "Could not import this backup.";
  }
  fileInput.value = "";
});
