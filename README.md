# Enhancer for YT Music

A Chromium extension for music.youtube.com with a dark, full-page settings interface.

- **Only thumbnail** covers the player with the current track's artwork and requests Song mode when available.
- **Avatars** hides user and channel profile images, including comment avatars.
- **Other images** hides music thumbnails, player-bar artwork, page banners and header artwork. The separate Only thumbnail overlay remains available.
- **Blackout** covers artwork and video with the Enhancer logo and name on black. It takes priority over Only thumbnail.
- **Cinema mode** hides Up Next, Lyrics, Comments and Related while keeping the player and bottom controls.

The music-note button in the YouTube Music player bar turns Enhancer on or off. Click the extension toolbar icon to open Settings. The animated ON/OFF switch controls the same setting.

Right-click the playing artwork for Loop (Off or Repeat one), Shuffle, Miniplayer and Copy music URL. Enabled playback toggles show a checkmark. Miniplayer uses Document Picture-in-Picture when available and otherwise collapses the site player. To adjust volume, hold the right mouse button over the artwork and scroll up or down. A compact percentage indicator appears near the top. Configure the wheel step and optional default volume in Settings. Normal scrolling remains unchanged when the right button is released.

The artwork layer follows the player’s bounds on each animation frame during minimize and maximize. Artwork swaps as soon as an image is ready. The previous cover stays visible while the next loads. Network speed and available artwork determine the initial load time. YouTube Music controls its media streams, so video may still download when Song mode is unavailable.

## Install

Open chrome://extensions, brave://extensions or edge://extensions, enable Developer mode and choose Load unpacked. Select this folder. After updating, reload the extension and refresh YouTube Music.
Author: Oscar. [GitHub](https://github.com/oscarrego/Enhancer-YTM).

The logo is in logo.svg. To regenerate the Chromium PNG icons on Windows, run tools/generate-icons.ps1.

Settings can be exported and imported as a local JSON backup. Only the center settings pane scrolls.
