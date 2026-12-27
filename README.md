# Enhancer for YT Music

[![YouTube Music](https://img.shields.io/badge/YouTube%20Music-FF0033?logo=youtubemusic&logoColor=white)](https://music.youtube.com/)
[![Chromium](https://img.shields.io/badge/Chromium-4285F4?logo=googlechrome&logoColor=white)](https://www.chromium.org/)
![2026](https://img.shields.io/badge/2026-333333)

A Chromium extension for customizing the YouTube Music player.

## Preview

| Enhancer off | Enhancer on |
| --- | --- |
| ![YouTube Music with Enhancer off](assets/enhancer_off.png) | ![YouTube Music with Enhancer on](assets/enhancer_on.png) |

## Features

- **Only thumbnail** - display track artwork over the video and request Song mode when available.
- **Blackout** - replace the player artwork with the Enhancer logo on black.
- **Avatars** - hide user and channel profile pictures.
- **Other images** - hide music thumbnails, banners and header artwork.
- **Cinema mode** - hide the right-hand panel while keeping navigation and player controls visible.
- **Miniplayer** - choose one of five sizes and six screen positions, with optional launch when the expanded artwork scrolls out of view. Click the center to play or pause, and right-click for Loop, Shuffle, Fullscreen and Copy music URL.
- **Quick Actions** - right-click the playing artwork for repeat, shuffle, miniplayer and Copy music URL.
- **Volume** - adjust the graduated player meter by clicking or scrolling. Optionally hold right-click over the artwork and scroll to adjust volume.
- **Player controls** - optionally hide like/dislike and the playlist shortcut. The player retains YouTube Music’s native artwork and metadata typography.
- **Quick toggle** - switch Enhancer on or off from its music-note button in the player.
- **Player menu** - choose which actions appear in the three-dot menu. Download uses YouTube Music unless you enable the external handoff.
- **Override Download** - open a configured website and copy the YouTube share link for pasting.
- **Settings backup** - export and import settings as JSON.

## Override Download setup

In settings, check **Override YouTube Music Download** and enter the destination website URL. Choosing **Download** in the player menu opens the website in a new tab and copies the current track's YouTube share link to the clipboard. Paste it into the website's input. Automatic entry into another website's form is not supported.

Turn off the override to use YouTube Music's normal Download action.

## Installation

1. Download the extension ZIP from the [latest release](https://github.com/oscarrego/Enhancer-YTM/releases/latest).
2. Extract the ZIP to a permanent folder.
3. Open `chrome://extensions`, `brave://extensions` or `edge://extensions`.
4. Turn on **Developer mode**, then select **Load unpacked**.
5. Choose the extracted folder containing `manifest.json`.
6. Open or refresh [YouTube Music](https://music.youtube.com/). Click the extension toolbar icon to open Settings.

To update, replace the extracted files with the new release, then reload the extension and refresh YouTube Music.
