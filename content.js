(() => {
  "use strict";
  const defaults = { active: true, onlyArtwork: true, avatars: false, otherImages: false, blackout: false, hidePanel: false };
  let settings = { ...defaults };
  let enabled = false;
  let overlay = null;
  let picture = null;
  let key = "";
  let generation = 0;
  let loaded = false;
  let frame = 0;
  let playerElement = null;
  let lastGeometry = "";
  let lastSongAttempt = 0;
  let rightHeld = false;
  let volumeNotice = null;
  let noticeTimer = 0;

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
          append(url.href.replace(/=w\d+-h\d+/, "=w3000-h3000"));
          append(url.href.replace(/=w\d+-h\d+/, "=w1600-h1600"));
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

  function visibleRect(el) {
    if (!el?.isConnected || !el.getClientRects().length) return null;
    if (el.checkVisibility && !el.checkVisibility({ checkVisibilityCSS: true })) return null;
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1 && rect.bottom > 0 &&
      rect.top < innerHeight && rect.right > 0 && rect.left < innerWidth ? rect : null;
  }

  function playerRect() {
    const cached = visibleRect(playerElement);
    if (cached) return cached;
    playerElement = null;
    const selectors = [
      "ytmusic-player-page ytmusic-player",
      "ytmusic-player-page #player",
      "ytmusic-player",
      "ytmusic-player-page #movie_player",
      "ytmusic-player-page #song-image"
    ];
    for (const selector of selectors) {
      for (const el of document.querySelectorAll(selector)) {
        const rect = visibleRect(el);
        if (rect && rect.width >= 100 && rect.height >= 80) {
          playerElement = el;
          return rect;
        }
      }
    }
    return null;
  }

  function remove() {
    generation++;
    if (overlay) overlay.remove();
    overlay = picture = volumeNotice = null;
    rightHeld = false;
    clearTimeout(noticeTimer);
    key = "";
    loaded = false;
    playerElement = null;
    lastGeometry = "";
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
          position();
        };
        if (probe.decode) probe.decode().then(commit, commit);
        else commit();
      };
      probe.src = url;
    });
  }
  // The overlay lives outside the site player. Limit it to the usable content
  // area so it cannot cover navigation, the guide, or the playback controls.
  function safePlayerRect(rect) {
    let left = 0, top = 0, right = innerWidth, bottom = innerHeight;
    for (const nav of document.querySelectorAll("ytmusic-nav-bar")) {
      const r = visibleRect(nav);
      if (r && r.top < innerHeight * .2) top = Math.max(top, r.bottom);
    }
    for (const bar of document.querySelectorAll("ytmusic-player-bar")) {
      const r = visibleRect(bar);
      if (r && r.top > innerHeight * .5) bottom = Math.min(bottom, r.top);
    }
    for (const guide of document.querySelectorAll(
      "#mini-guide, ytmusic-guide-renderer, tp-yt-app-drawer#guide"
    )) {
      const r = visibleRect(guide);
      if (r && r.left < innerWidth * .15 && r.width < innerWidth * .4)
        left = Math.max(left, r.right);
    }
    if (!settings.hidePanel) {
      const main = visibleRect(document.querySelector("ytmusic-player-page #main-panel"));
      if (main && main.width >= 100) right = Math.min(right, main.right);
    }
    const x = Math.max(rect.left, left);
    const y = Math.max(rect.top, top);
    const r = Math.min(rect.right, right);
    const b = Math.min(rect.bottom, bottom);
    return r > x && b > y ? { left: x, top: y, width: r - x, height: b - y } : null;
  }

  function position() {
    if (!enabled || !overlay) return;
    const raw = playerRect();
    const rect = raw && safePlayerRect(raw);
    if (!rect) {
      overlay.style.display = "none";
      return;
    }
    const geometry = [rect.left, rect.top, rect.width, rect.height]
      .map(n => Math.round(n * 10) / 10);
    const signature = geometry.join(",");
    if (signature === lastGeometry && overlay.style.display === "block") return;
    lastGeometry = signature;
    Object.assign(overlay.style, {
      display: "block",
      left: geometry[0] + "px",
      top: geometry[1] + "px",
      width: geometry[2] + "px",
      height: geometry[3] + "px"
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
      if (controls) controls.prepend(button);
      else bar.appendChild(button);
    }
    button.setAttribute("aria-pressed", String(settings.active));
    button.setAttribute("aria-label", settings.active ? "Turn Enhancer off" : "Turn Enhancer on");
    button.title = settings.active ? "Enhancer is on" : "Enhancer is off";
  }

  function overArtwork(event) {
    if (!enabled || !overlay || overlay.style.display !== "block") return false;
    const r = overlay.getBoundingClientRect();
    return event.clientX >= r.left && event.clientX <= r.right &&
      event.clientY >= r.top && event.clientY <= r.bottom;
  }

  document.addEventListener("pointerdown", event => {
    if (event.button === 2 && overArtwork(event)) {
      rightHeld = true;
      event.preventDefault();
    }
  }, true);
  window.addEventListener("pointerup", event => { if (event.button === 2) rightHeld = false; }, true);
  window.addEventListener("blur", () => { rightHeld = false; });
  window.addEventListener("pointermove", event => {
    if (rightHeld && !(event.buttons & 2)) rightHeld = false;
  }, true);
  document.addEventListener("contextmenu", event => {
    if (overArtwork(event)) event.preventDefault();
  }, true);
  document.addEventListener("wheel", event => {
    if (!rightHeld || !overArtwork(event) || !event.deltaY) return;
    const media = document.querySelector("ytmusic-player video") || document.querySelector("video");
    if (!media) return;
    event.preventDefault();
    event.stopPropagation();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 :
      event.deltaMode === 2 ? event.deltaY * 100 : event.deltaY;
    const step = Math.min(0.08, Math.max(0.01, Math.abs(delta) / 2000));
    media.volume = Math.max(0, Math.min(1, media.volume + (delta < 0 ? step : -step)));
    if (delta < 0 && media.muted) media.muted = false;
    const volume = media.muted ? 0 : Math.round(media.volume * 100);
    if (volumeNotice) {
      volumeNotice.textContent = "Volume " + volume + "%";
      volumeNotice.classList.add("visible");
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => volumeNotice?.classList.remove("visible"), 700);
    }
  }, { capture: true, passive: false });

  function applySettings() {
    const classes = document.documentElement.classList;
    classes.toggle("ja-hide-avatars", settings.active && settings.avatars);
    classes.toggle("ja-hide-other", settings.active && settings.otherImages);
    classes.toggle("ja-hide-panel", settings.active && settings.hidePanel);
    enabled = settings.active && (settings.onlyArtwork || settings.blackout);
    update();
  }

  function update() {
    ensurePlayerButton();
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

  // Follow the site's animated player bounds on every paint.
  function trackPlayer() {
    frame = 0;
    if (!enabled || !overlay) return;
    position();
    frame = requestAnimationFrame(trackPlayer);
  }

  function schedulePosition() {
    if (enabled && overlay && !frame) frame = requestAnimationFrame(trackPlayer);
  }
  chrome.storage.local.get(["settings"], result => {
    settings = { ...defaults, ...result.settings };
    applySettings();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      settings = { ...defaults, ...changes.settings.newValue };
      applySettings();
    }
  });
  document.addEventListener("yt-navigate-finish", update);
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
    const bar = document.querySelector("ytmusic-player-bar");
    if (bar && !watchedBars.has(bar)) {
      watchedBars.add(bar);
      observer.observe(bar, { subtree: true, childList: true, attributes: true,
        attributeFilter: ["src", "srcset"] });
    }
  }
  watchPlayerBar();
  setInterval(watchPlayerBar, 1000);
  window.addEventListener("scroll", schedulePosition, true);
  window.addEventListener("resize", schedulePosition);
  setInterval(update, 1000);
})();
