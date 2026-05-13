<div align="center">
  <img src="public/logo.svg" alt="DownloadApp Logo" width="100">
  <h1>YouTube to MP3 Converter</h1>
  <p><strong>Batch convert YouTube videos to high-quality MP3 audio files — right from your browser.</strong></p>
</div>

---

## Features

- **Batch processing** — add as many YouTube links as you want, convert all at once
- **Real-time progress** — live progress bar with per-video status updates
- **High quality** — 128kbps MP3 via libmp3lame
- **Zero-config setup** — auto-downloads ffmpeg and yt-dlp on first run
- **Clean UI** — dark theme, responsive, works on desktop and mobile
- **Self-hosted** — runs entirely on your machine, no third-party services

## How It Works

```
Paste URLs  →  Preview videos  →  Click Convert  →  Download ZIP
```

1. Paste YouTube video links (one per line)
2. Titles and thumbnails are fetched automatically for preview
3. Click **Convert All** — each video is downloaded and converted to MP3
4. All successful conversions are bundled into a single ZIP file

## Quick Start

### Prerequisites

- [Node.js](https://nodejs.org/) v18 or higher
- npm (comes with Node.js)

### Run

```bash
cd yt-to-mp3
npm start
```

Open **http://localhost:3000** in your browser.

On the first startup, the app automatically downloads:
- **ffmpeg** (~75 MB) — audio conversion engine
- **yt-dlp** (~18 MB) — YouTube downloader

These are cached locally — subsequent starts are instant.

## Usage

1. **Add URLs** — paste YouTube links into the textarea and click "Add URLs"
2. **Review** — each video's title and thumbnail appear in the queue
3. **Convert** — click "Convert All" to start batch processing
4. **Download** — once complete, click "Download All MP3s (ZIP)"

### Supported URL formats

```
https://www.youtube.com/watch?v=dQw4w9WgXcQ
https://youtu.be/dQw4w9WgXcQ
https://www.youtube.com/shorts/dQw4w9WgXcQ
https://www.youtube.com/embed/dQw4w9WgXcQ
```

## API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/` | Serves the web UI |
| `GET` | `/api/info?url=<youtube-url>` | Returns video metadata (title, thumbnail, duration) |
| `POST` | `/api/start` | Starts batch conversion, returns a session ID |
| `GET` | `/api/status/:sessionId` | SSE stream with real-time progress events |
| `GET` | `/api/download/:sessionId` | Downloads the ZIP of all converted MP3s |

## Project Structure

```
yt-to-mp3/
├── server.js              # Express server + auto-setup
├── package.json
├── public/
│   ├── index.html          # Web UI
│   ├── style.css           # Dark theme styles
│   ├── script.js           # Frontend logic
│   └── logo.svg            # App logo
├── bin/                    # Auto-downloaded tools (gitignored)
│   ├── ffmpeg.exe
│   └── yt-dlp.exe
├── temp/                   # Temporary files (gitignored)
└── .gitignore
```

## Tech Stack

- **Backend**: Node.js, Express
- **Frontend**: Vanilla HTML/CSS/JS, Server-Sent Events
- **Downloader**: yt-dlp
- **Audio**: FFmpeg (libmp3lame, 128kbps)
- **Packaging**: archiver (ZIP)

## License

MIT
