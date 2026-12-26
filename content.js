(() => {
  "use strict";
  const defaults = { active: true, onlyArtwork: true, avatars: false, otherImages: false, blackout: false, hidePanel: true, artworkVolume: true, externalDownload: false, downloadSite: "" };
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
  let rightScrolled = false;
  let artworkMenu = null;
  let miniWindow = null;
  let miniView = null;
  let lastMiniCollapse = 0;
  let nativeMiniLocked = false;
  let dockCheckTimer = 0;
  let siteVolume = null;
  let volumeControl = null;
  let wheelRemainder = 0;
  let lastWheelTime = 0;
  let volumeNotice = null;
  let noticeTimer = 0;
  document.addEventListener("eytm-volume-state", event => {
    if (!Number.isFinite(event.detail)) return;
    siteVolume = Math.max(0, Math.min(100, event.detail));
    if (volumeControl) {
      volumeControl.value = String(siteVolume);
      volumeControl.style.setProperty("--volume", siteVolume + "%");
      volumeControl.setAttribute("aria-valuetext", siteVolume + "%");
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
    closeArtworkMenu();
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
    const rect = raw && safePlayerRect({
      left: raw.left - 3, top: raw.top - 3, right: raw.right + 3, bottom: raw.bottom + 3
    });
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
        button.classList.remove("ja-toggle-pulse");
        void button.offsetWidth;
        button.classList.add("ja-toggle-pulse");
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

  function ensureVolumeControl() {
    if (!settings.active) {
      volumeControl?.closest(".ja-native-volume")?.remove();
      volumeControl = null;
      return;
    }
    const bar = document.querySelector("ytmusic-player-bar");
    if (!bar) return;
    if (!volumeControl?.isConnected || !bar.contains(volumeControl)) {
      volumeControl?.closest(".ja-native-volume")?.remove();
      const wrapper = document.createElement("span");
      wrapper.className = "ja-native-volume";
      const input = document.createElement("input");
      input.type = "range";
      input.min = "0";
      input.max = "100";
      input.step = "1";
      input.value = String(siteVolume ?? 50);
      input.setAttribute("aria-label", "Enhancer player volume");
      input.addEventListener("input", () => {
        const value = Number(input.value);
        input.style.setProperty("--volume", value + "%");
        input.setAttribute("aria-valuetext", value + "%");
        document.dispatchEvent(new CustomEvent("eytm-volume-set", { detail: value }));
      });
      wrapper.appendChild(input);
      const icon = bar.querySelector("#volume-icon") ||
        bar.querySelector("[aria-label*='mute' i], button[aria-label*='volume' i], tp-yt-paper-icon-button[aria-label*='volume' i]");
      const button = icon?.closest("tp-yt-paper-icon-button, button, [role='button']") || icon;
      const group = button?.closest("#volume-container, .volume-controls, .volume");
      const anchor = group && bar.contains(group) ? group : button;
      if (anchor && bar.contains(anchor)) anchor.after(wrapper);
      else (bar.querySelector(".right-controls-buttons, .right-controls, #right-controls") || bar).appendChild(wrapper);
      volumeControl = input;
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

  const miniKey = "enhancer-ytm-docked";
  function rememberMini(docked) {
    try {
      if (docked) sessionStorage.setItem(miniKey, "1");
      else sessionStorage.removeItem(miniKey);
    } catch (_) {}
  }

  function nativePlayerExpanded() {
    const bar = document.querySelector("ytmusic-player-bar");
    const toggle = bar?.querySelector("[aria-label*='player page' i]") ||
      bar?.querySelector(".toggle-player-page-button, #toggle-player-page-button");
    if (!toggle) return null;
    const expanded = toggle.getAttribute("aria-expanded");
    const label = [toggle.getAttribute("aria-label"), toggle.title, toggle.textContent].join(" ").toLowerCase();
    if (expanded === "true" || /close player page|collapse|minimize|minimise/.test(label)) return true;
    if (expanded === "false" || /expand|open player|maximize|maximise/.test(label)) return false;
    const layout = document.querySelector("ytmusic-app-layout");
    if (layout) return layout.hasAttribute("player-page-open");
    return null;
  }

  function setNativePlayerExpanded(want) {
    const state = nativePlayerExpanded();
    if (state === null || state === want) return;
    const bar = document.querySelector("ytmusic-player-bar");
    const toggle = bar?.querySelector("[aria-label*='player page' i]") ||
      bar?.querySelector(".toggle-player-page-button, #toggle-player-page-button");
    const target = toggle?.matches("button, [role='button']") ? toggle :
      toggle?.querySelector("button, [role='button']") || toggle;
    target?.click();
  }

  let artMotion = null;
  function artBounds(img, ratio = 0) {
    if (!img?.isConnected) return null;
    const r = img.getBoundingClientRect();
    const aspect = ratio || (img.naturalWidth / img.naturalHeight);
    if (!r.width || !r.height || !Number.isFinite(aspect) || aspect <= 0) return null;
    const width = Math.min(r.width, r.height * aspect), height = width / aspect;
    return { left: r.left + (r.width - width) / 2, top: r.top + (r.height - height) / 2, width, height };
  }

  function moveArtwork(from, to, image, destination) {
    if (artMotion) artMotion();
    if (!from || !to || !image || !destination || !Element.prototype.animate ||
        matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const clone = document.createElement("img");
    clone.src = image;
    clone.className = "ja-art-flight";
    Object.assign(clone.style, {
      left: from.left + "px", top: from.top + "px",
      width: from.width + "px", height: from.height + "px"
    });
    document.body.appendChild(clone);
    const oldOpacity = destination.style.opacity;
    destination.style.opacity = "0";
    const animation = clone.animate([
      { transform: "translate(0,0) scale(1,1)" },
      { transform: "translate(" + (to.left - from.left) + "px," + (to.top - from.top) +
        "px) scale(" + (to.width / from.width) + "," + (to.height / from.height) + ")" }
    ], { duration: 280, easing: "cubic-bezier(.2,.75,.25,1)", fill: "both" });
    const cleanup = () => {
      animation.cancel();
      clone.remove();
      destination.style.opacity = oldOpacity;
      if (artMotion === cleanup) artMotion = null;
    };
    artMotion = cleanup;
    animation.finished.then(cleanup, cleanup);
  }

  function updateVideoMask() {
    document.documentElement.classList.toggle("ja-mask-video",
      !!(settings.active && (settings.onlyArtwork || settings.blackout || miniWindow || nativeMiniLocked)));
  }

  function closeMiniPlayer(restore = true) {
    const image = miniView?.image;
    const from = artBounds(image);
    const src = image?.currentSrc || image?.src;
    if (artMotion) artMotion();
    if (restore) setNativeMiniLock(false);
    miniWindow?.remove();
    miniWindow = miniView = null;
    document.documentElement.classList.remove("ja-mini-docked");
    rememberMini(false);
    updateVideoMask();
    if (restore) {
      setNativePlayerExpanded(true);
      const deadline = performance.now() + 400;
      function returnArtwork() {
        if (miniWindow || !settings.active || !from) return;
        position();
        const to = artBounds(picture);
        if (to && to.width > 100 && overlay?.style.display === "block") moveArtwork(from, to, src, picture);
        else if (performance.now() < deadline) requestAnimationFrame(returnArtwork);
      }
      requestAnimationFrame(returnArtwork);
    }
  }

  function syncMiniPlayer() {
    if (!miniWindow?.isConnected || !miniView) return;
    // YouTube Music may reopen its player on track navigation.
    if (nativePlayerExpanded() === true && Date.now() - lastMiniCollapse > 150) {
      lastMiniCollapse = Date.now();
      setNativePlayerExpanded(false);
    }
    const metadata = navigator.mediaSession?.metadata;
    const title = document.querySelector("ytmusic-player-bar .title")?.textContent?.trim();
    miniView.title.textContent = title || metadata?.title || "Now playing";
    miniView.artist.textContent = metadata?.artist || "";
    const image = (loaded && picture?.src) ||
      document.querySelector("ytmusic-player-bar img")?.currentSrc || metadata?.artwork?.at(-1)?.src;
    if (image && miniView.image.src !== image) miniView.image.src = image;
    miniView.play.textContent = currentMedia()?.paused ? "Play" : "Pause";
    const bar = document.querySelector("ytmusic-player-bar")?.getBoundingClientRect();
    const bottom = bar && bar.top > innerHeight * .5 ? innerHeight - bar.top + 12 : 84;
    miniWindow.style.bottom = Math.max(12, bottom) + "px";
  }

  function openMiniPlayer() {
    if (miniWindow?.isConnected) return;
    const from = artBounds(picture);
    const src = picture?.currentSrc || picture?.src;
    const ratio = picture?.naturalWidth / picture?.naturalHeight;
    setNativeMiniLock(false);
    const card = document.createElement("aside");
    card.className = "ja-docked-player";
    card.setAttribute("aria-label", "Miniplayer");
    const image = document.createElement("img");
    image.alt = "Track artwork";
    const info = document.createElement("div");
    info.className = "ja-docked-info";
    const title = document.createElement("strong");
    const artist = document.createElement("small");
    info.append(title, artist);
    const controls = document.createElement("div");
    controls.className = "ja-docked-controls";
    function addButton(label, action) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", action);
      controls.appendChild(button);
      return button;
    }
    addButton("Previous", () => barAction(".previous-button, #previous-button, [aria-label='Previous']"));
    const play = addButton("Pause", () => barAction("#play-pause-button, .play-pause-button"));
    addButton("Next", () => barAction(".next-button, #next-button, [aria-label='Next']"));
    addButton("Expand", () => closeMiniPlayer());
    card.append(image, info, controls);
    document.body.appendChild(card);
    miniWindow = card;
    miniView = { image, title, artist, play };
    rememberMini(true);
    lastMiniCollapse = Date.now();
    setNativePlayerExpanded(false);
    document.documentElement.classList.add("ja-mini-docked");
    closeArtworkMenu();
    updateVideoMask();
    syncMiniPlayer();
    moveArtwork(from, artBounds(image, ratio), src, image);
  }

  function restoreDockedPlayer() {
    if (!settings.active || miniWindow?.isConnected || !document.body) return;
    try { if (sessionStorage.getItem(miniKey) === "1") openMiniPlayer(); } catch (_) {}
  }

  const popupSelector = "ytmusic-menu-popup-renderer";
  const itemSelector = [
    "ytmusic-menu-service-item-renderer", "ytmusic-menu-navigation-item-renderer",
    "ytmusic-toggle-menu-service-item-renderer", "ytmusic-menu-service-item-download-renderer",
    "ytmusic-menu-item-renderer"
  ].join(",");
  const playerMenuItems = [
    ["Add to queue", '<path d="M3 6h12M3 11h12M3 16h7m7-3v7m-3-3h6"/>'],
    ["Download", '<path d="M12 3v12m-5-5 5 5 5-5M4 19h16"/>'],
    ["Save to playlist", '<path d="M3 6h15M3 11h15M3 16h8m6-3v8m-4-4h8"/>'],
    ["Share", '<path d="m14 4 7 7-7 7v-5c-5 0-8 2-11 6 0-8 4-12 11-12z"/>'],
    ["Report", '<path d="M5 21V4c5-4 9 4 15 0v11c-6 4-10-4-15 0"/>']
  ];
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
      return text === label.toLowerCase() || text.startsWith(label.toLowerCase() + " ");
    });
  }

  function downloadAppUrl() {
    try {
      const url = new URL(settings.downloadSite);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch (_) { return ""; }
  }

  function closePlayerMenu() {
    if (!playerMenu && !menuTrigger) return;
    playerMenu?.remove();
    playerMenu = null;
    const popup = nativePopup();
    const dropdown = popup?.closest("tp-yt-iron-dropdown, iron-dropdown");
    if (typeof dropdown?.close === "function") dropdown.close();
    else if (popup && menuTrigger) menuTrigger.click();
    menuTrigger?.setAttribute("aria-expanded", "false");
    menuTrigger = null;
    requestAnimationFrame(() => {
      if (!playerMenu) document.documentElement.classList.remove("ja-proxy-menu");
    });
  }

  function showPlayerMenu(trigger) {
    if (playerMenu) { closePlayerMenu(); return; }
    menuTrigger = trigger;
    document.documentElement.classList.add("ja-proxy-menu");
    trigger.click();
    const menu = document.createElement("div");
    menu.className = "ja-player-menu";
    menu.setAttribute("role", "menu");
    for (const [label, path] of playerMenuItems) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "menuitem");
      button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        path + '</svg><span>' + label + '</span>';
      button.addEventListener("click", () => {
        const app = label === "Download" && settings.externalDownload ? downloadAppUrl() : "";
        if (app) {
          closePlayerMenu();
          if (!musicUrl()) { notify("Music URL unavailable"); return; }
          window.open(app, "_blank", "noopener,noreferrer");
          void copyMusicUrl();
          return;
        }
        const deadline = performance.now() + 700;
        function runAction() {
          if (playerMenu !== menu) return;
          const item = nativeMenuItem(label);
          if (item) {
            item.click();
            closePlayerMenu();
          } else if (performance.now() < deadline) {
            requestAnimationFrame(runAction);
          } else {
            closePlayerMenu();
            notify(label + " is unavailable for this track");
          }
        }
        runAction();
      });
      menu.appendChild(button);
    }
    document.body.appendChild(menu);
    playerMenu = menu;
    const anchor = trigger.getBoundingClientRect(), box = menu.getBoundingClientRect();
    const x = Math.max(8, Math.min(anchor.left, innerWidth - box.width - 8));
    const y = anchor.top >= box.height + 12 ? anchor.top - box.height - 6 :
      Math.min(anchor.bottom + 6, innerHeight - box.height - 8);
    menu.style.left = x + "px";
    menu.style.top = Math.max(8, y) + "px";
    menu.querySelector("button")?.focus();
  }

  document.addEventListener("click", event => {
    if (!settings.active || !event.isTrusted || !(event.target instanceof Element)) return;
    const target = event.target;
    const bar = target.closest("ytmusic-player-bar");
    const menuHost = target.closest("ytmusic-menu-renderer, #menu, [aria-label*='more' i]");
    if (bar && menuHost && bar.contains(menuHost)) {
      const trigger = target.closest("button, tp-yt-paper-icon-button, yt-icon-button, [role='button']") ||
        menuHost.querySelector("button, tp-yt-paper-icon-button, yt-icon-button, [role='button']") || menuHost;
      event.preventDefault();
      event.stopImmediatePropagation();
      showPlayerMenu(trigger);
      return;
    }
    if (playerMenu && !playerMenu.contains(target)) closePlayerMenu();
  }, true);
  document.addEventListener("keydown", event => {
    if (!playerMenu) return;
    if (event.key === "Escape") { closePlayerMenu(); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const buttons = [...playerMenu.querySelectorAll("button")];
      const index = buttons.indexOf(document.activeElement);
      buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length].focus();
      event.preventDefault();
    }
  }, true);
  window.addEventListener("resize", () => { if (playerMenu) closePlayerMenu(); });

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

  function showArtworkMenu(x, y) {
    closeArtworkMenu();
    const menu = document.createElement("div");
    menu.className = "ja-art-menu";
    menu.setAttribute("role", "menu");
    for (const [kind, label] of [["loop", "Loop"], ["shuffle", "Shuffle"], ["mini", "Miniplayer"], ["copy", "Copy music URL"]]) {
      const button = document.createElement("button");
      button.type = "button";
      const toggle = kind === "loop" || kind === "shuffle";
      button.setAttribute("role", toggle ? "menuitemcheckbox" : "menuitem");
      button.innerHTML = menuIcon(kind) + "<span>" + label + "</span><i></i>";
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
        if (kind === "mini") { openMiniPlayer(); return; }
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

  function checkDockedState() {
    if (!settings.active || (!miniWindow && !nativeMiniLocked)) return;
    if (nativePlayerExpanded() === true && Date.now() - lastMiniCollapse > 150) {
      lastMiniCollapse = Date.now();
      setNativePlayerExpanded(false);
    }
  }

  function scheduleDockCheck() {
    clearTimeout(dockCheckTimer);
    dockCheckTimer = setTimeout(checkDockedState, 30);
  }

  function setNativeMiniLock(locked) {
    nativeMiniLocked = locked;
    document.documentElement.classList.toggle("ja-native-mini-locked", locked);
    updateVideoMask();
  }

  // Respect an explicit expand or collapse, including the site's own toggle.
  document.addEventListener("click", event => {
    if (!settings.active || !event.isTrusted || !(event.target instanceof Element)) return;
    const target = event.target;
    if (target.closest("ytmusic-player-bar .toggle-player-page-button, ytmusic-player-bar #toggle-player-page-button, ytmusic-player-bar [aria-label*='player page' i]")) {
      const expanded = nativePlayerExpanded();
      const from = expanded ? artBounds(picture) : null;
      const src = picture?.currentSrc || picture?.src;
      if (miniWindow) closeMiniPlayer(false);
      setNativeMiniLock(expanded === true);
      if (from) requestAnimationFrame(() => {
        const thumb = [...document.querySelectorAll("ytmusic-player-bar img")]
          .find(img => img.naturalWidth >= 32 && img.getBoundingClientRect().width >= 24);
        if (thumb) moveArtwork(from, artBounds(thumb), src, thumb);
      });
      return;
    }
    if ((miniWindow || nativeMiniLocked) && target.closest("ytmusic-player-bar") &&
        !target.closest("button, a, input, [role='button'], tp-yt-paper-icon-button, yt-icon-button, .ja-native-volume, [role='slider']")) {
      if (miniWindow) closeMiniPlayer(false);
      setNativeMiniLock(false);
      setTimeout(() => { if (nativePlayerExpanded() === false) setNativePlayerExpanded(true); }, 0);
      return;
    }
    if (target.closest("a[href*='watch?v='], ytmusic-responsive-list-item-renderer, ytmusic-two-row-item-renderer, ytmusic-play-button-renderer") &&
        nativePlayerExpanded() === false) setNativeMiniLock(true);
  }, true);

  document.addEventListener("yt-navigate-start", () => {
    if (settings.active && nativePlayerExpanded() === false) setNativeMiniLock(true);
    if (miniWindow || nativeMiniLocked) scheduleDockCheck();
  });
  document.addEventListener("yt-navigate-finish", () => {
    if (miniWindow || nativeMiniLocked) {
      scheduleDockCheck();
      setTimeout(checkDockedState, 200);
      setTimeout(checkDockedState, 600);
    }
  });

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
  window.addEventListener("blur", () => { rightHeld = false; closeArtworkMenu(); });
  window.addEventListener("pointermove", event => {
    if (rightHeld && !(event.buttons & 2)) rightHeld = false;
  }, true);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closeArtworkMenu();
    if (artworkMenu && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      const buttons = [...artworkMenu.querySelectorAll("button:not(:disabled)")];
      if (!buttons.length) return;
      const index = buttons.indexOf(document.activeElement);
      buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length].focus();
      event.preventDefault();
    }
  }, true);
  document.addEventListener("contextmenu", event => {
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
    const step = ticks * 5;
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
      setNativeMiniLock(false);
      closeArtworkMenu();
      if (miniWindow) closeMiniPlayer();
    }
    const classes = document.documentElement.classList;
    classes.toggle("ja-active", settings.active);
    classes.toggle("ja-hide-avatars", settings.active && settings.avatars);
    classes.toggle("ja-hide-other", settings.active && settings.otherImages);
    classes.toggle("ja-hide-panel", settings.active && settings.hidePanel);
    enabled = settings.active && (settings.onlyArtwork || settings.blackout);
    updateVideoMask();
    restoreDockedPlayer();
    update();
  }

  function update() {
    checkDockedState();
    ensureVolumeControl();
    restoreDockedPlayer();
    syncMiniPlayer();
    ensurePlayerButton();
    if (settings.active && (miniWindow || nativeMiniLocked)) preferSongPlayback();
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
    settings = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, result.settings?.[key] ?? value]));
    applySettings();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      settings = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, changes.settings.newValue?.[key] ?? value]));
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
  const dockWatched = new WeakSet();
  const dockObserver = new MutationObserver(scheduleDockCheck);
  function watchPlayerBar() {
    for (const el of document.querySelectorAll("ytmusic-app-layout, ytmusic-player-page")) {
      if (!dockWatched.has(el)) {
        dockWatched.add(el);
        dockObserver.observe(el, { attributes: true, attributeFilter: ["player-page-open", "opened", "hidden", "class"] });
      }
    }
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
