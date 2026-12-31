# Enhancer for YouTube Music

[![YouTube Music](https://img.shields.io/badge/YouTube%20Music-FF0033?logo=youtubemusic&logoColor=white)](https://music.youtube.com/)
[![Chromium](https://img.shields.io/badge/Chromium-4285F4?logo=googlechrome&logoColor=white)](https://www.chromium.org/)
![2026](https://img.shields.io/badge/2026-333333)

A Chromium extension for customizing the YouTube Music player.

## Preview

| Enhancer off | Enhancer on |
| --- | --- |
| ![Enhancer off, video still plays in the background](assets/enhancer_off.png) | ![Enhancer on, music artwork](assets/enhancer_on.png) |
| \*Video still plays in the background | \*Just music |

## Features

- **Only thumbnail** displays track artwork and prefers Song mode when available.
- **Blackout** replaces artwork with the Enhancer logo on black.
- **Cinema mode** hides Up Next, Lyrics, Comments and Related in the expanded player.
- **Miniplayer** follows artwork proportions, supports four corner positions and can launch when the artwork scrolls out of view. Click its center to play or pause and its close button to stop playback.
- **Up next** shows the next queued song and its artwork during the final 15 seconds. Click the card to skip to it.
- **Illustration visibility** hides profile pictures, thumbnails and banners.
- **Quick Actions** opens repeat, shuffle, miniplayer or fullscreen and copy-URL actions from the artwork context menu.
- **Volume** offers classic, bar and dial styles. Hold right-click and scroll over artwork to change volume, with configurable steps of 1%, 3%, 5%, 10% or 20%.
- **Playback preferences** remember repeat, shuffle and volume between visits.
- **Audio Visualizer** displays audio-reactive bars beside the playback time in a red-to-pink gradient.
- **Player controls** can hide like/dislike and the playlist shortcut. The playlist shortcut opens the save-to-playlist picker.
- **Player menu** lets you choose which actions appear in the three-dot menu.
- **Override Download** copies the music link and opens your chosen website.
- **Compact metadata** shortens long song titles and subtitles to 40 characters.
- **Backup** exports and imports settings as JSON.

## Installation

1. Download and extract the ZIP from the [latest release](https://github.com/oscarrego/Enhancer-Youtube-Music/releases/latest).
2. Open `chrome://extensions`, `brave://extensions` or `edge://extensions`.
3. Enable **Developer mode** and select **Load unpacked**.
4. Select the folder containing `manifest.json`.
5. Refresh [YouTube Music](https://music.youtube.com/).
