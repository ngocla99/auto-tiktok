const { chromium } = require('playwright-chromium');

async function test() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
  });
  const page = await context.newPage();
  
  let videoUrl = null;
  page.on('response', async (res) => {
    const url = res.url();
    if (url.includes('.mp4') || url.includes('video') || url.includes('douyinvod')) {
      console.log('Found media URL:', url.substring(0, 100));
      if (url.includes('v26-web.douyinvod.com') || url.includes('douyinvod.com')) {
        videoUrl = url;
      }
    }
  });

  console.log('Navigating...');
  await page.goto('https://www.douyin.com/video/7620355088167629937', { waitUntil: 'domcontentloaded', timeout: 30000 });
  console.log('Waiting for video tag...');
  try {
    const src = await page.evaluate(() => {
      const v = document.querySelector('video');
      return v ? (v.src || (v.querySelector('source') && v.querySelector('source').src)) : null;
    });
    console.log('src from DOM:', src);
  } catch(e) {}
  
  await page.waitForTimeout(5000);
  console.log('Final videoUrl:', videoUrl);
  await browser.close();
}

test().catch(console.error);
