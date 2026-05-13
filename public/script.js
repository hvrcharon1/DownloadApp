const YT_RE = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/;

const urlInput = document.getElementById('urlInput');
const addBtn = document.getElementById('addBtn');
const inputError = document.getElementById('inputError');
const queueSection = document.getElementById('queueSection');
const queueList = document.getElementById('queueList');
const queueCount = document.getElementById('queueCount');
const convertBtn = document.getElementById('convertBtn');
const progressSection = document.getElementById('progressSection');
const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const progressCount = document.getElementById('progressCount');
const progressList = document.getElementById('progressList');
const resultsSection = document.getElementById('resultsSection');
const resultsSummary = document.getElementById('resultsSummary');
const resultsDetail = document.getElementById('resultsDetail');
const downloadBtn = document.getElementById('downloadBtn');
const clearBtn = document.getElementById('clearBtn');

let queue = [];

addBtn.addEventListener('click', addUrls);
urlInput.addEventListener('paste', () => setTimeout(addUrls, 50));
urlInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) addUrls(); });

function addUrls() {
  const text = urlInput.value.trim();
  if (!text) return;

  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
  const newUrls = [];
  const errors = [];

  for (const line of lines) {
    const match = line.match(YT_RE);
    if (match && match[0]) {
      const url = match[0];
      if (!queue.find(q => q.url === url)) {
        newUrls.push(url);
        queue.push({ url, title: 'Fetching info...', fetching: true });
      }
    } else {
      errors.push(line.substring(0, 50));
    }
  }

  if (errors.length > 0) {
    inputError.textContent = `Invalid URLs skipped: ${errors.length}`;
  } else {
    inputError.textContent = '';
  }

  urlInput.value = '';
  renderQueue();

  if (newUrls.length > 0) {
    fetchInfos(newUrls);
  }
}

async function fetchInfos(urls) {
  for (const url of urls) {
    const item = queue.find(q => q.url === url);
    try {
      const res = await fetch(`/api/info?url=${encodeURIComponent(url)}`);
      if (res.ok) {
        const data = await res.json();
        if (item) {
          item.title = data.title;
          item.thumbnail = data.thumbnail;
          item.fetching = false;
        }
      } else {
        if (item) { item.title = 'Could not fetch info'; item.fetching = false; }
      }
    } catch {
      if (item) { item.title = 'Could not fetch info'; item.fetching = false; }
    }
    renderQueue();
  }
}

function renderQueue() {
  if (queue.length === 0) {
    queueSection.style.display = 'none';
    return;
  }
  queueSection.style.display = 'block';
  queueCount.textContent = `(${queue.length})`;
  convertBtn.innerHTML = `<span class="btn-icon">&#9654;</span> Convert All (${queue.length})`;

  queueList.innerHTML = queue.map((item, i) => `
    <div class="queue-item ${item.fetching ? 'fetching' : ''}">
      <img class="q-thumb" src="${item.thumbnail || ''}" alt="" onerror="this.style.display='none'" loading="lazy">
      <div class="q-info">
        <div class="q-title">${esc(item.title)}</div>
        <div class="q-url">${esc(item.url)}</div>
      </div>
      <button class="q-remove" data-index="${i}" title="Remove">&#10005;</button>
    </div>
  `).join('');

  queueList.querySelectorAll('.q-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = parseInt(btn.dataset.index);
      queue.splice(idx, 1);
      if (queue.every(q => !q.fetching)) renderQueue();
      else renderQueue();
    });
  });
}

function esc(s) {
  const d = document.createElement('div');
  d.textContent = s || '';
  return d.innerHTML;
}

convertBtn.addEventListener('click', startConversion);

