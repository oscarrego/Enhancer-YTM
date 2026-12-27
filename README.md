# Enhancer for YT Music

[![YouTube Music](https://img.shields.io/badge/YouTube%20Music-FF0033?logo=youtubemusic&logoColor=white)](https://music.youtube.com/)
[![Chromium](https://img.shields.io/badge/Chromium-4285F4?logo=googlechrome&logoColor=white)](https://www.chromium.org/)
![2026](https://img.shields.io/badge/2026-333333)

A Chromium extension for customizing the YouTube Music player.

## Features

- **Only thumbnail** - display track artwork over the video and request Song mode when available.
- **Blackout** - replace the player artwork with the Enhancer logo on black.
- **Avatars** - hide user and channel profile pictures.
- **Other images** - hide music thumbnails, banners and header artwork.
- **Cinema mode** - hide the right-hand panel while keeping navigation and player controls visible.
- **Miniplayer** - choose one of five sizes and six screen positions, with optional launch when the expanded artwork scrolls out of view. Right-click the card for playback actions.
- **Quick Actions** - right-click the playing artwork for repeat, shuffle, miniplayer and Copy music URL.
- **Volume** - optionally hold the right mouse button over the artwork and scroll to adjust the same volume used by the player.
- **Quick toggle** - switch Enhancer on or off from its music-note button in the player.
- **Player menu** - choose which actions appear in the three-dot menu. Download uses YouTube Music unless you enable the external handoff.
- **Override Download** - open a configured website and copy the share link, or send it to an installed app using its registered URL protocol.
- **Settings backup** - export and import settings as JSON.

## Override Download setup

Open **Override Download** in settings and check **Override YouTube Music Download**.

- **Website URL**: enter the website address. Clicking Download opens it and copies the music URL for pasting.
- **Installed app link**: enter the app's registered URL format, with `{url}` where the YouTube share link belongs. For example, Parabolic supports `parabolic://{url}` on systems where its protocol is registered. Install the app first and allow the browser's launch prompt.

Chromium extensions cannot launch an arbitrary executable selected in a file picker. App links require an installed application with a registered protocol. Turn off the override to use YouTube Music's normal Download action.

The **Launch while scrolling** checkbox automatically shows the miniplayer when expanded artwork scrolls out of view. Uncheck it to open the miniplayer only manually.

## Installation

1. Download the extension ZIP from the [latest release](https://github.com/oscarrego/Enhancer-YTM/releases/latest).
2. Extract the ZIP to a permanent folder.
3. Open `chrome://extensions`, `brave://extensions` or `edge://extensions`.
4. Turn on **Developer mode**, then select **Load unpacked**.
5. Choose the extracted folder containing `manifest.json`.
6. Open or refresh [YouTube Music](https://music.youtube.com/). Click the extension toolbar icon to open Settings.

To update, replace the extracted files with the new release, then reload the extension and refresh YouTube Music.


Release coming soon!!!