const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { execSync, exec } = require('child_process');

function execAsync(cmd, options = {}) {
  return new Promise((resolve, reject) => {
    exec(cmd, { maxBuffer: 50 * 1024 * 1024, ...options }, (err, stdout, stderr) => {
      if (err) { err.stderr = stderr; err.stdout = stdout; reject(err); }
      else resolve(stdout);
    });
  });
}
const https = require('https');
const archiver = require('archiver');

const BIN_DIR = path.join(__dirname, 'bin');
const TEMP_DIR = path.join(__dirname, 'temp');
const FFMPEG_DL_URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';
const YTDLP_DL_URL = process.platform === 'win32'
  ? 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe'
  : 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp';

const FFMPEG_EXE = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const YTDLP_EXE = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const FFMPEG_PATH = path.join(BIN_DIR, FFMPEG_EXE);
const YTDLP_PATH = path.join(BIN_DIR, YTDLP_EXE);

function downloadFile(url, dest) {
  function doGet(u) {
    return new Promise((resolve, reject) => {
      https.get(u, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          resolve(doGet(res.headers.location));
        } else {
          const file = fs.createWriteStream(dest);
          res.pipe(file);
          file.on('finish', () => { file.close(); resolve(); });
          res.on('error', (e) => { file.close(); reject(e); });
          file.on('error', (e) => { file.close(); reject(e); });
        }
      }).on('error', reject);
    });
  }

  return doGet(url);
}

function findFile(dir, name) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { const f = findFile(full, name); if (f) return f; }
    else if (entry.name === name) return full;
  }
  return null;
}

async function ensureTool(name, binPath, downloadUrl, isZip = false, versionFlag = '--version') {
  function check(exe) {
    try {
      execSync(`"${exe}" ${versionFlag}`, { timeout: 30000, stdio: 'pipe' });
      return true;
    } catch { return false; }
  }

  if (fs.existsSync(binPath) && check(binPath)) { console.log(`  ${name}: cached (OK)`); return; }
  if (check(name)) { console.log(`  ${name}: system PATH (OK)`); return; }

  console.log(`  ${name}: downloading...`);
  if (!fs.existsSync(BIN_DIR)) fs.mkdirSync(BIN_DIR, { recursive: true });
  if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true });

  if (isZip) {
    const zipPath = path.join(TEMP_DIR, `${name}.zip`);
    await downloadFile(downloadUrl, zipPath);
    const extractDir = path.join(TEMP_DIR, `${name}-extract`);
    if (fs.existsSync(extractDir)) fs.rmSync(extractDir, { recursive: true });
    fs.mkdirSync(extractDir, { recursive: true });

    if (process.platform === 'win32') {
      execSync(`powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${extractDir}' -Force"`, {
        timeout: 60000, stdio: 'pipe',
      });
    } else {
      execSync(`unzip -o '${zipPath}' -d '${extractDir}'`, { timeout: 60000, stdio: 'pipe' });
    }

    const exeName = process.platform === 'win32' ? `${name}.exe` : name;
    const exe = findFile(extractDir, exeName);
    if (!exe) throw new Error(`Could not find ${name} in archive`);
    fs.copyFileSync(exe, binPath);
    fs.rmSync(extractDir, { recursive: true, force: true });
    fs.rmSync(zipPath, { force: true });
  } else {
    await downloadFile(downloadUrl, binPath);
    if (process.platform !== 'win32') fs.chmodSync(binPath, 0o755);
  }

  if (!check(binPath)) throw new Error(`${name} binary failed verification`);
  console.log(`  ${name}: downloaded & cached (OK)`);
}

const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static('public'));

if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true });

