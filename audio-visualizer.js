(() => {
  "use strict";
  let enabled = false, video = null, stream = null, track = null;
  let context = null, source = null, analyser = null, bins = null;
  let frame = 0, timer = 0, lastDraw = 0, streamStarted = 0, lastResume = 0;
  let mediaKey = "", lastMediaTime = 0;

  function disconnectStream() {
    try { source?.disconnect(); } catch (_) {}
    source = track = null;
    stream?.getTracks().forEach(item => item.stop());
    stream = video = null;
    streamStarted = 0;
  }

  function resume(force = false) {
    if (!enabled || context?.state !== "suspended" || document.hidden) return;
    const now = Date.now();
    if (!force && now - lastResume < 5000) return;
    lastResume = now;
    context.resume().catch(() => {});
  }

  function attach() {
    if (!enabled) return;
    const current = document.querySelector("ytmusic-player video");
    if (!current) {
      if (video) disconnectStream();
      return;
    }
    const key = new URL(location.href).searchParams.get("v") || "";
    if (mediaKey && key && key !== mediaKey) {
      disconnectStream();
      lastMediaTime = 0;
    }
    mediaKey = key;
    if (video !== current || (track && track.readyState !== "live")) {
      disconnectStream();
      video = current;
    }
    if (current.readyState < 1) return;
    try {
      if (!stream && typeof current.captureStream === "function") {
        stream = current.captureStream();
        streamStarted = Date.now();
      }
      const audio = stream?.getAudioTracks().find(item => item.readyState === "live");
      if (!audio) {
        if (stream && Date.now() - streamStarted > 3000) disconnectStream();
        return;
      }
      if (track !== audio || !source) {
        try { source?.disconnect(); } catch (_) {}
        if (!context) {
          context = new AudioContext();
          analyser = context.createAnalyser();
          analyser.fftSize = 1024;
          analyser.smoothingTimeConstant = .72;
          bins = new Uint8Array(analyser.frequencyBinCount);
        }
        source = context.createMediaStreamSource(new MediaStream([audio]));
        source.connect(analyser);
        track = audio;
      }
      if (!current.paused) resume();
    } catch (_) {
      // Capturable audio may be unavailable for some media streams.
    }
  }

  function draw(time) {
    if (!enabled) return;
    if (time - lastDraw >= 33 && !document.hidden && video && !video.paused &&
        context?.state === "running" && track?.readyState === "live") {
      lastDraw = time;
      analyser.getByteFrequencyData(bins);
      const levels = Array.from({ length: 32 }, (_, i) => {
        const start = Math.max(1, Math.floor(Math.pow(180, i / 32)));
        const end = Math.max(start + 1, Math.floor(Math.pow(180, (i + 1) / 32)));
        let sum = 0;
        for (let j = start; j < end; j++) sum += bins[j];
        return sum / (end - start) / 255;
      });
      document.dispatchEvent(new CustomEvent("eytm-visualizer-levels", { detail: levels }));
    }
    frame = requestAnimationFrame(draw);
  }

  function resetMedia(event) {
    if (!enabled || !(event.target instanceof HTMLVideoElement)) return;
    if (event.target === video) disconnectStream();
    attach();
  }
  for (const type of ["emptied", "loadstart", "loadedmetadata"])
    document.addEventListener(type, resetMedia, true);
  for (const type of ["play", "playing"])
    document.addEventListener(type, () => { attach(); resume(true); }, true);
  document.addEventListener("timeupdate", event => {
    if (!enabled || event.target !== video) return;
    const time = video.currentTime;
    if (lastMediaTime > 2 && time < 1.5) {
      disconnectStream();
      attach();
    }
    lastMediaTime = time;
  }, true);
  for (const type of ["pointerdown", "keydown"])
    document.addEventListener(type, () => { attach(); resume(true); }, true);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) { attach(); resume(true); }
  });
  window.addEventListener("pageshow", () => { attach(); resume(true); });
  document.addEventListener("yt-navigate-finish", () => { attach(); resume(true); });
  document.addEventListener("eytm-visualizer-enable", event => {
    const next = event.detail === true;
    if (enabled === next) return;
    enabled = next;
    if (enabled) {
      attach();
      timer = setInterval(attach, 1000);
      frame = requestAnimationFrame(draw);
    } else {
      clearInterval(timer);
      cancelAnimationFrame(frame);
      disconnectStream();
      mediaKey = "";
      lastMediaTime = 0;
      context?.close().catch(() => {});
      context = analyser = bins = null;
    }
  });
})();
