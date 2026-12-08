import { quickAdd } from '../helpers.mjs';
import { baseURL } from '../config.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser = await chromium.launch();
try {
 const context = await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 await context.addInitScript(() => { window.speechInstances=[]; class Speech { constructor(){window.speechInstances.push(this)} start(){} stop(){} } window.SpeechRecognition=Speech; });
 const page=await context.newPage();
 try {
  await page.goto(baseURL);await quickAdd(page);const mic=page.getByRole('button',{name:'Nhập bằng giọng nói'}),message=page.locator('#voice-status');await mic.waitFor();
  await mic.tap();assert.equal(await mic.getAttribute('aria-busy'),'true');assert.match(await message.innerText(),/Đang kết nối/);
  await page.evaluate(()=>window.speechInstances.at(-1).onstart());await page.waitForTimeout(100);assert.match(await message.innerText(),/Đang nghe/);
  await page.evaluate(()=>{let s=window.speechInstances.at(-1);s.onerror({error:'network'});s.onend()});await page.waitForTimeout(100);assert.match(await message.innerText(),/Mã lỗi: network/);assert.doesNotMatch(await message.innerText(),/Đã dừng nghe/);
  for(const code of ['not-allowed','service-not-allowed','audio-capture','no-speech','language-not-supported']) {await mic.tap();await page.evaluate(code=>{let s=window.speechInstances.at(-1);s.onerror({error:code});s.onend()},code);await page.waitForTimeout(80);assert.match(await message.innerText(),new RegExp('Mã lỗi: '+code));}
  await mic.tap();await page.evaluate(()=>window.speechInstances.at(-1).onend());await page.waitForTimeout(80);assert.match(await message.innerText(),/start-failed/);
  await mic.tap();await page.evaluate(()=>window.speechInstances.at(-1).onstart());await mic.tap();await mic.tap();
  await page.evaluate(()=>{const all=window.speechInstances;all.at(-2).onend();all.at(-1).onstart()});await page.waitForTimeout(80);assert.match(await message.innerText(),/Đang nghe/);
  await page.evaluate(()=>{let s=window.speechInstances.at(-1);s.onresult({results:[{0:{transcript:'Nhận giọng thành công'},isFinal:true}]});s.onend()});await page.waitForTimeout(80);assert.equal(await (await quickAdd(page)).inputValue(),'Nhận giọng thành công');assert.match(await message.innerText(),/Đã dừng nghe/);
  await mic.tap();await page.evaluate(()=>{const s=window.speechInstances.at(-1);s.onstart();window.lateVoiceResult=s.onresult;});await page.getByRole('button',{name:'Thêm việc',exact:true}).tap();await (await quickAdd(page)).fill('');await page.evaluate(()=>window.lateVoiceResult({results:[{0:{transcript:'Late result'},isFinal:true}]}));assert.equal(await (await quickAdd(page)).inputValue(),'');
  await mic.tap();await context.setOffline(true);await page.waitForTimeout(200);assert.equal(await mic.isDisabled(),true);await context.setOffline(false);
  console.log('PASS voice lifecycle: confirmed start, real error codes persist after end, stale end, transcript, pending offline');
 } finally {await context.close()}
} finally {await browser.close()}
