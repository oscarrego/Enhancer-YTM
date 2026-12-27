(() => {
  "use strict";
  const defaults = { active: true, onlyArtwork: true, avatars: false, otherImages: false, blackout: false, hidePanel: true, artworkVolume: true, hideLikes: true, hidePlaylist: false, miniSize: 400, miniPosition: "bottom-right", miniAuto: false, externalDownload: false, downloadTarget: "website", downloadSite: "", downloadAppTemplate: "", menuStartMix: false, menuPlayNext: false, menuAddQueue: true, menuLike: false, menuDownload: true, menuPlaylist: true, menuRemoveQueue: false, menuArtist: false, menuShare: true, menuReport: true, menuPin: false, menuDismiss: false, menuStats: false };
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
  let siteVolume = null;
  let volumeControl = null;
  let wheelRemainder = 0;
  let lastWheelTime = 0;
  let volumeNotice = null;
  let noticeTimer = 0;
  let cachedArtwork = null;
  let cachedTrack = "";
  let miniCard = null;
  let miniAutomatic = false;
  let trackInfo = null;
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
    snapTimer = setTimeout(() => document.documentElement.classList.remove("ja-player-snap"), 300);
  }
  function collapseNativePage() {
    const toggle = playerPageToggle();
    const label = [toggle?.getAttribute("aria-label"), toggle?.title].join(" ").toLowerCase();
    if (!toggle || !(/close player page|collapse|minimize|minimise/.test(label) ||
        document.querySelector("ytmusic-app-layout")?.hasAttribute("player-page-open"))) return;
    if (Date.now() - lastMiniCollapse < 80) return;
    lastMiniCollapse = Date.now();
    snapPlayerLayout();
    const button = toggle.matches("button, [role='button']") ? toggle :
      toggle.querySelector("button, [role='button']") || toggle;
    button.click();
  }

  function closeMiniPlayer(stop = false, expand = false) {
    snapPlayerLayout();
    if (stop && !miniAutomatic) collapseNativePage();
    miniAutomatic = false;
    miniCard?.remove();
    miniCard = null;
    document.documentElement.classList.remove("ja-mini-open");
    if (stop) currentMedia()?.pause();
    if (expand) {
      const toggle = playerPageToggle();
      const label = [toggle?.getAttribute("aria-label"), toggle?.title].join(" ").toLowerCase();
      if (/open player page|expand|maximize|maximise/.test(label)) {
        const button = toggle.matches("button, [role='button']") ? toggle :
          toggle.querySelector("button, [role='button']") || toggle;
        button.click();
      }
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
    miniCard.classList.toggle("ja-mini-blackout", settings.blackout);
    const center = miniCard.querySelector(".ja-mini-play");
    center.setAttribute("aria-label", currentMedia()?.paused ? "Play music" : "Pause music");
    center.dataset.paused = String(!!currentMedia()?.paused);
    const bar = document.querySelector("ytmusic-player-bar")?.getBoundingClientRect();
    miniCard.style.setProperty("--ja-mini-width", settings.miniSize + "px");
    miniCard.dataset.position = settings.miniPosition;
    const bottom = Math.max(8, bar && bar.top > innerHeight * .5 ? innerHeight - bar.top + 8 : 84);
    miniCard.style.setProperty("--ja-mini-bottom", bottom + "px");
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
    const brand = document.createElement("span");
    brand.className = "ja-mini-brand";
    brand.innerHTML = noteIcon + '<span>Enhancer<small>for YouTube Music</small></span>';
    const play = document.createElement("button");
    play.type = "button";
    play.className = "ja-mini-play";
    play.title = "Play or pause";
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
    corner("Expand player", '<svg viewBox="0 0 24 24"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/></svg>', () => closeMiniPlayer(false, true), "left");
    corner("Close and stop playback", '<svg viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></svg>', () => closeMiniPlayer(true), "right");
    document.body.appendChild(card);
    miniCard = card;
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

  function clearTrackInfo() {
    trackInfo?.remove();
    trackInfo = null;
    for (const el of document.querySelectorAll(".ja-track-source")) el.classList.remove("ja-track-source");
  }

  function ensureTrackInfo() {
    const bar = document.querySelector("ytmusic-player-bar");
    if (!settings.active || !bar) { clearTrackInfo(); return; }
    const area = bar.querySelector(".content-info-wrapper") || bar.querySelector(".middle-controls");
    const title = area?.querySelector(".title");
    const subtitle = area?.querySelector(".subtitle, .byline");
    if (!title || !subtitle) { clearTrackInfo(); return; }
    if (!trackInfo?.isConnected || !area.contains(trackInfo)) {
      clearTrackInfo();
      trackInfo = document.createElement("div");
      trackInfo.className = "ja-track-info";
      for (const name of ["title", "artist", "stats"]) {
        const line = document.createElement("span");
        line.className = "ja-track-" + name;
        trackInfo.appendChild(line);
      }
      title.before(trackInfo);
    }
    const detail = subtitle.textContent.trim();
    const artist = detail.split(/\s*[•·|]\s*/)[0];
    const counts = detail.match(/[\d.,]+\s*[KMB]?\s*(?:views|likes)\b/gi) || [];
    if (!counts.some(value => /likes/i.test(value))) {
      const like = document.querySelector("ytmusic-player-page ytmusic-like-button-renderer [aria-label*='likes' i], ytmusic-player-page ytmusic-like-button-renderer[aria-label*='likes' i]");
      const match = like?.getAttribute("aria-label")?.match(/[\d.,]+\s*[KMB]?\s*likes\b/i);
      if (match) counts.push(match[0]);
    }
    const values = [title.textContent.trim(), artist, counts.join(" · ")];
    ["title", "artist", "stats"].forEach((name, index) => {
      const line = trackInfo.querySelector(".ja-track-" + name);
      if (line.textContent !== values[index]) line.textContent = values[index];
      line.hidden = !values[index];
    });
    title.classList.add("ja-track-source");
    subtitle.classList.add("ja-track-source");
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

  function handoffDownload() {
    const url = musicUrl();
    if (!url) { notify("Music URL unavailable"); return; }
    if (settings.downloadTarget === "website") {
      const app = downloadAppUrl();
      if (!app) { notify("Set a website URL in Enhancer settings"); return; }
      window.open(app, "_blank", "noopener,noreferrer");
      void copyMusicUrl();
      return;
    }
    const template = settings.downloadAppTemplate.trim();
    if (!validAppTemplate(template)) { notify("Set an app link in Enhancer settings"); return; }
    const id = new URL(url).searchParams.get("v");
    const shareUrl = "https://youtu.be/" + id;
    const link = document.createElement("a");
    link.href = template.replace("{url}", shareUrl);
    link.hidden = true;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function validAppTemplate(value) {
    const match = /^([a-z][a-z0-9+.-]*):\/\//i.exec(value);
    return !!match && !["http", "https", "file", "javascript", "data", "about", "chrome", "blob"].includes(match[1].toLowerCase()) &&
      value.includes("{url}") && !/[\s\x00-\x1f]/.test(value);
  }

  function downloadAppUrl() {
    try {
      const url = new URL(settings.downloadSite);
      return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch (_) { return ""; }
  }

  function normalizeSettings(raw) {
    const result = Object.fromEntries(Object.entries(defaults).map(([key, value]) => [key, raw?.[key] ?? value]));
    if (![320, 400, 480, 560, 640].includes(result.miniSize)) result.miniSize = result.miniSize > 640 ? 640 : 400;
    if (!["top-left", "top-center", "top-right", "bottom-left", "bottom-center", "bottom-right"].includes(result.miniPosition)) result.miniPosition = "bottom-right";
    if (!["website", "app"].includes(result.downloadTarget)) result.downloadTarget = "app";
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
      document.documentElement.classList.remove("ja-proxy-menu");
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
      button.addEventListener("click", () => {
        const source = menuTrigger;
        closePlayerMenu();
        if (label === "Download" && settings.externalDownload) handoffDownload();
        else invokeNativeAction(label, source);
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
      closeArtworkMenu();
      if (miniCard) closeMiniPlayer();
      clearTrackInfo();
    }
    const classes = document.documentElement.classList;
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
    ensureVolumeControl();
    ensurePlayerButton();
    ensurePlaylistShortcut();
    ensureTrackInfo();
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
    settings = normalizeSettings(result.settings);
    applySettings();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      settings = normalizeSettings(changes.settings.newValue);
      applySettings();
    }
  });
  document.addEventListener("yt-navigate-finish", () => {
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
    const bar = document.querySelector("ytmusic-player-bar");
    if (bar && !watchedBars.has(bar)) {
      watchedBars.add(bar);
      observer.observe(bar, { subtree: true, childList: true, attributes: true,
        attributeFilter: ["src", "srcset"] });
    }
  }
  watchPlayerBar();
  setInterval(watchPlayerBar, 1000);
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
  setInterval(update, 1000);
})();
