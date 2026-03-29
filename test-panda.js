const { chromium } = require('playwright-chromium');

async function testPanda() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  
  await page.goto('https://dlpanda.com/vi');
  await page.fill('input#url', 'https://www.douyin.com/video/7620355088167629937');
  await page.click('button:has-text("Tải xuống")');
  
  console.log('Waiting for response...');
  
  try {
    await page.waitForSelector('video source', { timeout: 15000 });
    const videoUrl = await page.evaluate(() => {
      return document.querySelector('video source').src;
    });
    console.log('Successfully extracted:', videoUrl);
  } catch (e) {
    console.log('Error:', e.message);
    const html = await page.content();
    console.log(html.substring(0, 500));
  }
  
  await browser.close();
}

testPanda().catch(console.error);