const sanitize = (name) => name.replace(/[<>:"/\\|?*]/g, '_').substring(0, 100) || 'untitled';
const sessions = new Map();

async function getVideoInfo(url) {
  const out = await execAsync(`"${YTDLP_PATH}" --dump-json --no-warnings "${url}"`, {
    timeout: 30000,
  });
  const data = JSON.parse(out.trim().split('\n')[0]);
  return {
    title: data.title || 'Unknown',
    thumbnail: data.thumbnail || '',
    duration: parseInt(data.duration) || 0,
    author: data.uploader || data.channel || '',
  };
}

async function processUrls(sessionId, urls) {
  const sessionDir = path.join(TEMP_DIR, sessionId);
  fs.mkdirSync(sessionDir, { recursive: true });

  const results = [];
  const session = sessions.get(sessionId);
  const emitter = session?.emitter;
  if (!emitter) return;

  function emit(event, data) {
    session.buffer.push({ event, data });
    emitter.emit(event, data);
  }

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i].trim();
    if (!url) continue;
    let title = '';

    try {
      emit('progress', { current: i + 1, total: urls.length, url, status: 'fetching' });

      const info = await getVideoInfo(url);
      title = sanitize(info.title);
      const outputTemplate = path.join(sessionDir, '%(title)s.%(ext)s');

      emit('progress', { current: i + 1, total: urls.length, video: title, status: 'converting' });

      await execAsync(
        `"${YTDLP_PATH}" -x --audio-format mp3 --audio-quality 128k ` +
        `--ffmpeg-location "${FFMPEG_PATH}" ` +
        `-o "${outputTemplate}" ` +
        `--no-warnings --no-playlist ` +
        `"${url}"`,
        { timeout: 600000 }
      );

      results.push({ url, title, status: 'success' });
      emit('progress', { current: i + 1, total: urls.length, video: title, status: 'done' });
    } catch (err) {
      const msg = err.message?.substring(0, 120) || 'Unknown error';
      results.push({ url, title: title || url, status: 'error', error: msg });
      emit('progress', { current: i + 1, total: urls.length, video: title || url, status: 'error', error: msg });
    }
  }

  try {
    const zipPath = path.join(TEMP_DIR, `${sessionId}.zip`);
    const output = fs.createWriteStream(zipPath);
    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.pipe(output);
    archive.directory(sessionDir, false);
    await archive.finalize();
    await new Promise((resolve) => output.on('close', resolve));

    emit('complete', { downloadUrl: `/api/download/${sessionId}`, results });
    session.status = 'complete';
    session.downloadUrl = `/api/download/${sessionId}`;
  } catch (err) {
    emit('error', { message: err.message });
  }

  fs.rmSync(sessionDir, { recursive: true, force: true });
}

app.post('/api/start', (req, res) => {
  const { urls } = req.body;
  if (!urls || !Array.isArray(urls) || urls.length === 0) {
    return res.status(400).json({ error: 'No URLs provided' });
  }

  const sessionId = crypto.randomUUID();
  const emitter = new EventEmitter();
  sessions.set(sessionId, { emitter, buffer: [], status: 'processing', downloadUrl: null });

  processUrls(sessionId, urls);

  res.json({ sessionId });
});

app.get('/api/status/:sessionId', (req, res) => {
  const session = sessions.get(req.params.sessionId);
  if (!session) {
    return res.status(404).json({ error: 'Session not found' });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  // Replay buffered events so late-connecting clients don't miss them
  for (const { event, data } of session.buffer) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  // If already complete, the complete event is already in the buffer
  if (session.status === 'complete') return res.end();

  const onProgress = (data) => res.write(`event: progress\ndata: ${JSON.stringify(data)}\n\n`);
  const onComplete = (data) => {
    res.write(`event: complete\ndata: ${JSON.stringify(data)}\n\n`);
    res.end();
  };
  const onError = (data) => {
    res.write(`event: error\ndata: ${JSON.stringify(data)}\n\n`);
    res.end();
  };

  session.emitter.on('progress', onProgress);
  session.emitter.on('complete', onComplete);
  session.emitter.on('error', onError);

  req.on('close', () => {
    session.emitter.off('progress', onProgress);
    session.emitter.off('complete', onComplete);
    session.emitter.off('error', onError);
  });
});

app.get('/api/download/:sessionId', (req, res) => {
  const zipPath = path.join(TEMP_DIR, `${req.params.sessionId}.zip`);
  if (!fs.existsSync(zipPath)) {
    return res.status(404).json({ error: 'File expired or not found' });
  }
  res.download(zipPath, 'youtube-mp3s.zip', () => {
    fs.rmSync(zipPath, { force: true });
    sessions.delete(req.params.sessionId);
  });
});

app.get('/api/info', async (req, res) => {
  const { url } = req.query;
  if (!url) return res.status(400).json({ error: 'No URL provided' });
  try {
    const data = await getVideoInfo(url);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message?.substring(0, 200) || 'Invalid YouTube URL' });
  }
});

async function main() {
  console.log('\n  \x1b[35mYouTube to MP3 Converter\x1b[0m');
  console.log('  \x1b[90m---\x1b[0m');

  try {
    await ensureTool('ffmpeg', FFMPEG_PATH, FFMPEG_DL_URL, true, '-version');
  } catch (err) {
    console.error('  \x1b[31mffmpeg setup failed:\x1b[0m', err.message);
    process.exit(1);
  }

  try {
    await ensureTool('yt-dlp', YTDLP_PATH, YTDLP_DL_URL, false, '--version');
  } catch (err) {
    console.error('  \x1b[31myt-dlp setup failed:\x1b[0m', err.message);
    process.exit(1);
  }

  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`  \x1b[32mServer running at http://localhost:${PORT}\x1b[0m\n`);
  });
}

main();
