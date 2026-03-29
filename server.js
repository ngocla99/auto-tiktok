const express = require('express');
const cors = require('cors');
const { execSync, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright-extra');
const stealth = require('puppeteer-extra-plugin-stealth')();
chromium.use(stealth);

const app = express();
const PORT = 3456;

// Directories
const DOWNLOADS_DIR = path.join(__dirname, 'downloads');
const COOKIES_FILE = path.join(__dirname, 'douyin_cookies.txt');
if (!fs.existsSync(DOWNLOADS_DIR)) {
  fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
}

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/downloads', express.static(DOWNLOADS_DIR));

// ===== Video Extraction Logic =====
// Using Playwright with stealth plugin to bypass Douyin anti-scraping
// and grab the direct `.mp4` link from the `<video>` DOM element
async function extractVideoUrl(targetUrl) {
  let browser;
  try {
    console.log(`[Extractor] Extracting direct video URL for: ${targetUrl}`);
    browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    const context = await browser.newContext({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      locale: 'zh-CN',
      viewport: { width: 1920, height: 1080 },
    });

    const page = await context.newPage();

    // Lập sẵn kịch bản đợi bắt gói tin XHR/Fetch API của Douyin
    const apiPromise = new Promise((resolve) => {
      page.on('response', async (response) => {
        const reqUrl = response.url();
        if (reqUrl.includes('/aweme/v1/web/aweme/detail/') || reqUrl.includes('aweme/detail')) {
          try {
            const json = await response.json();
            const aweme = json.aweme_detail || (json.aweme_list && json.aweme_list[0]);
            
            // Xử lý logic ghép ID gốc y hệt như cấu trúc của J2Download
            if (aweme && aweme.video && aweme.video.play_addr && aweme.video.play_addr.uri) {
              const uri = aweme.video.play_addr.uri;
              const videoId = aweme.aweme_id;
              
              const bestPlayAddr = `https://aweme.snssdk.com/aweme/v1/play/?video_id=${uri}&ratio=1080&line=0`;
              
              resolve({
                directUrl: bestPlayAddr,
                videoId: videoId || Date.now().toString().substring(5)
              });
            }
          } catch (e) {
            // Lỗi parse JSON ngầm thì bỏ qua, đợi request tiếp theo
          }
        }
      });
    });

    // Mở trang (chạy không nghẽn)
    page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    }).catch(e => console.error('[Page Goto Error]', e.message));

    // Thiết lập thời gian đợi tối đa 15 giây cho API
    const timeoutPromise = new Promise((_, reject) => 
      setTimeout(() => reject(new Error('Timeout: Không tìm thấy luồng API chứa link 1080p')), 15000)
    );
    
    // Đua giữa API trả về hoặc là Timeout
    const videoData = await Promise.race([apiPromise, timeoutPromise]);

    console.log(`[Extractor] Successfully found HD 1080p URL for ID: ${videoData.videoId}!`);
    return videoData;
  } catch (err) {
    console.error('[Extractor] Error:', err.message);
    throw err;
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

// ===== URL Validation =====
function isValidDouyinUrl(url) {
  const patterns = [
    /^https?:\/\/(www\.)?douyin\.com\/video\/\d+/,
    /^https?:\/\/v\.douyin\.com\//,
    /^https?:\/\/(www\.)?tiktok\.com\/@[\w.-]+\/video\/\d+/,
    /^https?:\/\/vm\.tiktok\.com\//,
    /^https?:\/\/(www\.)?douyin\.com\/note\/\d+/,
  ];
  return patterns.some(p => p.test(url));
}

// ===== API Routes =====

// Download video with SSE progress
app.post('/api/download-stream', async (req, res) => {
  let { url } = req.body;

  // Tự động tìm chuỗi web link (bỏ qua các ký tự tiếng Trung hoặc rác phía trước)
  if (url && typeof url === 'string') {
    const linkMatch = url.match(/(https?:\/\/[^\s]+)/);
    if (linkMatch) {
      url = linkMatch[0];
    }
  }

  if (!url || !isValidDouyinUrl(url)) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write(`data: ${JSON.stringify({ type: 'error', error: 'URL không hợp lệ. Vui lòng nhập link Douyin hoặc TikTok.' })}\n\n`);
    return res.end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  let aborted = false;
  req.on('aborted', () => { aborted = true; });
  req.on('close', () => {
    if (req.socket.destroyed) {
      aborted = true;
    }
  });

  try {
    // Step 1: Playwright extraction
    res.write(`data: ${JSON.stringify({ type: 'progress', percent: 5, line: 'Đang dùng AI quét link video gốc tự động...' })}\n\n`);

    const { directUrl, videoId } = await extractVideoUrl(url);
    if (aborted) return res.end();

    res.write(`data: ${JSON.stringify({ type: 'progress', percent: 15, line: 'Đã tìm thấy link 1080p gốc. Đang tải tệp MP4...' })}\n\n`);

    // Step 2: Download using yt-dlp
    const outputTemplate = path.join(DOWNLOADS_DIR, `DouyinVideo_${videoId}.%(ext)s`);

    const ytdlpArgs = [
      '--merge-output-format', 'mp4',
      '--newline',
      '--progress',
      '--no-check-certificates',
      '--user-agent', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      '-o', outputTemplate,
      directUrl,
    ];

    console.log(`[Download] yt-dlp started for direct MP4 URL`);

    const ytdlp = spawn('yt-dlp', ytdlpArgs);

    let lastFilename = '';
    let hasError = false;
    let errorOutput = '';

    ytdlp.stdout.on('data', (data) => {
      if (aborted) return;
      const text = data.toString();

      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // Parse progress percentage
        const progressMatch = trimmed.match(/(\d+\.?\d*)%/);
        if (progressMatch) {
          const rawPercent = parseFloat(progressMatch[1]);
          const percent = 20 + Math.round(rawPercent * 0.75); // Map 0-100% to 20-95%
          res.write(`data: ${JSON.stringify({ type: 'progress', percent, line: trimmed })}\n\n`);
        }

        // Parse destination filename
        const destMatch = trimmed.match(/\[download\] Destination: (.+)/);
        if (destMatch) {
          lastFilename = path.basename(destMatch[1]);
          res.write(`data: ${JSON.stringify({ type: 'progress', percent: 20, line: `Đang tải: ${lastFilename}` })}\n\n`);
        }

        // Merge message
        if (trimmed.includes('[Merger]') || trimmed.includes('Merging')) {
          res.write(`data: ${JSON.stringify({ type: 'progress', percent: 96, line: 'Đang merge video và audio...' })}\n\n`);
        }

        // Already downloaded
        const alreadyMatch = trimmed.match(/\[download\] (.+) has already been downloaded/);
        if (alreadyMatch) {
          lastFilename = path.basename(alreadyMatch[1]);
          res.write(`data: ${JSON.stringify({ type: 'progress', percent: 100, line: 'File đã tồn tại!' })}\n\n`);
        }
      }
    });

    ytdlp.stderr.on('data', (data) => {
      const text = data.toString().trim();
      errorOutput += text + '\n';

      // Send non-fatal stderr as log
      if (!text.includes('ERROR') && !aborted) {
        res.write(`data: ${JSON.stringify({ type: 'log', line: text })}\n\n`);
      }
    });

    await new Promise((resolve) => {
      ytdlp.on('close', (code) => {
        if (code !== 0) {
          hasError = true;

          // No cookies to refresh for direct downloads
        }
        resolve();
      });
    });

    if (aborted) return res.end();

    if (hasError) {
      // Try to give a user-friendly error
      let errorMsg = 'Download thất bại.';
      if (errorOutput.includes('Video unavailable') || errorOutput.includes('not available')) {
        errorMsg = 'Video không tồn tại hoặc đã bị xóa.';
      } else if (errorOutput.includes('Private video') || errorOutput.includes('login')) {
        errorMsg = 'Video này là video riêng tư, cần đăng nhập để xem.';
      } else {
        errorMsg = `Download thất bại.\n${errorOutput.substring(0, 300)}`;
      }

      res.write(`data: ${JSON.stringify({ type: 'error', error: errorMsg })}\n\n`);
      return res.end();
    }

    // Success - find the file
    let finalFilename = lastFilename;
    if (!finalFilename) {
      const files = fs.readdirSync(DOWNLOADS_DIR)
        .filter(f => !f.startsWith('.'))
        .map(f => ({ name: f, time: fs.statSync(path.join(DOWNLOADS_DIR, f)).mtimeMs }))
        .sort((a, b) => b.time - a.time);
      if (files.length > 0) finalFilename = files[0].name;
    }

    if (finalFilename) {
      const filepath = path.join(DOWNLOADS_DIR, finalFilename);
      const stat = fs.existsSync(filepath) ? fs.statSync(filepath) : { size: 0 };
      res.write(`data: ${JSON.stringify({
        type: 'done',
        filename: finalFilename,
        size: stat.size,
        downloadUrl: `/downloads/${encodeURIComponent(finalFilename)}`
      })}\n\n`);
    } else {
      res.write(`data: ${JSON.stringify({ type: 'error', error: 'Không tìm thấy file sau khi download.' })}\n\n`);
    }
  } catch (err) {
    console.error('[Stream] Error:', err.message);
    if (!aborted) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: err.message })}\n\n`);
    }
  }
  res.end();
});

// Simple download (non-streaming)
app.post('/api/download', async (req, res) => {
  const { url } = req.body;

  if (!url || !isValidDouyinUrl(url)) {
    return res.status(400).json({ error: 'URL không hợp lệ.' });
  }

  try {
    const directUrl = await extractVideoUrl(url);

    const idMatch = url.match(/video\/(\d+)/) || url.match(/note\/(\d+)/);
    const videoId = idMatch ? idMatch[1] : Date.now().toString().substring(5);
    const outputTemplate = path.join(DOWNLOADS_DIR, `DouyinVideo_${videoId}.%(ext)s`);

    execSync(
      `yt-dlp --merge-output-format mp4 -o "${outputTemplate}" "${directUrl}"`,
      { encoding: 'utf-8', timeout: 120000 }
    );

    // Find the latest downloaded file
    const files = fs.readdirSync(DOWNLOADS_DIR)
      .filter(f => !f.startsWith('.'))
      .map(f => ({ name: f, time: fs.statSync(path.join(DOWNLOADS_DIR, f)).mtimeMs }))
      .sort((a, b) => b.time - a.time);

    if (files.length > 0) {
      const file = files[0];
      const stat = fs.statSync(path.join(DOWNLOADS_DIR, file.name));
      return res.json({
        success: true,
        filename: file.name,
        size: stat.size,
        downloadUrl: `/downloads/${encodeURIComponent(file.name)}`,
      });
    }

    res.status(500).json({ error: 'Không tìm thấy file.' });
  } catch (err) {
    console.error('[Download] Error:', err.message);
    res.status(500).json({ error: `Download thất bại: ${err.message}` });
  }
});

// List files
app.get('/api/files', (req, res) => {
  try {
    const files = fs.readdirSync(DOWNLOADS_DIR)
      .filter(f => !f.startsWith('.'))
      .map(f => {
        const stat = fs.statSync(path.join(DOWNLOADS_DIR, f));
        return {
          name: f,
          size: stat.size,
          created: stat.birthtime,
          downloadUrl: `/downloads/${encodeURIComponent(f)}`,
        };
      })
      .sort((a, b) => new Date(b.created) - new Date(a.created));
    res.json({ files });
  } catch (err) {
    res.json({ files: [] });
  }
});

// Delete file
app.delete('/api/files/:filename', (req, res) => {
  const filename = decodeURIComponent(req.params.filename);
  const filepath = path.join(DOWNLOADS_DIR, filename);
  if (!fs.existsSync(filepath)) return res.status(404).json({ error: 'Not found' });
  try {
    fs.unlinkSync(filepath);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Cannot delete' });
  }
});

app.listen(PORT, () => {
  console.log(`\n🎬 Douyin Downloader running at: http://localhost:${PORT}\n`);
});
