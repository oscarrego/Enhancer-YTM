(() => {
  "use strict";
  const defaults = { active: true, onlyArtwork: true, avatars: false, otherImages: false, blackout: false, hidePanel: true, artworkVolume: true, hideLikes: true, hidePlaylist: true, miniPosition: "bottom-right", miniAuto: true, externalDownload: false, downloadSite: "", menuStartMix: false, menuPlayNext: false, menuAddQueue: true, menuLike: false, menuDownload: true, menuPlaylist: true, menuRemoveQueue: false, menuArtist: false, menuShare: true, menuReport: true, menuPin: false, menuDismiss: false, menuStats: false };
  defaults.volumeStyle = "classic";
  defaults.audioVisualizer = true;
  defaults.visualizerAlignment = "center";
  defaults.visualizerBars = 16;
  defaults.volumeStep = 5;
  let settings = { ...defaults };
  let settingsReady = false;
  let enabled = false;
  let overlay = null;
  let picture = null;
  let key = "";
  let generation = 0;
  let loaded = false;
  let frame = 0;
  let artworkAnchor = null;
  let lastSongAttempt = 0;
  let rightHeld = false;
  let rightScrolled = false;
  let artworkMenu = null;
  let siteVolume = null;
  let volumeControl = null;
  let lastAudibleVolume = 50;
  let visualizerEnabled = false;
  let visualizerCanvas = null;
  let visualizerStatus = "off";
  const visualizerEngine = globalThis.EnhancerAudioVisualizer;
  let visualizerHeights = new Float32Array(0);
  let visualizerConfig = "";
  let wheelVolumeRemainder = 0;
  let lastMeterWheel = 0;
  let lastMeterDirection = 0;
  let wheelRemainder = 0;
  let lastWheelTime = 0;
  let volumeNotice = null;
  let noticeTimer = 0;
  let cachedArtwork = null;
  let cachedTrack = "";
  let miniCard = null;
  let miniAutomatic = false;
  let nativeStats = null;
  document.addEventListener("eytm-volume-state", event => {
    if (!Number.isFinite(event.detail)) return;
    siteVolume = Math.max(0, Math.min(100, event.detail));
    if (volumeControl) {
      renderVolume(siteVolume);
    }
  });

  function sources() {
    const urls = [];
    function add(value) {
      if (!value) return;
      try {
        const url = new URL(value, location.href);
        if (url.protocol !== "https:" && url.protocol !== "data:" && url.protocol !== "blob:") return;
        function append(href) {
          if (!urls.includes(href)) urls.push(href);
        }
        // Google-hosted album covers commonly encode their requested size in the URL.
        if ((url.hostname.endsWith(".googleusercontent.com") || url.hostname.endsWith(".ggpht.com")) &&
            /=w\d+-h\d+/.test(url.href)) {
          for (const size of [3000, 1600]) {
            append(url.href.replace(/=w(\d+)-h(\d+)/, (_, width, height) => {
              const scale = size / Math.max(Number(width), Number(height));
              return "=w" + Math.max(1, Math.round(width * scale)) + "-h" + Math.max(1, Math.round(height * scale));
            }));
          }
        } else if ((url.hostname.endsWith(".googleusercontent.com") || url.hostname.endsWith(".ggpht.com")) &&
                   /=s\d+/.test(url.href)) {
          append(url.href.replace(/=s\d+/, "=s3000"));
          append(url.href.replace(/=s\d+/, "=s1600"));
        }
        const thumbnail = url.hostname.endsWith(".ytimg.com") &&
          url.pathname.match(/^\/vi(?:_webp)?\/([A-Za-z0-9_-]{11})\/[^/]+$/);
        if (thumbnail) {
          append("https://i.ytimg.com/vi/" + thumbnail[1] + "/maxresdefault.jpg");
          append("https://i.ytimg.com/vi/" + thumbnail[1] + "/sddefault.jpg");
        }
        append(url.href);
      } catch (_) {}
    }
    // The player bar owns the currently playing track's cover.
    for (const img of document.querySelectorAll("ytmusic-player-bar img")) {
      if (img.closest("button, tp-yt-paper-icon-button")) continue;
      add(img.currentSrc);
      add(img.getAttribute("src"));
    }
    for (const img of document.querySelectorAll("#song-image img")) {
      if (!img.closest(".ja-cover")) add(img.currentSrc || img.src);
    }
    try {
      const art = navigator.mediaSession?.metadata?.artwork || [];
      for (const item of [...art].reverse()) add(item.src);
    } catch (_) {}
    const id = new URL(location.href).searchParams.get("v");
    if (/^[A-Za-z0-9_-]{11}$/.test(id || "")) {
      add("https://i.ytimg.com/vi/" + id + "/maxresdefault.jpg");
      add("https://i.ytimg.com/vi/" + id + "/sddefault.jpg");
      add("https://i.ytimg.com/vi/" + id + "/hqdefault.jpg");
      add("https://i.ytimg.com/vi/" + id + "/default.jpg");
    }
    return urls;
  }

  let artworkResize = null;
  let artworkTarget = null;
  function artworkContainer() {
    const page = document.querySelector("ytmusic-player-page");
    if (!page || !nativePageOpen() || document.documentElement.classList.contains("ja-mini-open")) return null;
    const panel = page.querySelector("#main-panel");
    const player = panel?.querySelector("#player, #song-image") || page.querySelector("#player, #song-image");
    if (!panel || !player || player.offsetWidth < 100 || player.offsetHeight < 80) return null;
    return { panel, player };
  }

  function detachArtworkAnchor() {
    artworkResize?.disconnect();
    artworkAnchor?.classList.remove("ja-artwork-anchor");
    artworkAnchor = artworkTarget = null;
  }

  // Layout offsets ignore the temporary transforms used to move the native video.
  function layoutOffset(element, parent) {
    let x = 0, y = 0, node = element;
    while (node && node !== parent) {
      x += node.offsetLeft;
      y += node.offsetTop;
      node = node.offsetParent;
    }
    return node === parent ? { x, y } : null;
  }

  function remove() {
    generation++;
    if (overlay) overlay.remove();
    detachArtworkAnchor();
    overlay = picture = volumeNotice = null;
    rightHeld = false;
    closeArtworkMenu();
    clearTimeout(noticeTimer);
    key = "";
    loaded = false;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  }

  function ensureOverlay() {
    if (overlay?.isConnected) return;
    remove();
    overlay = document.createElement("div");
    overlay.className = "ja-cover";
    overlay.setAttribute("aria-hidden", "true");
    picture = document.createElement("img");
    picture.alt = "";
    if (!settings.blackout && cachedArtwork && cachedTrack && cachedTrack === musicUrl()) {
      picture.src = cachedArtwork;
      loaded = true;
    }
    overlay.appendChild(picture);
    volumeNotice = document.createElement("span");
    volumeNotice.className = "ja-volume-notice";
    overlay.appendChild(volumeNotice);
    const brand = document.createElement("div");
    brand.className = "ja-blackout-brand";
    brand.innerHTML = noteIcon + '<span>Enhancer<small>for YouTube Music</small></span>';
    overlay.appendChild(brand);
    document.body.appendChild(overlay);
  }

  function load(urls) {
    const ticket = ++generation;
    let bestRank = Infinity;
    // Keep the old cover visible while the next cover loads. Candidates load
    // concurrently so an unavailable large image cannot delay a smaller one.
    urls.forEach((url, rank) => {
      const probe = new Image();
      probe.alt = "";
      probe.onload = () => {
        if (probe.naturalWidth < 32 || probe.naturalHeight < 32 ||
            (url.includes("/maxresdefault.jpg") && probe.naturalWidth < 1000)) return;
        const commit = () => {
          if (ticket !== generation || rank >= bestRank || !overlay) return;
          bestRank = rank;
          picture.replaceWith(probe);
          picture = probe;
          loaded = true;
          cachedArtwork = probe.src;
          cachedTrack = musicUrl();
          position();
        };
        if (probe.decode) probe.decode().then(commit, commit);
        else commit();
      };
      probe.src = url;
    });
  }
  function position() {
    if (!enabled || !overlay) return;
    const layout = artworkContainer();
    if (!layout) { overlay.style.display = "none"; return; }
    const { panel, player } = layout;
    if (panel !== artworkAnchor || player !== artworkTarget) {
      detachArtworkAnchor();
      artworkAnchor = panel;
      artworkTarget = player;
      if (getComputedStyle(panel).position === "static") panel.classList.add("ja-artwork-anchor");
      overlay.classList.add("ja-anchored");
      panel.appendChild(overlay);
      if (typeof ResizeObserver !== "undefined") {
        artworkResize = new ResizeObserver(schedulePosition);
        artworkResize.observe(panel);
        artworkResize.observe(player);
      }
    }
    const offset = layoutOffset(player, panel);
    if (!offset) { overlay.style.display = "none"; return; }
    Object.assign(overlay.style, {
      display: "block", left: (offset.x - 3) + "px", top: (offset.y - 3) + "px",
      width: (player.offsetWidth + 6) + "px", height: (player.offsetHeight + 6) + "px"
    });
  }

  function preferSongPlayback() {
    // Ask YouTube Music to use its own Song playback option when Video is preferred.
    const toggle = document.querySelector("ytmusic-av-toggle");
    if (!toggle) return;
    const song = toggle.querySelector(
      ".song-button, #song-button, button[aria-label='Song'], [role='button'][aria-label='Song']"
    );
    if (!song || !song.getClientRects().length) return;
    const video = toggle.querySelector(".video-button, #video-button, button[aria-label='Video']");
    const videoSelected = toggle.getAttribute("playback-mode") === "OMV_PREFERRED" ||
      video?.getAttribute("aria-pressed") === "true" ||
      video?.getAttribute("aria-selected") === "true";
    if (videoSelected && Date.now() - lastSongAttempt > 5000) {
      lastSongAttempt = Date.now();
      song.click();
    }
  }
  const noteIcon = '<svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="60" fill="#ff0033"/><path fill="#fff" d="M68 23h10c1 12 23 19 23 38 0 9-4 16-8 22 5-19-9-30-15-37v42c0 11-14 20-26 20-10 0-16-5-16-13 0-12 14-19 24-19 3 0 6 1 8 3z"/></svg>';

  function ensurePlayerButton() {
    const bar = document.querySelector("ytmusic-player-bar");
    if (!bar) return;
    let button = bar.querySelector(".ja-player-toggle");
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = "ja-player-toggle";
      button.innerHTML = noteIcon;
      button.addEventListener("click", () => {
        settings = { ...settings, active: !settings.active };
        applySettings();
        chrome.storage.local.set({ settings });
      });
      const controls = bar.querySelector(".right-controls-buttons, .right-controls, #right-controls");
      if (controls) controls.appendChild(button);
      else bar.appendChild(button);
    }
    for (const duplicate of bar.querySelectorAll(".ja-player-toggle")) {
      if (duplicate !== button) duplicate.remove();
    }
    const shuffle = bar.querySelector(".shuffle, #shuffle, [aria-label*='Shuffle' i]");
    const anchor = shuffle?.closest("tp-yt-paper-icon-button, button, [role='button']") || shuffle;
    if (anchor && anchor !== button && anchor.nextElementSibling !== button) anchor.after(button);
    button.setAttribute("aria-pressed", String(settings.active));
    button.setAttribute("aria-label", settings.active ? "Turn Enhancer off" : "Turn Enhancer on");
    button.title = settings.active ? "Enhancer is on" : "Enhancer is off";
  }

  function drawVisualizer(levels = []) {
    if (!visualizerCanvas?.isConnected) return;
    const ctx = visualizerCanvas.getContext("2d");
    if (!ctx) return;
    const w = 108, h = 32;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    if (visualizerCanvas.width !== Math.round(w * ratio)) {
      visualizerCanvas.width = Math.round(w * ratio);
      visualizerCanvas.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const gradient = ctx.createLinearGradient(0, 0, w, 0);
    gradient.addColorStop(0, "#ff0000");
    gradient.addColorStop(.55, "#ff102d");
    gradient.addColorStop(1, "#ff315c");
    ctx.fillStyle = gradient;
    const count = [12, 16, 20].includes(settings.visualizerBars) ? settings.visualizerBars : 16;
    if (visualizerHeights.length !== count) visualizerHeights = new Float32Array(count);
    const slot = (w - 4) / count, barWidth = Math.min(4, slot * .58);
    const baseline = 3;
    for (let i = 0; i < count; i++) {
      const start = Math.floor(i * levels.length / count);
      const end = Math.max(start + 1, Math.floor((i + 1) * levels.length / count));
      let level = 0;
      for (let j = start; j < end; j++) level = Math.max(level, levels[j] || 0);
      const target = Math.max(baseline, Math.pow(Math.min(1, level), .7) * 27);
      visualizerHeights[i] = levels.length ? visualizerHeights[i] + (target - visualizerHeights[i]) *
        (target > visualizerHeights[i] ? 1 : .2) : baseline;
      const height = Math.max(baseline, visualizerHeights[i]);
      if (height < .5) continue;
      const x = 2 + i * slot + (slot - barWidth) / 2;
      const y = settings.visualizerAlignment === "bottom" ? h - 3 - height : (h - height) / 2;
      ctx.beginPath();
      ctx.roundRect(x, y, barWidth, height, Math.min(barWidth / 2, height / 2));
      ctx.fill();
    }
    if (visualizerStatus === "needs-interaction") {
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.moveTo(w / 2 - 3, h / 2 - 5);
      ctx.lineTo(w / 2 + 5, h / 2);
      ctx.lineTo(w / 2 - 3, h / 2 + 5);
      ctx.closePath();
      ctx.fill();
    }
  }
  function updateVisualizerStatus(status) {
    visualizerStatus = status;
    if (!visualizerCanvas) return;
    const needsClick = status === "needs-interaction";
    visualizerCanvas.dataset.state = status;
    visualizerCanvas.title = needsClick ? "Click to start audio visualization" :
      status === "unavailable" ? "Audio analysis is unavailable for this track" : "Audio visualizer";
    if (needsClick) {
      visualizerCanvas.removeAttribute("aria-hidden");
      visualizerCanvas.setAttribute("role", "button");
      visualizerCanvas.setAttribute("tabindex", "0");
      visualizerCanvas.setAttribute("aria-label", visualizerCanvas.title);
    } else {
      for (const attr of ["role", "tabindex", "aria-label"]) visualizerCanvas.removeAttribute(attr);
      visualizerCanvas.setAttribute("aria-hidden", "true");
    }
    drawVisualizer();
  }
  visualizerEngine?.subscribe(
    levels => { if (visualizerEnabled) drawVisualizer(levels); },
    updateVisualizerStatus
  );

  function ensureVisualizer() {
    const active = !!(settings.active && settings.audioVisualizer);
    if (active !== visualizerEnabled) {
      visualizerEnabled = active;
      visualizerEngine?.setEnabled(active);
    }
    if (!active) {
      visualizerCanvas?.remove();
      visualizerCanvas = null;
      visualizerConfig = "";
      return;
    }
    const bar = document.querySelector("ytmusic-player-bar");
    const time = bar?.querySelector(".time-info, #time-info, .time-info-wrapper");
    const left = bar?.querySelector(".left-controls");
    if (!time && !left) return;
    if (!visualizerCanvas?.isConnected) {
      visualizerCanvas = document.createElement("canvas");
      visualizerCanvas.className = "ja-audio-visualizer";
      visualizerCanvas.setAttribute("aria-hidden", "true");
      visualizerCanvas.addEventListener("click", () => {
        if (visualizerStatus === "needs-interaction") visualizerEngine?.activate();
      });
      visualizerCanvas.addEventListener("keydown", event => {
        if (visualizerStatus === "needs-interaction" && ["Enter", " "].includes(event.key)) {
          event.preventDefault();
          visualizerEngine?.activate();
        }
      });
      if (time) time.after(visualizerCanvas);
      else left.append(visualizerCanvas);
      updateVisualizerStatus(visualizerStatus);
    } else if (time && time.nextElementSibling !== visualizerCanvas) {
      time.after(visualizerCanvas);
    }
    const config = [settings.visualizerAlignment, settings.visualizerBars].join(":");
    if (config !== visualizerConfig) {
      visualizerConfig = config;
      drawVisualizer();
    }
  }

  function renderVolume(value) {
    if (!volumeControl) return;
    const volume = Math.max(0, Math.min(100, Math.round(value)));
    volumeControl.value = String(volume);
    volumeControl.setAttribute("aria-valuetext", volume + "%");
    const wrapper = volumeControl.closest(".ja-native-volume");
    if (!wrapper) return;
    wrapper.dataset.volume = volume + "%";
    if (volume > 0) lastAudibleVolume = volume;
    wrapper.style.setProperty("--volume", volume + "%");
    const mute = wrapper.querySelector(".ja-classic-mute");
    if (mute) {
      mute.setAttribute("aria-label", volume ? "Mute" : "Unmute");
      mute.setAttribute("aria-pressed", String(volume === 0));
      mute.querySelector(".ja-sound-waves").style.display = volume ? "" : "none";
      mute.querySelector(".ja-sound-cross").style.display = volume ? "none" : "";
    }
    wrapper.querySelectorAll(".ja-level-bar").forEach((bar, index) => {
      bar.classList.toggle("is-lit", index < Math.ceil(volume / 100 * 12));
    });
    wrapper.style.setProperty("--dial-angle", (-30 + volume * 1.2) + "deg");
    wrapper.querySelector(".ja-dial-pointer")?.setAttribute("transform",
      "rotate(" + (-30 + volume * 1.2) + " 28 29)");
    wrapper.querySelectorAll(".ja-dial-tick").forEach((tick, index) => {
      tick.classList.toggle("is-lit", index <= Math.floor(volume / 10) && volume > 0);
      tick.setAttribute("y1", (6 - index * .18 - volume * .012).toFixed(2));
      tick.setAttribute("y2", (9 - index * .04).toFixed(2));
    });
  }

  function setPlayerVolume(value) {
    const volume = Math.max(0, Math.min(100, Math.round(value)));
    renderVolume(volume);
    rememberVolume(volume);
    document.dispatchEvent(new CustomEvent("eytm-volume-set", { detail: volume }));
  }

  function ensureVolumeControl() {
    if (!settings.active) {
      volumeControl?.closest(".ja-native-volume")?.remove();
      volumeControl = null;
      return;
    }
    const bar = document.querySelector("ytmusic-player-bar");
    if (!bar) return;
    const style = ["classic", "bars", "dial"].includes(settings.volumeStyle) ? settings.volumeStyle : "classic";
    if (!volumeControl?.isConnected || !bar.contains(volumeControl) ||
        volumeControl.closest(".ja-native-volume")?.dataset.style !== style) {
      volumeControl?.closest(".ja-native-volume")?.remove();
      const wrapper = document.createElement("span");
      wrapper.className = "ja-native-volume ja-volume-" + style;
      wrapper.dataset.style = style;
      const meter = document.createElement("span");
      meter.className = "ja-dial-art";
      meter.setAttribute("aria-hidden", "true");
      if (style === "dial") {
        const ticks = Array.from({ length: 11 }, (_, i) =>
          '<line class="ja-dial-tick" x1="28" y1="6" x2="28" y2="9" transform="rotate(' +
          (-30 + i * 12) + ' 28 29)"/>').join("");
        meter.innerHTML = '<svg viewBox="0 0 64 56" class="ja-dial-scale">' +
          '<defs><radialGradient id="eytm-dial-face" cx="45%" cy="34%" r="70%">' +
          '<stop offset="0" stop-color="#292a2c"/><stop offset=".66" stop-color="#202123"/>' +
          '<stop offset=".85" stop-color="#36373a"/><stop offset="1" stop-color="#17181a"/>' +
          '</radialGradient></defs>' + ticks +
          '<circle cx="28" cy="29" r="19" fill="url(#eytm-dial-face)" stroke="#414246"/>' +
          '<circle cx="28" cy="29" r="13" fill="#1c1d1f" opacity=".7"/>' +
          '<g class="ja-dial-pointer"><rect x="26.5" y="12" width="3" height="5" rx="1.5" fill="#17d58a"/></g></svg>';
      }
      const input = document.createElement("input");
      input.type = "range";
      input.min = "0";
      input.max = "100";
      input.step = "1";
      input.setAttribute("aria-label", "Enhancer player volume");
      input.addEventListener("input", () => setPlayerVolume(Number(input.value)));
      if (style === "classic") {
        const mute = document.createElement("button");
        mute.type = "button";
        mute.className = "ja-classic-mute";
        mute.setAttribute("aria-label", "Mute");
        mute.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z"/><path class="ja-sound-waves" d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/><path class="ja-sound-cross" d="m16 9 6 6m0-6-6 6"/></svg>';
        mute.addEventListener("click", event => {
          event.stopPropagation();
          const current = siteVolume ?? Number(input.value);
          setPlayerVolume(current ? 0 : lastAudibleVolume || 50);
        });
        wrapper.append(mute, input);
      } else if (style === "bars") {
        const bars = document.createElement("span");
        bars.className = "ja-level-bars";
        bars.setAttribute("aria-hidden", "true");
        for (let i = 0; i < 12; i++) {
          const bar = document.createElement("i");
          bar.className = "ja-level-bar";
          bar.style.setProperty("--bar-height", (5 + i * 1.9) + "px");
          bars.append(bar);
        }
        wrapper.append(bars, input);
      } else wrapper.append(meter, input);
      let drag = null;
      function dialAngle(event) {
        const rect = wrapper.getBoundingClientRect();
        const scale = rect.width / 64;
        const dx = event.clientX - (rect.left + 28 * scale);
        const dy = event.clientY - (rect.top + 29 * scale);
        return { angle: Math.atan2(dx, -dy) * 180 / Math.PI, radius: Math.hypot(dx, dy) };
      }
      if (style === "dial") wrapper.addEventListener("pointerdown", event => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        document.dispatchEvent(new CustomEvent("eytm-volume-get"));
        const polar = dialAngle(event);
        const onScale = polar.radius > wrapper.clientWidth * .32 && polar.angle >= -35 && polar.angle <= 95;
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY,
          volume: siteVolume ?? Number(input.value), onScale };
        wrapper.setPointerCapture(event.pointerId);
        input.focus({ preventScroll: true });
        if (onScale) setPlayerVolume((polar.angle + 30) / 1.2);
      });
      if (style === "dial") wrapper.addEventListener("pointermove", event => {
        if (!drag || event.pointerId !== drag.id) return;
        const dx = event.clientX - drag.x, dy = drag.y - event.clientY;
        if (drag.onScale) {
          const polar = dialAngle(event);
          if (polar.angle >= -45 && polar.angle <= 110) setPlayerVolume((polar.angle + 30) / 1.2);
        } else {
          setPlayerVolume(drag.volume + (Math.abs(dy) >= Math.abs(dx) ? dy : dx) * 1.25);
        }
      });
      const endDrag = event => { if (drag?.id === event.pointerId) drag = null; };
      wrapper.addEventListener("pointerup", endDrag);
      wrapper.addEventListener("pointercancel", endDrag);
      wrapper.addEventListener("lostpointercapture", endDrag);
      wrapper.addEventListener("wheel", event => {
        const delta = event.deltaY || event.deltaX;
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        document.dispatchEvent(new CustomEvent("eytm-volume-get"));
        const current = siteVolume ?? Number(input.value);
        const now = Date.now(), direction = Math.sign(delta);
        if (now - lastMeterWheel > 200 || direction !== lastMeterDirection) wheelVolumeRemainder = 0;
        lastMeterWheel = now;
        lastMeterDirection = direction;
        const units = event.deltaMode === 1 ? Math.abs(delta) :
          event.deltaMode === 2 ? Math.abs(delta) * 3 : Math.abs(delta) / 60;
        wheelVolumeRemainder += units;
        const steps = Math.min(4, Math.floor(wheelVolumeRemainder));
        if (!steps) return;
        wheelVolumeRemainder -= steps;
        setPlayerVolume(current - Math.sign(delta) * steps * settings.volumeStep);
      }, { passive: false });
      const icon = bar.querySelector("#volume-icon") ||
        bar.querySelector("[aria-label*='mute' i], button[aria-label*='volume' i], tp-yt-paper-icon-button[aria-label*='volume' i]");
      const button = icon?.closest("tp-yt-paper-icon-button, button, [role='button']") || icon;
      const group = button?.closest("#volume-container, .volume-controls, .volume");
      button?.classList.add("ja-native-volume-button");
      const anchor = group && bar.contains(group) ? group : button;
      if (group && bar.contains(group)) group.classList.add("ja-native-volume-group");
      if (anchor && bar.contains(anchor)) anchor.after(wrapper);
      else (bar.querySelector(".right-controls-buttons, .right-controls, #right-controls") || bar).appendChild(wrapper);
      volumeControl = input;
      renderVolume(siteVolume ?? 50);
    }
    document.dispatchEvent(new CustomEvent("eytm-volume-get"));
  }

  function overArtwork(event) {
    if (!enabled || !overlay || overlay.style.display !== "block") return false;
    const r = overlay.getBoundingClientRect();
    return event.clientX >= r.left && event.clientX <= r.right &&
      event.clientY >= r.top && event.clientY <= r.bottom;
  }

  function closeArtworkMenu() {
    artworkMenu?.remove();
    artworkMenu = null;
  }

  function nativeControl(kind) {
    const bar = document.querySelector("ytmusic-player-bar");
    const match = kind === "loop"
      ? ".repeat, #repeat, [aria-label*='Repeat' i], [title*='Repeat' i]"
      : ".shuffle, #shuffle, [aria-label*='Shuffle' i], [title*='Shuffle' i]";
    const found = [...(bar?.querySelectorAll(match) || [])].find(el => !el.closest("#video_button_mmfytb_thunderarea"));
    return found?.closest("tp-yt-paper-icon-button, button, [role='button']") || found || null;
  }

  function repeatState(control) {
    if (!control) return "off";
    const label = [control.getAttribute("aria-label"), control.title].join(" ").toLowerCase();
    if (/repeat one|repeat 1|one track/.test(label) ||
        control.querySelector('[icon*="repeat-one" i]')) return "one";
    if (/repeat all|all tracks/.test(label)) return "all";
    return "off";
  }

  function controlOn(control, kind) {
    if (!control) return false;
    if (kind === "loop") return repeatState(control) === "one";
    const pressed = control.getAttribute("aria-pressed");
    if (pressed !== null) return pressed === "true";
    const label = (control.getAttribute("aria-label") || control.title || "").toLowerCase();
    if (/\boff\b|disabled|not shuffling/.test(label)) return false;
    if (/\bon\b|shuffling/.test(label)) return true;
    return control.classList.contains("style-default-active") ||
      control.classList.contains("is-active") || control.classList.contains("active");
  }

  const menuIcons = {
    loop: '<path d="m17 2 4 4-4 4M3 11V8a2 2 0 0 1 2-2h16M7 22l-4-4 4-4m14-1v3a2 2 0 0 1-2 2H3"/>',
    shuffle: '<path d="M3 6h3c5 0 7 12 12 12h3m-4-4 4 4-4 4M3 18h3c2 0 4-3 5-6m2-3c2-3 3-3 5-3h3m-4-4 4 4-4 4"/>',
    mini: '<rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="11" width="8" height="7" rx="1"/>',
    copy: '<path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2"/>',
    check: '<path d="m4 12 5 5L20 6"/>'
  };
  function menuIcon(name) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + menuIcons[name] + '</svg>';
  }

  function currentMedia() {
    return document.querySelector("ytmusic-player video") || document.querySelector("video");
  }

  function musicUrl() {
    const id = new URL(location.href).searchParams.get("v");
    if (/^[A-Za-z0-9_-]{11}$/.test(id || "")) return "https://music.youtube.com/watch?v=" + id;
    const link = document.querySelector("ytmusic-player-bar a[href*='watch?v=']");
    if (!link) return "";
    const url = new URL(link.href, location.href);
    const linkedId = url.searchParams.get("v");
    return /^[A-Za-z0-9_-]{11}$/.test(linkedId || "") ? "https://music.youtube.com/watch?v=" + linkedId : "";
  }

  function barAction(selector) {
    const bar = document.querySelector("ytmusic-player-bar");
    const el = bar?.querySelector(selector);
    if (el) el.click();
  }

  function playerPageToggle() {
    const bar = document.querySelector("ytmusic-player-bar");
    return bar?.querySelector("[aria-label*='player page' i]") ||
      bar?.querySelector(".toggle-player-page-button, #toggle-player-page-button");
  }

  function togglePlayback() {
    const video = currentMedia();
    if (!video) return;
    if (video.paused) void video.play().catch(() => notify("Could not resume playback"));
    else video.pause();
  }

  let lastMiniCollapse = 0;
  let snapTimer = 0;
  function snapPlayerLayout() {
    document.documentElement.classList.add("ja-player-snap");
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => document.documentElement.classList.remove("ja-player-snap"), 600);
  }
  function nativePageOpen() {
    const toggle = playerPageToggle();
    const label = [toggle?.getAttribute("aria-label"), toggle?.title].join(" ").toLowerCase();
    return !!document.querySelector("ytmusic-app-layout")?.hasAttribute("player-page-open") ||
      /close player page|collapse|minimize|minimise/.test(label);
  }
  function clickPageToggle() {
    const toggle = playerPageToggle();
    if (!toggle) return;
    const button = toggle.matches("button, [role='button']") ? toggle :
      toggle.querySelector("button, [role='button']") || toggle;
    button.click();
  }
  function collapseNativePage() {
    if (!nativePageOpen()) return;
    if (Date.now() - lastMiniCollapse < 80) return;
    lastMiniCollapse = Date.now();
    snapPlayerLayout();
    clickPageToggle();
  }

  function closeMiniPlayer(stop = false, expand = false) {
    snapPlayerLayout();
    const wasAutomatic = miniAutomatic;
    if (stop && !wasAutomatic) collapseNativePage();
    if (expand && !nativePageOpen()) clickPageToggle();
    miniAutomatic = false;
    miniCard?.remove();
    miniCard = null;
    document.documentElement.classList.remove("ja-mini-open", "ja-custom-mini-visible");
    if (expand && enabled) {
      position();
      schedulePosition();
    }
    if (stop) currentMedia()?.pause();
    if (expand && wasAutomatic) {
      document.querySelector("ytmusic-player-page #song-image, ytmusic-player-page #player")?.scrollIntoView({
        block: "nearest", behavior: "instant"
      });
    }
  }

  function syncMiniPlayer() {
    if (!miniCard) return;
    if (!miniAutomatic) collapseNativePage();
    const image = miniCard.querySelector("img");
    const src = (loaded && picture?.src) ||
      document.querySelector("ytmusic-player-bar .content-info-wrapper img, ytmusic-player-bar img")?.currentSrc;
    if (!settings.blackout && src && image.src !== src) image.src = src;
    if (settings.blackout) image.removeAttribute("src");
    updateMiniAspect(miniCard, image);
    miniCard.classList.toggle("ja-mini-blackout", settings.blackout);
    const center = miniCard.querySelector(".ja-mini-play");
    center.setAttribute("aria-label", currentMedia()?.paused ? "Play music" : "Pause music");
    center.dataset.paused = String(!!currentMedia()?.paused);
    const bar = document.querySelector("ytmusic-player-bar")?.getBoundingClientRect();
    miniCard.dataset.position = settings.miniPosition;
    const bottom = Math.max(8, bar && bar.top > innerHeight * .5 ? innerHeight - bar.top + 8 : 84);
    miniCard.style.setProperty("--ja-mini-bottom", bottom + "px");
  }

  function updateMiniAspect(card, image) {
    const ratio = !settings.blackout && image.complete && image.naturalWidth && image.naturalHeight ?
      image.naturalWidth / image.naturalHeight : settings.blackout ? 1 : 16 / 9;
    const value = String(ratio);
    if (card.style.getPropertyValue("--ja-mini-ratio") !== value)
      card.style.setProperty("--ja-mini-ratio", value);
  }

  function openMiniPlayer(automatic = false) {
    if (miniCard) return;
    miniAutomatic = automatic;
    const card = document.createElement("aside");
    card.className = "ja-mini-card";
    card.setAttribute("aria-label", "Miniplayer");
    const center = document.createElement("div");
    center.className = "ja-mini-center";
    const image = document.createElement("img");
    image.alt = "";
    image.addEventListener("load", () => updateMiniAspect(card, image));
    const brand = document.createElement("span");
    brand.className = "ja-mini-brand";
    brand.innerHTML = noteIcon + '<span>Enhancer<small>for YouTube Music</small></span>';
    const play = document.createElement("button");
    play.type = "button";
    play.className = "ja-mini-play";
    play.title = "Play or pause";
    play.innerHTML = '<svg class="ja-pause-symbol" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19"/><path d="M15 12v16m10-16v16"/></svg><svg class="ja-play-symbol" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19"/><path d="m16 12 13 8-13 8z"/></svg>';
    play.addEventListener("click", togglePlayback);
    center.append(image, brand, play);
    function corner(label, symbol, action, side) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ja-mini-corner ja-mini-" + side;
      button.setAttribute("aria-label", label);
      button.title = label;
      button.innerHTML = symbol;
      button.addEventListener("click", action);
      card.appendChild(button);
    }
    card.appendChild(center);
    corner("Close and stop playback", '<svg viewBox="0 0 24 24"><path d="M8 8l8 8m0-8-8 8" stroke-linecap="round" stroke-width="2.3"/></svg>', () => closeMiniPlayer(true), "right");
    document.body.appendChild(card);
    miniCard = card;
    document.documentElement.classList.add("ja-custom-mini-visible");
    if (!automatic) {
      document.documentElement.classList.add("ja-mini-open");
      collapseNativePage();
    }
    card.addEventListener("contextmenu", event => {
      event.preventDefault();
      event.stopPropagation();
      showArtworkMenu(event.clientX, event.clientY, true);
    });
    syncMiniPlayer();
  }

  let observedPageOpen = null;
  function reconcileNativeMini() {
    const layout = document.querySelector("ytmusic-app-layout");
    if (!layout) return;
    const open = layout.hasAttribute("player-page-open");
    const wasOpen = observedPageOpen;
    observedPageOpen = open;
    if (!settingsReady || !settings.active || wasOpen !== true || open) return;
    const media = currentMedia();
    if (!media || media.paused) return;
    if (miniCard) {
      miniAutomatic = false;
      document.documentElement.classList.add("ja-mini-open");
    } else openMiniPlayer();
  }

  // The YouTube Music logo navigates home independently of the player toggle.
  // Show our card before that navigation can display the native floating video.
  window.addEventListener("click", event => {
    if (!settingsReady || !settings.active || !event.isTrusted || miniCard) return;
    const path = event.composedPath();
    const logo = path.some(node => node instanceof Element &&
      node.matches("ytmusic-logo, ytmusic-nav-bar #logo, ytmusic-nav-bar .logo, ytmusic-nav-bar a[href='/'], ytmusic-nav-bar a[href='https://music.youtube.com/']"));
    const media = currentMedia();
    if (logo && media && (!media.paused || Number.isFinite(media.duration) && media.duration > 0)) openMiniPlayer();
  }, true);

  function compactTitle(text) {
    const chars = Array.from(text.trim());
    return chars.length > 40 ? chars.slice(0, 37).join("").trimEnd() + "..." : text.trim();
  }

  function ensureShortTitle() {
    const bar = document.querySelector("ytmusic-player-bar .content-info-wrapper");
    const sources = settings.active && bar ? [...bar.querySelectorAll(".title, .subtitle, .byline")]
      .filter(el => !el.parentElement?.closest(".title, .subtitle, .byline")) : [];
    for (const old of document.querySelectorAll(".ja-original-title")) {
      if (!sources.includes(old)) {
        old.classList.remove("ja-original-title");
        if (old.nextElementSibling?.classList.contains("ja-short-title")) old.nextElementSibling.remove();
      }
    }
    for (const source of sources) {
      const text = source.textContent.trim(), short = compactTitle(text);
      let copy = source.nextElementSibling?.classList.contains("ja-short-title") ? source.nextElementSibling : null;
      if (short === text) {
        source.classList.remove("ja-original-title");
        copy?.remove();
        continue;
      }
      const style = getComputedStyle(source);
      if (!copy) {
        copy = document.createElement("span");
        copy.className = "ja-short-title";
        source.after(copy);
      }
      copy.style.font = style.font;
      copy.style.color = style.color;
      source.classList.add("ja-original-title");
      if (copy.textContent !== short) copy.textContent = short;
      copy.title = text;
    }
  }

  let savedVolume = null, volumeRestored = false, volumeSaveTimer = 0;
  chrome.storage.local.get(["playbackVolume"], result => {
    if (Number.isFinite(result.playbackVolume)) savedVolume = Math.max(0, Math.min(100, result.playbackVolume));
    restoreVolume();
  });
  function rememberVolume(value) {
    if (!settings.active || !Number.isFinite(value)) return;
    savedVolume = Math.max(0, Math.min(100, Math.round(value)));
    volumeRestored = true;
    clearTimeout(volumeSaveTimer);
    volumeSaveTimer = setTimeout(() => chrome.storage.local.set({ playbackVolume: savedVolume }), 400);
  }
  function restoreVolume() {
    if (!settingsReady || !settings.active || volumeRestored || savedVolume === null ||
        !document.querySelector("ytmusic-player-bar") || !currentMedia()) return;
    volumeRestored = true;
    document.dispatchEvent(new CustomEvent("eytm-volume-set", { detail: savedVolume }));
  }
  document.addEventListener("eytm-volume-user", event => rememberVolume(event.detail));

  let playbackPrefs = null, playbackRestored = false, playbackRestoring = false;
  let playbackSaveTimer = 0, playbackRetry = 0, playbackRetries = 0;
  chrome.storage.local.get(["playbackPreferences"], result => {
    playbackPrefs = result.playbackPreferences || {};
    updatePlaybackPreferences();
  });
  function savePlaybackPreferences() {
    if (!settings.active || !playbackRestored || playbackRestoring) return;
    const loop = nativeControl("loop"), shuffle = nativeControl("shuffle");
    if (!loop || !shuffle) return;
    playbackPrefs = { repeat: repeatState(loop), shuffle: controlOn(shuffle, "shuffle") };
    chrome.storage.local.set({ playbackPreferences: playbackPrefs });
  }
  function schedulePlaybackSave() {
    clearTimeout(playbackSaveTimer);
    playbackSaveTimer = setTimeout(savePlaybackPreferences, 350);
  }
  function updatePlaybackPreferences() {
    if (!settingsReady || !settings.active || !playbackPrefs || playbackRestored || playbackRestoring) return;
    if (!Object.keys(playbackPrefs).length) { playbackRestored = true; return; }
    const loop = nativeControl("loop"), shuffle = nativeControl("shuffle");
    if (!loop || !shuffle) {
      if (document.querySelector("ytmusic-player-bar") && !playbackRetry && playbackRetries++ < 15)
        playbackRetry = setTimeout(() => { playbackRetry = 0; updatePlaybackPreferences(); }, 2000);
      return;
    }
    playbackRestoring = true;
    (async () => {
      try {
        if (["off", "all", "one"].includes(playbackPrefs.repeat)) {
          for (let i = 0; i < 3 && repeatState(nativeControl("loop")) !== playbackPrefs.repeat; i++) {
            nativeControl("loop")?.click();
            await new Promise(resolve => setTimeout(resolve, 200));
          }
        }
        if (typeof playbackPrefs.shuffle === "boolean" && controlOn(nativeControl("shuffle"), "shuffle") !== playbackPrefs.shuffle)
          nativeControl("shuffle")?.click();
      } finally {
        playbackRestoring = false;
        playbackRestored = true;
      }
    })();
  }
  document.addEventListener("click", event => {
    if (!event.isTrusted || !settings.active) return;
    if (["loop", "shuffle"].some(kind => nativeControl(kind)?.contains(event.target))) schedulePlaybackSave();
  }, true);

  let upcoming = null, upcomingItem = null;
  function removeUpcoming() {
    upcoming?.remove();
    upcoming = upcomingItem = null;
  }
  function updateUpcoming() {
    const media = currentMedia();
    if (!settings.active || miniCard || !nativePageOpen() || !media || media.paused ||
        !Number.isFinite(media.duration) || media.duration - media.currentTime > 15 ||
        media.duration - media.currentTime <= 0 || repeatState(nativeControl("loop")) === "one") {
      removeUpcoming();
      return;
    }
    const items = [...document.querySelectorAll("ytmusic-player-queue-item")];
    const index = items.findIndex(item => item.hasAttribute("selected") ||
      item.getAttribute("aria-current") === "true" || item.classList.contains("selected"));
    const next = index >= 0 ? items[index + 1] : null;
    if (!next) { removeUpcoming(); return; }
    if (upcoming && upcomingItem === next) return;
    removeUpcoming();
    const title = next.querySelector(".title, .song-title")?.textContent?.trim();
    if (!title) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ja-upcoming";
    const art = document.createElement("span");
    art.className = "ja-upcoming-art";
    art.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v13a4 4 0 1 0 2 3V8l6 2V6z" fill="currentColor"/></svg>';
    const image = next.querySelector("img");
    let queueArt = "";
    const receiveArt = event => { if (typeof event.detail === "string") queueArt = event.detail; };
    document.addEventListener("eytm-queue-art-result", receiveArt);
    document.dispatchEvent(new CustomEvent("eytm-queue-art-get", { detail: index + 1 }));
    document.removeEventListener("eytm-queue-art-result", receiveArt);
    const src = queueArt || image?.currentSrc || image?.getAttribute("src") || image?.getAttribute("data-src");
    if (src) {
      const thumb = document.createElement("img");
      thumb.alt = "";
      thumb.addEventListener("error", () => thumb.remove(), { once: true });
      thumb.src = src;
      art.appendChild(thumb);
    }
    button.appendChild(art);
    const text = document.createElement("span"), label = document.createElement("small");
    label.textContent = "Up next";
    text.append(label, document.createTextNode(compactTitle(title)));
    button.appendChild(text);
    button.addEventListener("click", () => {
      let played = false;
      const receive = event => { played = event.detail === true; };
      document.addEventListener("eytm-play-next-result", receive);
      document.dispatchEvent(new CustomEvent("eytm-play-next"));
      document.removeEventListener("eytm-play-next-result", receive);
      if (!played) {
        const bar = document.querySelector("ytmusic-player-bar");
        const nextControl = bar?.querySelector(".next-button, #next-button, [aria-label='Next'], [title='Next']");
        const target = nextControl || next.querySelector("a[href*='watch'], #play-button, .play-button") || next;
        target.click();
      }
      removeUpcoming();
    });
    const bar = document.querySelector("ytmusic-player-bar")?.getBoundingClientRect();
    button.style.setProperty("--ja-upcoming-bottom", Math.max(12, bar ? innerHeight - bar.top + 12 : 100) + "px");
    document.body.appendChild(button);
    upcoming = button;
    upcomingItem = next;
  }
  document.addEventListener("timeupdate", event => {
    if (event.target instanceof HTMLMediaElement) updateUpcoming();
  }, true);
  for (const type of ["pause", "ended", "emptied"]) {
    document.addEventListener(type, removeUpcoming, true);
  }

  function clearTrackInfo() {
    nativeStats?.remove();
    nativeStats = null;
    for (const el of document.querySelectorAll(".ja-track-source")) el.classList.remove("ja-track-source");
    for (const el of document.querySelectorAll(".ja-track-info")) el.remove();
  }

  function ensureTrackStats() {
    const bar = document.querySelector("ytmusic-player-bar");
    const area = bar?.querySelector(".content-info-wrapper") || bar?.querySelector(".middle-controls");
    const subtitle = area?.querySelector(".subtitle, .byline");
    if (!settings.active || !subtitle) { clearTrackInfo(); return; }
    const detail = subtitle.textContent || "";
    const existing = detail.match(/[\d.,]+\s*[KMB]?\s*(?:views|likes)\b/gi) || [];
    const counts = [];
    const viewLabel = document.querySelector("ytmusic-player-page #main-panel [aria-label*='views' i]")?.getAttribute("aria-label") || "";
    const views = viewLabel.match(/[\d.,]+\s*[KMB]?\s*views\b/i);
    if (views && !existing.some(value => /views/i.test(value))) counts.push(views[0]);
    const like = document.querySelector("ytmusic-player-page ytmusic-like-button-renderer [aria-label*='likes' i], ytmusic-player-page ytmusic-like-button-renderer[aria-label*='likes' i]");
    const match = like?.getAttribute("aria-label")?.match(/[\d.,]+\s*[KMB]?\s*likes\b/i);
    if (match && !existing.some(value => /likes/i.test(value))) counts.push(match[0]);
    if (!counts.length) { nativeStats?.remove(); nativeStats = null; return; }
    if (!nativeStats?.isConnected || nativeStats.parentElement !== subtitle.parentElement) {
      nativeStats?.remove();
      nativeStats = document.createElement("span");
      nativeStats.className = "ja-native-stats";
      subtitle.after(nativeStats);
    }
    const text = counts.join(" · ");
    if (nativeStats.textContent !== text) nativeStats.textContent = text;
    const style = getComputedStyle(subtitle);
    const font = [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight, style.letterSpacing, style.color].join("|");
    if (nativeStats.dataset.font !== font) {
      Object.assign(nativeStats.style, {
        fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight,
        lineHeight: style.lineHeight, letterSpacing: style.letterSpacing, color: style.color
      });
      nativeStats.dataset.font = font;
    }
  }

  const popupSelector = "ytmusic-menu-popup-renderer";
  const itemSelector = [
    "ytmusic-menu-service-item-renderer", "ytmusic-menu-navigation-item-renderer",
    "ytmusic-toggle-menu-service-item-renderer", "ytmusic-menu-service-item-download-renderer",
    "ytmusic-menu-item-renderer"
  ].join(",");
  const playerMenuItems = [
    ["menuStartMix", "Start mix"],
    ["menuPlayNext", "Play next"],
    ["menuAddQueue", "Add to queue"],
    ["menuLike", "Like / dislike"],
    ["menuDownload", "Download"],
    ["menuPlaylist", "Save to playlist"],
    ["menuRemoveQueue", "Remove from queue"],
    ["menuArtist", "Go to artist"],
    ["menuShare", "Share"],
    ["menuReport", "Report"],
    ["menuPin", "Pin to Listen again"],
    ["menuDismiss", "Dismiss queue"],
    ["menuStats", "Stats for nerds"],
  ];
  const menuPaths = {
    "Start mix": '<path d="M9 8a6 6 0 0 0 0 8m6-8a6 6 0 0 1 0 8M5 4a11 11 0 0 0 0 16M19 4a11 11 0 0 1 0 16"/><circle cx="12" cy="12" r="1"/>',
    "Play next": '<path d="M3 6h14M3 11h14M3 16h8m4-3 5 3-5 3z"/>',
    "Like / dislike": '<path d="M8 10 12 3c3 0 3 3 2 6h5a2 2 0 0 1 2 2l-2 8H8zM3 10h5v10H3z"/>',
    "Remove from queue": '<circle cx="12" cy="12" r="9"/><path d="M7 12h10"/>',
    "Go to artist": '<circle cx="9" cy="7" r="3"/><path d="M3 19c0-5 12-5 12 0m2-8v7m0-7 5-1v6"/>',
    "Pin to Listen again": '<path d="m8 3 11 11m-9-9-3 7-3 1 7 7 1-3 6-4M11 17l-6 5"/>',
    "Dismiss queue": '<path d="M3 6h17M3 11h12M3 16h8m5-2 5 6m0-6-5 6"/>',
    "Stats for nerds": '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 16v-4m4 4V8m4 8v-6"/>',
    "Add to queue": '<path d="M3 6h12M3 11h12M3 16h7m7-3v7m-3-3h6"/>',
    "Download": '<path d="M12 3v12m-5-5 5 5 5-5M4 19h16"/>',
    "Save to playlist": '<path d="M3 6h15M3 11h15M3 16h8m6-3v8m-4-4h8"/>',
    "Share": '<path d="m14 4 7 7-7 7v-5c-5 0-8 2-11 6 0-8 4-12 11-12z"/>',
    "Report": '<path d="M5 21V4c5-4 9 4 15 0v11c-6 4-10-4-15 0"/>'
  };
  let playerMenu = null;
  let menuTrigger = null;

  function nativePopup() {
    return [...document.querySelectorAll(popupSelector)].reverse().find(el => el.getClientRects().length);
  }

  function nativeMenuItem(label) {
    const popup = nativePopup();
    if (!popup) return null;
    let items = [...popup.querySelectorAll(itemSelector)];
    if (!items.length) items = [...popup.querySelectorAll("tp-yt-paper-item, [role='menuitem']")];
    return items.find(item => {
      const text = (item.querySelector("yt-formatted-string, .text, .title")?.textContent ||
        item.textContent || "").trim().replace(/\s+/g, " ").toLowerCase();
      const aliases = label === "Like / dislike"
        ? ["add to liked songs", "remove from liked songs", "add to disliked songs", "remove from disliked songs", "like", "unlike", "dislike", "remove dislike"]
        : [label.toLowerCase()];
      return aliases.some(name => text === name || text.startsWith(name + " "));
    });
  }

  function downloadWebsiteUrl() {
    try {
      const url = new URL(settings.downloadSite);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch (_) { return ""; }
  }

  function copyShareLink(url) {
    // Copy synchronously first, before opening the destination takes focus.
    const field = document.createElement("textarea");
    field.value = url;
    field.style.cssText = "position:fixed;left:-9999px;top:0";
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch (_) {}
    field.remove();
    if (copied) { notify("Music link copied"); return; }
    if (!navigator.clipboard?.writeText) { notify("Could not copy music link"); return; }
    navigator.clipboard.writeText(url).then(
      () => notify("Music link copied"),
      () => notify("Could not copy music link")
    );
  }

  function handoffDownload() {
    const site = downloadWebsiteUrl();
    if (!site) { notify("Set a website URL in Enhancer settings"); return; }
    const url = musicUrl();
    if (!url) { notify("Music URL unavailable"); return; }
    const shareUrl = "https://youtu.be/" + new URL(url).searchParams.get("v");
    // Keep the tab opening inside the original click gesture.
    copyShareLink(shareUrl);
    window.open(site, "_blank", "noopener,noreferrer");
  }

  function normalizeSettings(raw) {
    const result = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, raw?.[key] ?? value]));
    if (![1, 3, 5, 10, 20].includes(result.volumeStep)) result.volumeStep = 5;
    if (!["center", "bottom"].includes(result.visualizerAlignment)) result.visualizerAlignment = "center";
    if (![12, 16, 20].includes(result.visualizerBars)) result.visualizerBars = 16;
    if (!["classic", "bars", "dial"].includes(result.volumeStyle)) result.volumeStyle = "classic";
    if (result.miniPosition === "top-center") result.miniPosition = "top-right";
    if (result.miniPosition === "bottom-center") result.miniPosition = "bottom-right";
    if (!["top-left", "top-right", "bottom-left", "bottom-right"].includes(result.miniPosition)) result.miniPosition = "bottom-right";
    result.downloadSite = typeof result.downloadSite === "string" ? result.downloadSite : "";
    return result;
  }

  function closePlayerMenu() {
    playerMenu?.remove();
    playerMenu = null;
    menuTrigger?.setAttribute("aria-expanded", "false");
    menuTrigger = null;
  }

  function menuButton(bar) {
    const host = bar?.querySelector("ytmusic-menu-renderer") || bar?.querySelector("#menu");
    const button = host?.querySelector("button, tp-yt-paper-icon-button, yt-icon-button, [role='button']") ||
      host || bar?.querySelector("[aria-label*='more' i]");
    return { host: host || button, button };
  }

  // Open the native menu only to invoke an action. It stays hidden during the handoff.
  function invokeNativeAction(label, trigger) {
    if (!trigger?.isConnected) { notify(label + " is unavailable"); return; }
    document.documentElement.classList.add("ja-proxy-menu");
    trigger.click();
    const deadline = performance.now() + 1000;
    function finish() {
      // Let the native dropdown finish closing before restoring its visibility.
      setTimeout(() => document.documentElement.classList.remove("ja-proxy-menu"), 120);
    }
    function attempt() {
      const item = nativeMenuItem(label);
      if (item) {
        const dropdown = item.closest("tp-yt-iron-dropdown, iron-dropdown");
        item.click();
        if (typeof dropdown?.close === "function") dropdown.close();
        requestAnimationFrame(finish);
      } else if (performance.now() < deadline) requestAnimationFrame(attempt);
      else {
        const dropdown = nativePopup()?.closest("tp-yt-iron-dropdown, iron-dropdown");
        if (typeof dropdown?.close === "function") dropdown.close();
        finish();
        notify(label + " is unavailable for this track");
      }
    }
    attempt();
  }

  function showPlayerMenu(trigger) {
    if (playerMenu) { closePlayerMenu(); return; }
    menuTrigger = trigger;
    trigger.setAttribute("aria-expanded", "true");
    const menu = document.createElement("div");
    menu.className = "ja-player-menu";
    menu.setAttribute("role", "menu");
    for (const [setting, label] of playerMenuItems) {
      if (!settings[setting]) continue;
      const path = menuPaths[label] || '<path d="M4 6h16M4 12h16M4 18h10"/>';
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "menuitem");
      button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        path + '</svg><span>' + label + '</span>';
      button.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        const source = menuTrigger;
        closePlayerMenu();
        if (label === "Download") {
          if (settings.externalDownload) handoffDownload();
          else invokeNativeAction(label, source);
          return;
        }
        invokeNativeAction(label, source);
      });
      menu.appendChild(button);
    }
    if (!menu.children.length) {
      const empty = document.createElement("span");
      empty.className = "ja-menu-empty";
      empty.textContent = "No actions selected";
      menu.appendChild(empty);
    }
    document.body.appendChild(menu);
    playerMenu = menu;
    const anchor = trigger.getBoundingClientRect(), box = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(anchor.left, innerWidth - box.width - 8)) + "px";
    const y = anchor.top >= box.height + 12 ? anchor.top - box.height - 6 :
      Math.min(anchor.bottom + 6, innerHeight - box.height - 8);
    menu.style.top = Math.max(8, y) + "px";
    menu.querySelector("button")?.focus();
  }

  function isPlayerBarBlank(target) {
    if (!(target instanceof Element)) return false;
    return target.matches("ytmusic-player-bar, .left-controls, .middle-controls, .right-controls, .right-controls-buttons, .content-info-wrapper") &&
      !!target.closest("ytmusic-player-bar");
  }

  function isPageToggle(target) {
    const toggle = playerPageToggle();
    return !!(toggle && target instanceof Element && (toggle === target || toggle.contains(target)));
  }

  // Route the native corner triangle to the same card as Quick Actions.
  window.addEventListener("click", event => {
    if (!settings.active || !event.isTrusted || !(isPageToggle(event.target) || isPlayerBarBlank(event.target))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (miniCard) closeMiniPlayer(false, true);
    else openMiniPlayer();
  }, true);

  function playerMenuTrigger(target) {
    const bar = target instanceof Element && target.closest("ytmusic-player-bar");
    if (!bar) return null;
    const { host, button } = menuButton(bar);
    return host?.contains(target) || button?.contains(target) ? button : null;
  }
  window.addEventListener("pointerdown", event => {
    if (playerMenu && !playerMenu.contains(event.target) && !playerMenuTrigger(event.target)) closePlayerMenu();
  }, true);
  window.addEventListener("blur", closePlayerMenu);
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup"]) {
    window.addEventListener(type, event => {
      if (settings.active && event.isTrusted && (playerMenuTrigger(event.target) || isPageToggle(event.target) || isPlayerBarBlank(event.target))) {
        event.stopImmediatePropagation();
      }
    }, true);
  }
  window.addEventListener("click", event => {
    if (!settings.active || !event.isTrusted || !(event.target instanceof Element)) return;
    const trigger = playerMenuTrigger(event.target);
    if (trigger) {
      event.preventDefault();
      event.stopImmediatePropagation();
      showPlayerMenu(trigger);
    } else if (playerMenu && !playerMenu.contains(event.target)) closePlayerMenu();
  }, true);
  window.addEventListener("keydown", event => {
    if (!playerMenu) return;
    if (event.key === "Escape") { closePlayerMenu(); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const buttons = [...playerMenu.querySelectorAll("button")];
      if (!buttons.length) return;
      const index = buttons.indexOf(document.activeElement);
      buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length].focus();
      event.preventDefault();
    }
  }, true);
  window.addEventListener("contextmenu", event => {
    if (settings.active && event.target instanceof Element && event.target.closest("ytmusic-player-bar")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      closePlayerMenu();
    }
  }, true);
  window.addEventListener("resize", closePlayerMenu);

  function ensurePlaylistShortcut() {
    const bar = document.querySelector("ytmusic-player-bar");
    let shortcut = bar?.querySelector(".ja-playlist-shortcut");
    if (!settings.active || settings.hidePlaylist) { shortcut?.remove(); return; }
    if (!bar) return;
    const { host, button } = menuButton(bar);
    if (!host || !button || !host.parentElement) return;
    if (!shortcut) {
      shortcut = document.createElement("button");
      shortcut.type = "button";
      shortcut.className = "ja-playlist-shortcut";
      shortcut.title = "Save to playlist";
      shortcut.setAttribute("aria-label", "Save to playlist");
      shortcut.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h15M3 11h15M3 16h8m6-3v8m-4-4h8"/></svg>';
      shortcut.addEventListener("click", () => {
        const current = menuButton(document.querySelector("ytmusic-player-bar"));
        invokeNativeAction("Save to playlist", current.button);
      });
    }
    for (const duplicate of bar.querySelectorAll(".ja-playlist-shortcut")) {
      if (duplicate !== shortcut) duplicate.remove();
    }
    if (shortcut.nextElementSibling !== host) host.before(shortcut);
  }

  let toastTimer = 0;
  function notify(message) {
    let toast = document.querySelector(".ja-toast");
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "ja-toast";
      toast.setAttribute("role", "status");
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.remove(), 2200);
  }

  async function copyMusicUrl() {
    const url = musicUrl();
    if (!url) { notify("Music URL unavailable"); return; }
    try {
      await navigator.clipboard.writeText(url);
      notify("Music URL copied");
    } catch (_) { notify("Could not copy music URL"); }
  }

  function showArtworkMenu(x, y, inMini = false) {
    closeArtworkMenu();
    const menu = document.createElement("div");
    menu.className = "ja-art-menu";
    menu.setAttribute("role", "menu");
    for (const [kind, label] of [["loop", "Loop"], ["shuffle", "Shuffle"], ["mini", inMini ? "Fullscreen" : "Miniplayer"], ["copy", "Copy music URL"]]) {
      const button = document.createElement("button");
      button.type = "button";
      const toggle = kind === "loop" || kind === "shuffle";
      button.setAttribute("role", toggle ? "menuitemcheckbox" : "menuitem");
      const icon = inMini && kind === "mini"
        ? '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/></svg>'
        : menuIcon(kind);
      button.innerHTML = icon + "<span>" + label + "</span><i></i>";
      const refresh = () => {
        if (!toggle) return;
        const control = nativeControl(kind);
        const on = controlOn(control, kind);
        button.disabled = !control;
        button.setAttribute("aria-checked", String(on));
        button.querySelector("i").innerHTML = on ? menuIcon("check") : "";
      };
      refresh();
      button.addEventListener("click", async () => {
        closeArtworkMenu();
        if (kind === "mini") {
          if (inMini) closeMiniPlayer(false, true);
          else openMiniPlayer();
          return;
        }
        if (kind === "copy") { await copyMusicUrl(); return; }
        const control = nativeControl(kind);
        if (!control) return;
        const want = !controlOn(control, kind);
        button.disabled = true;
        const attempts = kind === "loop" ? 3 : 1;
        for (let attempt = 0; attempt < attempts; attempt++) {
          control.click();
          await new Promise(resolve => setTimeout(resolve, 180));
          const current = nativeControl(kind);
          if (kind === "loop" ? repeatState(current) === (want ? "one" : "off")
                              : controlOn(current, kind) === want) break;
        }
        refresh();
        if (toggle) schedulePlaybackSave();
      });
      menu.appendChild(button);
    }
    document.body.appendChild(menu);
    artworkMenu = menu;
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.max(4, Math.min(x, innerWidth - rect.width - 4)) + "px";
    menu.style.top = Math.max(4, Math.min(y, innerHeight - rect.height - 4)) + "px";
    menu.querySelector("button:not(:disabled)")?.focus();
  }

  document.addEventListener("pointerdown", event => {
    if (artworkMenu && !artworkMenu.contains(event.target)) closeArtworkMenu();
    if (event.button === 2 && overArtwork(event)) {
      rightHeld = true;
      rightScrolled = false;
    }
  }, true);
  window.addEventListener("pointerup", event => {
    if (event.button !== 2) return;
    if (rightHeld && !rightScrolled && overArtwork(event)) showArtworkMenu(event.clientX, event.clientY);
    rightHeld = false;
  }, true);
  document.addEventListener("click", event => {
    if (artworkMenu && !artworkMenu.contains(event.target)) closeArtworkMenu();
  }, true);
  document.addEventListener("focusin", event => {
    if (artworkMenu && !artworkMenu.contains(event.target)) closeArtworkMenu();
  }, true);
  window.addEventListener("blur", () => { rightHeld = false; closeArtworkMenu(); });
  window.addEventListener("pointermove", event => {
    if (rightHeld && !(event.buttons & 2)) rightHeld = false;
  }, true);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeArtworkMenu();
    if (artworkMenu && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      const buttons = [...artworkMenu.querySelectorAll("button:not(:disabled)")];
      if (!buttons.length) return;
      if (!buttons.length) return;
      const index = buttons.indexOf(document.activeElement);
      buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length].focus();
      event.preventDefault();
    }
  }, true);
  document.addEventListener("contextmenu", event => {
    if (artworkMenu && !artworkMenu.contains(event.target)) closeArtworkMenu();
    if (overArtwork(event)) event.preventDefault();
  }, true);
  document.addEventListener("wheel", event => {
    if (!settings.artworkVolume || !rightHeld || !overArtwork(event) || !event.deltaY) return;
    rightScrolled = true;
    closeArtworkMenu();
    event.preventDefault();
    event.stopPropagation();
    siteVolume = null;
    document.dispatchEvent(new CustomEvent("eytm-volume-get"));
    if (siteVolume === null) return;
    const delta = event.deltaMode === 1 ? event.deltaY * 16 :
      event.deltaMode === 2 ? event.deltaY * 100 : event.deltaY;
    const now = Date.now();
    if (now - lastWheelTime > 200 || Math.sign(wheelRemainder) !== Math.sign(delta)) wheelRemainder = 0;
    lastWheelTime = now;
    wheelRemainder += delta;
    const ticks = Math.min(3, Math.floor(Math.abs(wheelRemainder) / 80));
    if (!ticks) return;
    wheelRemainder -= Math.sign(wheelRemainder) * ticks * 80;
    const step = ticks * settings.volumeStep;
    const volume = Math.max(0, Math.min(100, siteVolume - Math.sign(delta) * step));
    document.dispatchEvent(new CustomEvent("eytm-volume-set", { detail: volume }));
    if (volumeNotice) {
      volumeNotice.textContent = (siteVolume ?? volume) + "%";
      volumeNotice.classList.add("visible");
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => volumeNotice?.classList.remove("visible"), 700);
    }
  }, { capture: true, passive: false });

  function applySettings() {
    if (!settings.active) {
      closePlayerMenu();
      closeArtworkMenu();
      if (miniCard) closeMiniPlayer();
      clearTrackInfo();
    }
    const classes = document.documentElement.classList;
    document.dispatchEvent(new CustomEvent("eytm-leave-policy", { detail: settings.active }));
    classes.toggle("ja-active", settings.active);
    classes.toggle("ja-hide-avatars", settings.active && settings.avatars);
    classes.toggle("ja-hide-other", settings.active && settings.otherImages);
    classes.toggle("ja-hide-panel", settings.active && settings.hidePanel);
    enabled = settings.active && (settings.onlyArtwork || settings.blackout);
    classes.toggle("ja-hide-likes", settings.active && settings.hideLikes);
    classes.toggle("ja-mask-video", settings.active && (settings.onlyArtwork || settings.blackout));
    if (!settings.miniAuto && miniAutomatic) closeMiniPlayer();
    update();
  }

  function update() {
    watchPlayerBar();
    ensureVisualizer();
    ensureVolumeControl();
    ensurePlayerButton();
    ensurePlaylistShortcut();
    ensureTrackStats();
    ensureShortTitle();
    updatePlaybackPreferences();
    restoreVolume();
    updateUpcoming();
    syncMiniPlayer();
    if (!enabled || !document.body) { if (overlay) remove(); return; }
    preferSongPlayback();
    ensureOverlay();
    overlay.classList.toggle("ja-blackout", settings.blackout);
    if (settings.blackout) {
      if (key) { generation++; key = ""; }
      position();
      schedulePosition();
      return;
    }
    const urls = sources();
    const newKey = JSON.stringify(urls);
    if (newKey !== key) {
      key = newKey;
      load(urls);
    }
    position();
    schedulePosition();
  }

  // Position only when layout changes. The artwork is anchored to the panel.
  function schedulePosition() {
    if (!enabled || !overlay || frame) return;
    frame = requestAnimationFrame(() => { frame = 0; position(); });
  }
  chrome.storage.local.get(["settings"], result => {
    settings = normalizeSettings(result.settings);
    settingsReady = true;
    applySettings();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      settings = normalizeSettings(changes.settings.newValue);
      applySettings();
    }
  });
  document.addEventListener("yt-navigate-finish", () => {
    watchPlayerBar();
    watchLayout();
    reconcileNativeMini();
    if (miniCard) requestAnimationFrame(syncMiniPlayer);
    update();
  });
  document.addEventListener("load", event => {
    if (event.target instanceof HTMLImageElement && event.target.closest("ytmusic-player-bar"))
      update();
  }, true);
  let updateFrame = 0;
  function scheduleUpdate() {
    if (updateFrame) return;
    updateFrame = requestAnimationFrame(() => { updateFrame = 0; update(); });
  }
  const observer = new MutationObserver(scheduleUpdate);
  const watchedBars = new WeakSet();
  function watchPlayerBar() {
    const toggle = document.querySelector("ytmusic-av-toggle");
    if (toggle && !watchedBars.has(toggle)) {
      watchedBars.add(toggle);
      observer.observe(toggle, { attributes: true, subtree: true,
        attributeFilter: ["playback-mode", "aria-pressed", "aria-selected"] });
    }
    const likes = document.querySelector("ytmusic-player-page ytmusic-like-button-renderer");
    if (likes && !watchedBars.has(likes)) {
      watchedBars.add(likes);
      observer.observe(likes, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-label"] });
    }
    const bar = document.querySelector("ytmusic-player-bar");
    if (bar && !watchedBars.has(bar)) {
      watchedBars.add(bar);
      observer.observe(bar, { subtree: true, childList: true, attributes: true,
        attributeFilter: ["src", "srcset"] });
    }
  }
  watchPlayerBar();
  const layoutObserver = new MutationObserver(() => {
    watchPlayerBar();
    reconcileNativeMini();
    schedulePosition();
  });
  function watchLayout() {
    const layout = document.querySelector("ytmusic-app-layout");
    if (layout && !watchedBars.has(layout)) {
      watchedBars.add(layout);
      observedPageOpen = layout.hasAttribute("player-page-open");
      layoutObserver.observe(layout, { attributes: true, attributeFilter: ["player-page-open"] });
    }
  }
  watchLayout();
  const bootstrap = new MutationObserver(() => {
    watchPlayerBar();
    watchLayout();
    if (document.querySelector("ytmusic-player-bar") && document.querySelector("ytmusic-app-layout")) bootstrap.disconnect();
  });
  bootstrap.observe(document.documentElement, { childList: true, subtree: true });
  // Optional floating artwork while the expanded player scrolls out of view.
  let autoScrollFrame = 0;
  function checkAutoMini() {
    autoScrollFrame = 0;
    if (!settings.active || !settings.miniAuto) {
      if (miniAutomatic) closeMiniPlayer();
      return;
    }
    if (miniCard && !miniAutomatic) return;
    const page = document.querySelector("ytmusic-player-page");
    const layout = document.querySelector("ytmusic-app-layout");
    const toggle = playerPageToggle();
    const label = [toggle?.getAttribute("aria-label"), toggle?.title].join(" ").toLowerCase();
    const open = layout?.hasAttribute("player-page-open") || /close player page|collapse|minimize|minimise/.test(label);
    const art = page?.querySelector("#song-image, .song-image, video");
    const rect = art?.getBoundingClientRect();
    const scrolled = !!(open && rect && rect.height > 0 && rect.bottom <= 80);
    if (scrolled && !miniCard) openMiniPlayer(true);
    else if (!scrolled && miniAutomatic) closeMiniPlayer();
  }
  window.addEventListener("scroll", () => {
    if (!autoScrollFrame) autoScrollFrame = requestAnimationFrame(checkAutoMini);
  }, true);
  window.addEventListener("scroll", schedulePosition, true);
  window.addEventListener("resize", schedulePosition);
  for (const type of ["play", "pause", "volumechange"]) {
    document.addEventListener(type, () => { if (miniCard) syncMiniPlayer(); }, true);
  }
})();
