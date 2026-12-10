import { quickAdd } from '../helpers.mjs';
import { baseURL } from '../config.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const browser = await chromium.launch();
const dir='test-results/e2e/mobile-touch'; fs.mkdirSync(dir,{recursive:true});
for (const size of [{width:390,height:844},{width:375,height:667},{width:320,height:568}]) {
 const context=await browser.newContext({viewport:size,isMobile:true,hasTouch:true,timezoneId:'Asia/Ho_Chi_Minh'});
 await context.addInitScript(() => { class FakeSpeech { constructor(){ window.fakeSpeech=this; } start(){this.onstart?.()} stop(){ this.onend?.(); } } window.SpeechRecognition=FakeSpeech; window.webkitSpeechRecognition=FakeSpeech; });
 const page=await context.newPage();
 try {
  await page.goto(baseURL);await quickAdd(page); const mic=page.getByRole('button',{name:/^(Nhập bằng giọng nói|Dừng thu âm)$/});await mic.waitFor();
  await mic.tap(); await page.waitForTimeout(200);assert.equal(await mic.getAttribute('aria-pressed'),'true');assert.match(await page.getByTestId('voice-status').filter({visible:true}).innerText(),/Đang nghe/);
  await page.screenshot({path:`${dir}/${size.width}-listening.png`});
  await page.evaluate(()=>{window.fakeSpeech.onresult({results:[{0:{transcript:'Kiểm tra giọng nói'},isFinal:true}]});window.fakeSpeech.onend()});await page.waitForTimeout(150);
  assert.equal(await mic.getAttribute('aria-pressed'),'false');assert.match(await page.getByTestId('voice-status').filter({visible:true}).innerText(),/Đã dừng nghe/);assert.equal(await (await quickAdd(page)).inputValue(),'Kiểm tra giọng nói');
  await mic.tap(); await page.waitForTimeout(100); await page.evaluate(()=>window.fakeSpeech.onerror({error:"not-allowed"}));await page.waitForTimeout(150);assert.match(await page.getByTestId('voice-status').filter({visible:true}).innerText(),/quyền micro/i);await page.screenshot({path:`${dir}/${size.width}-mic-error.png`});
  const input=(await quickAdd(page));await input.fill('Chạm kiểm tra thật 30 minutes');await input.press('Enter');const card=page.locator('article').filter({hasText:'Chạm kiểm tra thật'});await card.waitFor();
  const timer=card.getByRole('button',{name:'Bắt đầu đồng hồ'});await timer.scrollIntoViewIfNeeded();await timer.tap();await card.getByRole('button',{name:'Tạm dừng đồng hồ'}).waitFor();
  const pause=card.getByRole('button',{name:'Tạm dừng đồng hồ'});await pause.tap();await timer.waitFor();
  for (const label of ['Kéo để sắp xếp','Hoàn thành việc','Bắt đầu đồng hồ','Mở chế độ tập trung']) { const loc=card.getByRole('button',{name:label,exact:true}), r=await loc.boundingBox();assert.ok(r.width>=(label==='Kéo để sắp xếp'?24:44)&&r.height>=44,`${label}: ${r.width}x${r.height}`); assert.ok(r.x>=0&&r.x+r.width<=size.width, `${label} out of viewport: ${JSON.stringify(r)}`); }
  await card.getByRole('button',{name:'Mở chế độ tập trung'}).tap();const focus=page.getByRole('dialog',{name:'Chế độ tập trung'});await focus.waitFor();await focus.getByRole('button',{name:'Pomodoro',exact:true}).tap();assert.equal(await card.getByRole('button',{name:'Chuyển chế độ Bấm giờ / Pomodoro'}).isVisible(),false);await page.getByRole('button',{name:'Thoát chế độ tập trung',exact:true}).first().tap();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await quickAdd(page);await context.setOffline(true);await page.waitForTimeout(200);assert.equal(await mic.isDisabled(),true);assert.match(await page.getByTestId('voice-status').filter({visible:true}).innerText(),/kết nối mạng/);console.log('PASS',size.width,'touch targets, start/pause/mode/focus, mic start/result/end/error/offline');
 } finally {await context.close()}
}
const unsupported = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
await unsupported.addInitScript(() => { Object.defineProperty(window,'SpeechRecognition',{value:undefined,configurable:true}); Object.defineProperty(window,'webkitSpeechRecognition',{value:undefined,configurable:true}); });
const unsupportedPage=await unsupported.newPage(); await unsupportedPage.goto(baseURL);await quickAdd(unsupportedPage);
await unsupportedPage.getByRole('button',{name:'Nhập bằng giọng nói'}).waitFor();
assert.equal(await unsupportedPage.getByRole('button',{name:'Nhập bằng giọng nói'}).isDisabled(),true);
assert.match(await unsupportedPage.getByTestId('voice-status').filter({visible:true}).innerText(),/không hỗ trợ Voice/);
await unsupported.close(); console.log('PASS unsupported speech browser explains unavailability');
await browser.close();
