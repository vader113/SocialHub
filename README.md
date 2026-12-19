# SocialHub

A Windows desktop app that schedules short vertical videos (Reels and Shorts) and publishes them to your own social accounts. It runs in the system tray, starts with Windows, and posts due content automatically. If your PC was off at the scheduled time, the post goes out as soon as the app starts.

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
- Tray icon, Windows notifications, and optional start on sign-in
- Dry-run mode for testing the schedule without contacting any platform
- Tokens and app secrets encrypted with Windows secure storage (Electron `safeStorage`)

## Requirements

- Windows 10 or 11
- Node.js 22 or newer
- [ffmpeg](https://ffmpeg.org/) with `ffprobe` on your PATH (video validation)
- [cloudflared](https://github.com/cloudflare/cloudflared) on your PATH (Instagram media hosting, when that platform is enabled)

## Setup

```powershell
npm.cmd install
npm.cmd run rebuild
npm.cmd run dev
```

On Windows PowerShell, use `npm.cmd` because the default `npm.ps1` script may be blocked by the execution policy.

To build an installer:

```powershell
npm.cmd run dist
```

## Connecting platforms

Each platform's **Accounts** section lists the steps. In short:

- **Facebook:** create a Meta app (Business type), add Facebook Login, add `http://localhost:53682/callback` as a redirect URI, then enter the App ID and secret in the app.
- **YouTube:** create a Google Cloud project, enable the YouTube Data API v3, configure the OAuth consent screen, and create a Desktop app OAuth client. Enter the client ID and secret in the app.

Credentials are entered in the app and stored encrypted on your machine. They are never written to the repository.

## Project layout

```
src/
  main/        Electron main process: scheduler, database, publishers, platform adapters
  preload/     Secure bridge between the UI and the main process
  renderer/    React UI (Compose, Queue, Media, Accounts, Settings)
  shared/      Types shared by main and renderer
docs/          Static pages for the app's public home page and privacy policy
```

## Data

The database lives in the Electron user data folder (`%APPDATA%\SocialHub\data\socialhub.db`). It is not part of the repository.

## Privacy

See [docs/privacy.html](docs/privacy.html). SocialHub has no server. All data stays on your computer.

## License

Not yet chosen.
