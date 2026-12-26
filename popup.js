const defaults = { active: true, onlyArtwork: true, avatars: false, otherImages: false, blackout: false, hidePanel: false };
const switches = [...document.querySelectorAll("[data-setting]")];
let settings = { ...defaults };
function render() {
  const power = document.getElementById("power");
  power.setAttribute("aria-pressed", String(settings.active));
  power.textContent = settings.active ? "On" : "Off";
  for (const input of switches) {
    input.checked = settings[input.dataset.setting];
  }
}
chrome.storage.local.get(["settings"], result => {
  settings = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, result.settings?.[key] ?? value]));
  render();
});
document.getElementById("power").addEventListener("click", () => {
  settings.active = !settings.active;
  render();
  chrome.storage.local.set({ settings });
});
for (const input of switches) input.addEventListener("change", () => {
  settings[input.dataset.setting] = input.checked;
  render();
  chrome.storage.local.set({ settings });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.settings) {
    settings = { ...defaults, ...changes.settings.newValue };
    render();
  }
});
