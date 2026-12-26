# Enhancer for YT Music

A Chromium extension for music.youtube.com with a dark settings popup.

- **Only thumbnail** covers the player with the current track's artwork and requests Song mode when available.
- **Avatars** hides user and channel profile images, including comment avatars.
- **Other images** hides music thumbnails, player-bar artwork, page banners and header artwork. The separate Only thumbnail overlay remains available.
- **Blackout** covers artwork and video with the Enhancer logo and name on black. It takes priority over Only thumbnail.
- **Hide right panel** hides Up Next, Lyrics, Comments and Related while keeping the player and bottom controls.

The music-note button in the YouTube Music player bar turns Enhancer on or off. The popup power button controls the same setting.

To adjust volume over the artwork, hold the right mouse button and scroll up or down. A volume indicator appears while adjusting. Normal scrolling remains unchanged when the right button is released.

The artwork layer follows the player’s bounds on each animation frame during minimize and maximize. Artwork swaps as soon as an image is ready. The previous cover stays visible while the next loads. Network speed and available artwork determine the initial load time. YouTube Music controls its media streams, so video may still download when Song mode is unavailable.

## Install

Open chrome://extensions, brave://extensions or edge://extensions, enable Developer mode and choose Load unpacked. Select this folder. After updating, reload the extension and refresh YouTube Music.
The original logo is in logo.svg. To regenerate the Chromium PNG icons on Windows, run tools/generate-icons.ps1.
