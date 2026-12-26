const toggle = document.getElementById("enabled");
const status = document.getElementById("status");
function render(enabled) {
  toggle.checked = enabled;
  status.textContent = enabled ? "On" : "Off";
}
chrome.storage.local.get({ artworkEnabled: true }, ({ artworkEnabled }) => render(artworkEnabled));
toggle.addEventListener("change", () => {
  render(toggle.checked);
  chrome.storage.local.set({ artworkEnabled: toggle.checked });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.artworkEnabled) render(changes.artworkEnabled.newValue ?? true);
});
