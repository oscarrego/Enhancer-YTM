(() => {
  "use strict";
  let enabled = false, context = null, analyser = null, silent = null;
  let video = null, stream = null, track = null, source = null, bins = null;
  let frame = 0, timer = 0, lastDraw = 0, streamStarted = 0;
  let lastSignal = 0, lastReconnect = 0, mediaKey = "", status = "off";
  let pendingResume = null;
  let onLevels = () => {}, onStatus = () => {};

  function setStatus(next) {
    if (status !== next) {
      status = next;
      onStatus(next);
    }
  }

  function detach() {
    try { source?.disconnect(); } catch (_) {}
    source = track = null;
    stream?.getTracks().forEach(item => item.stop());
    stream = video = null;
    streamStarted = 0;
  }

  function makeContext() {
    if (context && context.state !== "closed") return;
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = .72;
    bins = new Uint8Array(analyser.frequencyBinCount);
    // Keep the analysis graph pulled without playing a second copy of the audio.
    silent = context.createGain();
    silent.gain.value = 0;
    analyser.connect(silent);
    silent.connect(context.destination);
    context.addEventListener("statechange", () => {
      if (enabled) updateStatus();
    });
  }

  function updateStatus() {
    if (!enabled) return setStatus("off");
    if (!video || video.paused) return setStatus("waiting");
    if (context?.state === "suspended" || context?.state === "interrupted")
      return setStatus("needs-interaction");
    if (!track || track.readyState !== "live" || track.muted) return setStatus("waiting");
    setStatus("active");
  }

  function resume(force = false) {
    if (!enabled || document.hidden) return;
    try {
      makeContext();
      if ((context.state === "suspended" || context.state === "interrupted") &&
          (!pendingResume || force)) {
        const request = context.resume();
        pendingResume = request;
        request.then(updateStatus, updateStatus).finally(() => {
          if (pendingResume === request) pendingResume = null;
        });
      }
      updateStatus();
    } catch (_) { setStatus("unavailable"); }
  }

  function attach(force = false) {
    if (!enabled) return;
    const current = document.querySelector("ytmusic-player video");
    const key = new URL(location.href).searchParams.get("v") || "";
    if (force || current !== video || (mediaKey && key && key !== mediaKey) ||
        (track && track.readyState !== "live")) detach();
    mediaKey = key;
    if (!current) { updateStatus(); return; }
    video = current;
    if (current.readyState < 2) { updateStatus(); return; }
    try {
      makeContext();
      if (typeof current.captureStream !== "function") {
        setStatus("unavailable");
        return;
      }
      if (!stream) {
        stream = current.captureStream();
        streamStarted = Date.now();
      }
      const audio = stream?.getAudioTracks().find(item => item.readyState === "live");
      if (audio?.muted && !current.paused && Date.now() - streamStarted > 5000) {
        detach();
        setStatus("unavailable");
        return;
      }
      if (audio && (audio !== track || !source)) {
        try { source?.disconnect(); } catch (_) {}
        source = context.createMediaStreamSource(new MediaStream([audio]));
        source.connect(analyser);
        track = audio;
        lastSignal = Date.now();
      } else if (!audio && stream && Date.now() - streamStarted > 4000) {
        detach();
      }
      if (!current.paused && context.state !== "running") resume();
      updateStatus();
    } catch (_) { setStatus("unavailable"); }
  }

  function draw(time) {
    frame = 0;
    if (!enabled) return;
    if (!document.hidden && time - lastDraw >= 33 && video && !video.paused &&
        context?.state === "running" && track?.readyState === "live") {
      lastDraw = time;
      analyser.getByteFrequencyData(bins);
      let signal = false;
      for (let i = 1; i < 180; i++) if (bins[i] > 0) { signal = true; break; }
      if (signal) lastSignal = Date.now();
      // A live track can remain silent after the player replaces its media.
      if (!signal && Date.now() - lastSignal > 12000 && Date.now() - lastReconnect > 15000) {
        lastReconnect = Date.now();
        attach(true);
      }
      const levels = Array.from({ length: 32 }, (_, i) => {
        const start = Math.max(1, Math.floor(Math.pow(180, i / 32)));
        const end = Math.max(start + 1, Math.floor(Math.pow(180, (i + 1) / 32)));
        let sum = 0;
        for (let j = start; j < end; j++) sum += bins[j];
        return sum / (end - start) / 255;
      });
      onLevels(levels);
    }
    frame = requestAnimationFrame(draw);
  }

  function wake() {
    if (!enabled) return;
    resume(true);
    attach();
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function setEnabled(next) {
    next = !!next;
    if (enabled === next) return;
    enabled = next;
    if (enabled) {
      wake();
      timer = setInterval(() => { attach(); if (!frame && !document.hidden) frame = requestAnimationFrame(draw); }, 2000);
    } else {
      clearInterval(timer);
      cancelAnimationFrame(frame);
      frame = 0;
      detach();
      context?.close().catch(() => {});
      context = analyser = silent = bins = null;
      pendingResume = null;
      mediaKey = "";
      setStatus("off");
    }
  }

  for (const type of ["pointerdown", "keydown"])
    document.addEventListener(type, wake, true);
  for (const type of ["play", "playing", "loadedmetadata", "canplay"])
    document.addEventListener(type, event => {
      if (enabled && event.target instanceof HTMLVideoElement) wake();
    }, true);
  for (const type of ["emptied", "loadstart"])
    document.addEventListener(type, event => {
      if (enabled && event.target === video) { detach(); attach(); }
    }, true);
  document.addEventListener("pause", event => {
    if (enabled && event.target === video) { onLevels([]); updateStatus(); }
  }, true);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) wake(); });
  document.addEventListener("yt-navigate-finish", wake);
  window.addEventListener("pageshow", wake);
  globalThis.EnhancerAudioVisualizer = {
    subscribe(levels, state) { onLevels = levels; onStatus = state; },
    setEnabled,
    activate: wake
  };
})();
