// ===== DOM Elements =====
const urlInput = document.getElementById('urlInput');
const clearBtn = document.getElementById('clearBtn');
const downloadBtn = document.getElementById('downloadBtn');
const statusArea = document.getElementById('statusArea');
const progressSection = document.getElementById('progressSection');
const progressText = document.getElementById('progressText');
const progressPercent = document.getElementById('progressPercent');
const progressBar = document.getElementById('progressBar');
const progressDetail = document.getElementById('progressDetail');
const errorSection = document.getElementById('errorSection');
const errorMessage = document.getElementById('errorMessage');
const successSection = document.getElementById('successSection');
const successTitle = document.getElementById('successTitle');
const successMeta = document.getElementById('successMeta');
const downloadLink = document.getElementById('downloadLink');
const filesList = document.getElementById('filesList');

// ===== State =====
let isDownloading = false;

// ===== Init =====
document.addEventListener('DOMContentLoaded', () => {
  loadFiles();
  urlInput.focus();
});

// ===== Input handlers =====
urlInput.addEventListener('input', () => {
  clearBtn.classList.toggle('visible', urlInput.value.length > 0);
});

urlInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !isDownloading) {
    startDownload();
  }
});

clearBtn.addEventListener('click', () => {
  urlInput.value = '';
  clearBtn.classList.remove('visible');
  urlInput.focus();
});

downloadBtn.addEventListener('click', () => {
  if (!isDownloading) startDownload();
});

// ===== Paste handler =====
urlInput.addEventListener('paste', () => {
  setTimeout(() => {
    clearBtn.classList.toggle('visible', urlInput.value.length > 0);
  }, 50);
});

// ===== Download =====
async function startDownload() {
  const url = urlInput.value.trim();

  if (!url) {
    showError('Vui lòng nhập link video Douyin hoặc TikTok.');
    urlInput.focus();
    return;
  }

  isDownloading = true;
  downloadBtn.classList.add('loading');
  downloadBtn.disabled = true;

  // Reset UI
  hideAll();
  showStatus();
  showProgress('Đang kết nối...', 0);

  try {
    const response = await fetch('/api/download-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || 'Lỗi kết nối server');
    }

    // Read SSE stream
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;

        try {
          const data = JSON.parse(line.slice(6));

          switch (data.type) {
            case 'progress':
              showProgress(
                data.percent >= 99 ? 'Đang hoàn tất...' : 'Đang tải video...',
                data.percent
              );
              if (data.line) {
                progressDetail.textContent = data.line;
              }
              break;

            case 'log':
              progressDetail.textContent = data.line;
              break;

            case 'done':
              showSuccess(data);
              loadFiles();
              break;

            case 'error':
              throw new Error(data.error);
          }
        } catch (parseErr) {
          if (parseErr.message && !parseErr.message.includes('JSON')) {
            throw parseErr;
          }
        }
      }
    }
  } catch (err) {
    showError(err.message || 'Download thất bại. Vui lòng thử lại.');
  } finally {
    isDownloading = false;
    downloadBtn.classList.remove('loading');
    downloadBtn.disabled = false;
  }
}

// ===== UI Helpers =====
function showStatus() {
  statusArea.classList.remove('hidden');
}

function hideAll() {
  progressSection.classList.add('hidden');
  errorSection.classList.add('hidden');
  successSection.classList.add('hidden');
}

function showProgress(text, percent) {
  hideAll();
  progressSection.classList.remove('hidden');
  progressText.textContent = text;
  progressPercent.textContent = `${Math.round(percent)}%`;
  progressBar.style.width = `${percent}%`;
}

function showError(msg) {
  hideAll();
  showStatus();
  errorSection.classList.remove('hidden');
  errorMessage.textContent = msg;
}

function showSuccess(data) {
  hideAll();
  successSection.classList.remove('hidden');
  successTitle.textContent = '🎉 Download thành công!';
  successMeta.textContent = `${data.filename} • ${formatSize(data.size)}`;
  downloadLink.href = data.downloadUrl;
  downloadLink.download = data.filename;
  window._lastDownloadUrl = data.downloadUrl;
}

function openInNewTab() {
  if (window._lastDownloadUrl) {
    window.open(window._lastDownloadUrl, '_blank');
  }
}

// ===== Files List =====
async function loadFiles() {
  try {
    const res = await fetch('/api/files');
    const data = await res.json();

    if (!data.files || data.files.length === 0) {
      filesList.innerHTML = `
        <div class="empty-state">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.3">
            <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/>
            <line x1="7" y1="2" x2="7" y2="22"/>
            <line x1="17" y1="2" x2="17" y2="22"/>
            <line x1="2" y1="12" x2="22" y2="12"/>
            <line x1="2" y1="7" x2="7" y2="7"/>
            <line x1="2" y1="17" x2="7" y2="17"/>
            <line x1="17" y1="7" x2="22" y2="7"/>
            <line x1="17" y1="17" x2="22" y2="17"/>
          </svg>
          <p>Chưa có video nào được tải</p>
        </div>
      `;
      return;
    }

    filesList.innerHTML = data.files.map((file, i) => `
      <div class="file-item" style="animation-delay: ${i * 50}ms">
        <div class="file-icon">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polygon points="23 7 16 12 23 17 23 7"/>
            <rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
          </svg>
        </div>
        <div class="file-info">
          <div class="file-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</div>
          <div class="file-meta">${formatSize(file.size)} • ${formatDate(file.created)}</div>
        </div>
        <div class="file-actions">
          <a class="file-action-btn" href="${file.downloadUrl}" download title="Tải về">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="7 10 12 15 17 10"/>
              <line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
          </a>
          <button class="file-action-btn" onclick="window.open('${file.downloadUrl}', '_blank')" title="Mở">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
              <polyline points="15 3 21 3 21 9"/>
              <line x1="10" y1="14" x2="21" y2="3"/>
            </svg>
          </button>
          <button class="file-action-btn delete" onclick="deleteFile('${encodeURIComponent(file.name)}')" title="Xóa">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
            </svg>
          </button>
        </div>
      </div>
    `).join('');
  } catch (err) {
    console.error('Failed to load files:', err);
  }
}

async function deleteFile(encodedName) {
  if (!confirm('Bạn có chắc muốn xóa file này?')) return;

  try {
    const res = await fetch(`/api/files/${encodedName}`, { method: 'DELETE' });
    if (res.ok) {
      loadFiles();
    }
  } catch (err) {
    console.error('Delete failed:', err);
  }
}

// ===== Utilities =====
function formatSize(bytes) {
  if (!bytes || bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

function formatDate(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  const diff = now - date;

  if (diff < 60000) return 'Vừa xong';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} phút trước`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} giờ trước`;

  return date.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
