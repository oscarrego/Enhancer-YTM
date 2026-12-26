const defaults = { active: true, onlyArtwork: true, avatars: false, otherImages: false, blackout: false, hidePanel: false };
const switches = [...document.querySelectorAll("[data-setting]")];
let settings = { ...defaults };
function render() {
  const power = document.getElementById("power");
  power.setAttribute("aria-checked", String(settings.active));
  document.getElementById("power-status").textContent = settings.active ? "Enabled" : "Disabled";
  for (const input of switches) input.checked = settings[input.dataset.setting];
}
function save() {
  render();
  chrome.storage.local.set({ settings });
}
chrome.storage.local.get(["settings"], result => {
  settings = { ...defaults, ...result.settings };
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
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) {
    settings = { ...defaults, ...changes.settings.newValue };
    render();
  }
});
const links = [...document.querySelectorAll(".sidebar a")];
for (const link of links) link.addEventListener("click", () => {
  for (const item of links) item.classList.toggle("selected", item === link);
});