async function startConversion() {
  const urls = queue.map(q => q.url);
  if (urls.length === 0) return;

  progressSection.style.display = 'block';
  resultsSection.style.display = 'none';
  queueSection.style.display = 'none';
  convertBtn.disabled = true;

  progressFill.style.width = '0%';
  progressText.textContent = 'Starting...';
  progressCount.textContent = `0 / ${urls.length}`;
  progressList.innerHTML = urls.map((url, i) => `
    <div class="pl-item" data-index="${i}">
      <span class="pl-icon fetching">&#9711;</span>
      <span class="pl-title">${esc(queue[i]?.title || url)}</span>
    </div>
  `).join('');

  try {
    const res = await fetch('/api/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls }),
    });
    const { sessionId } = await res.json();
    if (!sessionId) throw new Error('No session ID returned');

    const evtSource = new EventSource(`/api/status/${sessionId}`);

    evtSource.addEventListener('progress', (e) => {
      const data = JSON.parse(e.data);
      updateProgress(data);
    });

    evtSource.addEventListener('complete', (e) => {
      evtSource.close();
      const data = JSON.parse(e.data);
      showResults(data);
    });

    evtSource.addEventListener('error', (e) => {
      evtSource.close();
      if (e.data) {
        const data = JSON.parse(e.data);
        showError(data.message);
      } else {
        showError('Connection lost. Please try again.');
      }
    });
  } catch (err) {
    showError(err.message);
  }
}

function updateProgress(data) {
  const { current, total, video, status, error } = data;
  let pct = 0;
  if (total > 0) {
    if (status === 'fetching') pct = Math.round(((current - 1) / total) * 100);
    else if (status === 'converting') pct = Math.round(((current - 0.5) / total) * 100);
    else if (status === 'done') pct = Math.round((current / total) * 100);
    else pct = Math.round((current / total) * 100);
  }
  progressFill.style.width = `${pct}%`;
  progressCount.textContent = `${current} / ${total}`;

  const item = progressList.querySelector(`[data-index="${current - 1}"]`);
  if (item) {
    const icon = item.querySelector('.pl-icon');
    const title = item.querySelector('.pl-title');
    icon.className = `pl-icon ${status}`;

    const iconMap = {
      fetching: '&#9679;',
      converting: '&#8635;',
      done: '&#10003;',
      error: '&#10007;',
    };
    icon.innerHTML = iconMap[status] || '&#9711;';

    if (status === 'converting' && video) {
      title.textContent = video;
    }

    if (status === 'done') {
      progressText.textContent = `Completed: ${video}`;
    } else if (status === 'error') {
      progressText.textContent = `Error: ${error || video}`;
    } else if (status === 'fetching') {
      progressText.textContent = `Fetching video ${current} of ${total}...`;
    } else {
      progressText.textContent = `Converting: ${video || `Video ${current}`}`;
    }
  }
}

function showResults(data) {
  const { results, downloadUrl } = data;
  const success = results.filter(r => r.status === 'success').length;
  const failed = results.filter(r => r.status === 'error').length;

  resultsSection.style.display = 'block';
  progressSection.style.display = 'none';

  resultsSummary.innerHTML = `
    <span style="color:#00b894">&#10003; ${success} converted</span>
    ${failed > 0 ? `<span style="color:#e17055;margin-left:16px">&#10007; ${failed} failed</span>` : ''}
  `;

  resultsDetail.innerHTML = results.map(r => `
    <div class="rd-item">
      <span class="rd-icon ${r.status}">${r.status === 'success' ? '&#10003;' : '&#10007;'}</span>
      <span class="rd-title">${esc(r.title)}</span>
      ${r.error ? `<span class="rd-error">${esc(r.error)}</span>` : ''}
    </div>
  `).join('');

  if (success > 0 && downloadUrl) {
    downloadBtn.href = downloadUrl;
    downloadBtn.style.display = 'flex';
  }

  convertBtn.disabled = false;
  queue = [];
}

function showError(msg) {
  resultsSection.style.display = 'block';
  progressSection.style.display = 'none';
  resultsSummary.innerHTML = `<span style="color:#e17055">Error: ${esc(msg)}</span>`;
  convertBtn.disabled = false;
}

clearBtn.addEventListener('click', () => {
  resultsSection.style.display = 'none';
  progressSection.style.display = 'none';
  queueSection.style.display = 'none';
  queue = [];
  urlInput.value = '';
  inputError.textContent = '';
  downloadBtn.style.display = 'none';
  renderQueue();
});
