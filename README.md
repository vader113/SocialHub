# SocialHub

A desktop app that schedules short vertical videos (Reels and Shorts) and publishes them to your own social accounts. It runs in the system tray, can start when you sign in, and posts due content automatically. If your PC was off at the scheduled time, the post goes out as soon as the app starts.

Runs on **Windows 10/11** and **Linux** (tested target: Ubuntu/Debian-based distributions with GNOME; other desktops should work).

## Status

| Platform | Status |
|---|---|
| Facebook Reels | Working. Publishes to a Facebook Page through the Graph API. |
| Instagram Reels | Blocked. Meta's Instagram login setup for this app is not yet available. |
| YouTube Shorts | Code complete. Needs a Google OAuth client and a published consent screen. |
| TikTok | Not started. Public posting requires a TikTok Content Posting audit. |

## Features

- Compose posts with a caption and a vertical video (MP4 or MOV)
- Schedule posts up to 30 days ahead, per platform
- Post queue with status, retries, late-post flags, and "publish now"
- Startup catch-up for posts that came due while the PC was off
- Media library with ffprobe validation (orientation and duration per platform)
- Tray icon, desktop notifications, and optional start on sign-in
- Dry-run mode for testing the schedule without contacting any platform
- Tokens and app secrets encrypted with the operating system's secure storage

## Requirements

| | Windows | Linux |
|---|---|---|
| Node.js | 22 or newer | 22 or newer |
| ffmpeg (provides `ffprobe`) | [ffmpeg.org](https://ffmpeg.org/download.html), added to PATH | `sudo apt install ffmpeg` |
| Secure storage | Built in (Windows Credential Manager) | A running keyring: GNOME Keyring or KWallet |
| Build tools (for `better-sqlite3`) | Visual Studio Build Tools (C++), or none if the prebuilt binary matches | `sudo apt install build-essential python3` |
| Tray icon | Built in | GNOME needs the *AppIndicator* extension (`sudo apt install gnome-shell-extension-appindicator`) |
| cloudflared (Instagram, later) | [Installed with winget](https://github.com/cloudflare/cloudflared) | Download from GitHub releases and put on PATH |

## Setup

**Windows (PowerShell):** use `npm.cmd` because the default `npm.ps1` script may be blocked.

```powershell
npm.cmd install
npm.cmd run rebuild
npm.cmd run dev
```

**Linux:**

```bash
npm install
npm run rebuild
npm run dev
```

### Running on a VPS or remote desktop (Linux)

SocialHub adjusts itself on Linux for limited sessions: it disables GPU acceleration, uses X11, and turns off shared-memory use. Run it from a terminal **inside the remote desktop session**, not an SSH shell, because the window needs the session's display (`echo $DISPLAY` should print a value).

If Electron still fails with a `setuid_sandbox` or `chrome-sandbox` error, either fix the sandbox permissions:

```bash
sudo chown root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

or, on a VPS you control, build and start with the sandbox disabled (this runs the built app, so rerun `npm run dev:vps` after code changes):

```bash
npm run dev:vps
```

Turning the sandbox off reduces protection against malicious content, so use it only on a machine you trust.

## Building an installer

| Command | Output |
|---|---|
| `npm run dist:win` | Windows NSIS installer in `release/` |
| `npm run dist:linux` | Linux AppImage and `.deb` in `release/` |

Build each installer on its own operating system.

## Autostart

- **Windows and macOS:** uses the system login item.
- **Linux:** writes `~/.config/autostart/socialhub.desktop`. Turning the Settings option off removes that file.

Autostart launches SocialHub hidden in the tray with the `--hidden` flag.

## Connecting platforms

Each platform's **Accounts** section lists the steps. In short:

- **Facebook:** create a Meta app (Business type), add Facebook Login, add `http://localhost:53682/callback` as a redirect URI, then enter the App ID and secret in the app.
- **YouTube:** create a Google Cloud project, enable the YouTube Data API v3, configure the OAuth consent screen, and create a Desktop app OAuth client. Enter the client ID and secret in the app.

Credentials are entered in the app and stored encrypted on your machine. They are never written to the repository.

If saving a secret fails with "Secure storage is not available" on Linux, start your keyring (GNOME Keyring or KWallet) and restart SocialHub.

## Project layout

```
src/
  main/        Electron main process: scheduler, database, publishers, platform adapters, autostart
  preload/     Secure bridge between the UI and the main process
  renderer/    React UI (Compose, Queue, Media, Accounts, Settings)
  shared/      Types shared by main and renderer
docs/          Static pages for the app's public home page and privacy policy
```

## Data locations

| | Database |
|---|---|
| Windows | `%APPDATA%\SocialHub\data\socialhub.db` |
| Linux | `~/.config/SocialHub/data/socialhub.db` |

The database is not part of the repository.

## Privacy

See [docs/privacy.html](docs/privacy.html). SocialHub has no server. All data stays on your computer.

## License

Not yet chosen.
