(() => {
  "use strict";

  // Route artwork gestures through the same player used by the site's controls.
  function player() {
    const element = document.querySelector("ytmusic-player #movie_player") ||
      document.querySelector("#movie_player");
    return element && typeof element.getVolume === "function" ? element : null;
  }

  function media() {
    return document.querySelector("ytmusic-player video") || document.querySelector("video");
  }

  function readVolume() {
    const api = player();
    if (api) {
      try {
        const value = api.isMuted?.() ? 0 : Math.round(api.getVolume());
        if (Number.isFinite(value)) return value;
      } catch (_) {}
    }
    const slider = document.querySelector("ytmusic-player-bar #volume-slider");
    const video = media();
    if (video?.muted) return 0;
    if (slider && Number.isFinite(Number(slider.value))) return Math.round(Number(slider.value));
    return video ? Math.round(video.volume * 100) : null;
  }

  function report() {
    const volume = readVolume();
    if (Number.isFinite(volume))
      document.dispatchEvent(new CustomEvent("eytm-volume-state", { detail: volume }));
  }

  document.addEventListener("eytm-volume-get", report);
  document.addEventListener("volumechange", report, true);
  document.addEventListener("eytm-volume-set", event => {
    const value = Math.max(0, Math.min(100, Math.round(Number(event.detail))));
    if (!Number.isFinite(value)) return;
    const api = player();
    let applied = false;
    if (api && typeof api.setVolume === "function") {
      try {
        if (value > 0 && api.isMuted?.()) api.unMute?.();
        api.setVolume(value);
        applied = true;
      } catch (_) {}
    }
    if (!applied) {
      const video = media();
      if (!video) return;
      if (value > 0) video.muted = false;
      video.volume = value / 100;
    }

    // Keep the site's slider and its stored playback state in step.
    const slider = document.querySelector("ytmusic-player-bar #volume-slider");
    if (slider) {
      slider.value = value;
      slider.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      slider.dispatchEvent(new CustomEvent("value-changed", {
        detail: { value }, bubbles: true, composed: true
      }));
      slider.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    }
    report();
  });
})();