const { chromium } = require('playwright-extra');
const stealth = require('puppeteer-extra-plugin-stealth')();
chromium.use(stealth);

async function test() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai'
  });
  const page = await context.newPage();
  
  let videoUrl = null;
  page.on('response', async (res) => {
    const url = res.url();
    if (url.includes('.mp4') || url.includes('video') || url.includes('douyinvod')) {
      if (url.includes('v26-web.douyinvod.com') || url.includes('douyinvod.com') || url.includes('v9-web.douyinvod.com')) {
        console.log('Found media URL:', url.substring(0, 150));
        videoUrl = url;
      }
    }
  });

  console.log('Navigating with Stealth...');
  await page.goto('https://www.douyin.com/video/7620355088167629937', { waitUntil: 'domcontentloaded', timeout: 30000 });
  console.log('Waiting for video tag...');
  
  await page.waitForTimeout(5000); // let it load

  try {
    const src = await page.evaluate(() => {
      const v = document.querySelector('video');
      if (v) return v.src || (v.querySelector('source') && v.querySelector('source').src);
      return null;
    });
    console.log('src from DOM:', src);
  } catch(e) {}
  
  console.log('Final videoUrl intercepted:', videoUrl);
  await browser.close();
}

test().catch(console.error);
