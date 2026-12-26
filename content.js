(() => {
  "use strict";
  const defaults = { onlyArtwork: true, avatars: false, otherImages: false };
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
    overlay = picture = null;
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
  function position() {
    if (!enabled || !overlay) return;
    const rect = playerRect();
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
  function applySettings() {
    const classes = document.documentElement.classList;
    classes.toggle("ja-hide-avatars", settings.avatars);
    classes.toggle("ja-hide-other", settings.otherImages);
    enabled = settings.onlyArtwork;
    update();
  }

  function update() {
    if (!enabled || !document.body) { if (overlay) remove(); return; }
    preferSongPlayback();
    ensureOverlay();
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
