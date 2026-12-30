(() => {
  "use strict";
  let enabled = false, video = null, stream = null, track = null;
  let context = null, source = null, analyser = null, bins = null;
  let frame = 0, timer = 0, lastDraw = 0;

  function disconnectStream() {
    try { source?.disconnect(); } catch (_) {}
    source = null;
    track = null;
    stream?.getTracks().forEach(item => item.stop());
    stream = null;
    video = null;
  }

  function attach() {
    if (!enabled) return;
    const current = document.querySelector("ytmusic-player video");
    if (!current) {
      if (video) disconnectStream();
      return;
    }
    if (video !== current) {
      disconnectStream();
      video = current;
    }
    try {
      if (!stream) {
        if (typeof video.captureStream !== "function") return;
        stream = video.captureStream();
        stream.getVideoTracks().forEach(item => item.stop());
      }
      const audio = stream.getAudioTracks().find(item => item.readyState === "live");
      if (!audio) return;
      if (track === audio && analyser) return;
      if (!context) {
        context = new AudioContext();
        analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = .72;
        bins = new Uint8Array(analyser.frequencyBinCount);
      }
      source?.disconnect();
      source = context.createMediaStreamSource(new MediaStream([audio]));
      source.connect(analyser);
      track = audio;
      if (navigator.userActivation?.isActive && context.state === "suspended")
        context.resume().catch(() => {});
    } catch (_) {
      // Some media streams do not expose capturable audio.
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

  function resume() {
    if (enabled && context?.state === "suspended") context.resume().catch(() => {});
  }
  document.addEventListener("pointerdown", resume, true);
  document.addEventListener("keydown", resume, true);
  document.addEventListener("playing", attach, true);
  document.addEventListener("loadedmetadata", attach, true);
  document.addEventListener("emptied", event => {
    if (event.target === video) disconnectStream();
  }, true);
  document.addEventListener("eytm-visualizer-enable", event => {
    const next = event.detail === true;
    if (enabled === next) return;
    enabled = next;
    if (enabled) {
      attach();
      timer = setInterval(attach, 1500);
      frame = requestAnimationFrame(draw);
    } else {
      clearInterval(timer);
      cancelAnimationFrame(frame);
      disconnectStream();
      context?.close().catch(() => {});
      context = analyser = bins = null;
    }
  });
})();
