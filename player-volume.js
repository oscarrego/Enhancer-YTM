(() => {
  "use strict";

  // Respect the extension power switch. Suppress the site's leave confirmation
  // on YouTube Music while Enhancer is active.
  let skipLeaveConfirmation = false;
  document.addEventListener("eytm-leave-policy", event => { skipLeaveConfirmation = event.detail === true; });
  window.addEventListener("beforeunload", event => {
    if (skipLeaveConfirmation) event.stopImmediatePropagation();
  }, true);
  let pending = null;
  let pendingUntil = 0;

  function player() {
    const candidates = [
      document.querySelector("ytmusic-player")?.playerApi,
      document.querySelector("ytmusic-player #movie_player"),
      document.querySelector("#movie_player")
    ];
    return candidates.find(api => typeof api?.setVolume === "function") || null;
  }

  document.addEventListener("eytm-play-next", () => {
    let played = false;
    try {
      const api = player();
      if (typeof api?.nextVideo === "function") { api.nextVideo(); played = true; }
    } catch (_) {}
    document.dispatchEvent(new CustomEvent("eytm-play-next-result", { detail: played }));
  });
  document.addEventListener("eytm-queue-art-get", event => {
    const item = document.querySelectorAll("ytmusic-player-queue-item")[Number(event.detail)];
    const data = item?.data;
    const thumbnails = data?.thumbnail?.thumbnails || data?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails ||
      data?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
    const id = data?.videoId || data?.playlistItemData?.videoId || data?.navigationEndpoint?.watchEndpoint?.videoId ||
      data?.endpoint?.watchEndpoint?.videoId;
    const art = [...thumbnails].reverse().find(image => typeof image.url === "string")?.url ||
      (/^[\w-]{11}$/.test(id || "") ? "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg" : "");
    document.dispatchEvent(new CustomEvent("eytm-queue-art-result", { detail: art || "" }));
  });

  function media() {
    return document.querySelector("ytmusic-player video") || document.querySelector("video");
  }

  function slider() {
    return document.querySelector("ytmusic-player-bar #volume-slider");
  }

  function sliderMax(el) {
    const max = Number(el?.max);
    return Number.isFinite(max) && max > 0 ? max : 100;
  }

  function readVolume() {
    if (pending !== null && Date.now() < pendingUntil) return pending;
    pending = null;
    const api = player(), video = media();
    try {
      if (api?.isMuted?.() || video?.muted) return 0;
      const value = api?.getVolume?.();
      // Some player wrappers expose a normalized value while the media element
      // and the site's slider use different scales.
      if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100) {
        const native = slider();
        if (value <= 1 && native && sliderMax(native) > 1 && Number(native.value) > 1)
          return Math.round(Number(native.value) / sliderMax(native) * 100);
        if (value <= 1 && video && video.volume > .01)
          return Math.round(video.volume * 100);
        return Math.round(value);
      }
    } catch (_) {}
    const native = slider();
    if (native && native.value != null && Number.isFinite(Number(native.value)))
      return Math.round(Number(native.value) / sliderMax(native) * 100);
    return video ? Math.round(video.volume * 100) : null;
  }

  function report() {
    const value = readVolume();
    if (Number.isFinite(value))
      document.dispatchEvent(new CustomEvent("eytm-volume-state", { detail: value }));
  }

  document.addEventListener("eytm-volume-get", report);
  document.addEventListener("volumechange", report, true);
  // Native user input must immediately supersede a recent extension adjustment.
  for (const type of ["input", "change", "click"]) {
    document.addEventListener(type, event => {
      if (!event.isTrusted || event.target.closest?.(".ja-native-volume") ||
          !event.target.closest?.("ytmusic-player-bar")) return;
      if (event.target.closest("#volume-slider, #volume-icon, [aria-label*='mute' i], [aria-label*='volume' i]")) {
        pending = null;
        setTimeout(() => {
          report();
          const value = readVolume();
          if (Number.isFinite(value)) document.dispatchEvent(new CustomEvent("eytm-volume-user", { detail: value }));
        }, 0);
      }
    }, true);
  }

  document.addEventListener("eytm-volume-set", event => {
    const value = Math.max(0, Math.min(100, Math.round(Number(event.detail))));
    if (!Number.isFinite(value)) return;
    const api = player(), video = media();
    if (!api && !video) return;
    pending = value;
    pendingUntil = Date.now() + 800;
    try {
      if (value > 0) api?.unMute?.();
      api?.setVolume(value);
    } catch (_) {}
    if (video) {
      try {
        if (value > 0) video.muted = false;
        video.volume = value / 100;
      } catch (_) {}
    }
    const native = slider();
    if (native) {
      // Update the native control without emitting a second, differently scaled
      // volume command through its internal change handlers.
      native.value = Math.round(value * sliderMax(native) / 100);
    }
    report();
  });
})();
