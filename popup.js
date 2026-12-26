const defaults = { master: true, video: true, thumbnails: false, avatars: false,
  otherImages: false, showArtwork: true };
const switches = [...document.querySelectorAll("[data-setting]")];
let settings = { ...defaults };
function render() {
  for (const input of switches) {
    input.checked = settings[input.dataset.setting];
    input.disabled = input.dataset.setting !== "master" && !settings.master;
  }
}
chrome.storage.local.get(["settings", "artworkEnabled"], result => {
  settings = { ...defaults, master: result.artworkEnabled ?? true, ...result.settings };
  render();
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
