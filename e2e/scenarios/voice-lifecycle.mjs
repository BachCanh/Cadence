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
  await page.goto(baseURL);await quickAdd(page);const mic=page.getByRole('button',{name:/^(Nhập bằng giọng nói|Dừng thu âm)$/}),message=page.getByTestId('voice-status').filter({visible:true});await mic.waitFor();
  await mic.tap();assert.equal(await mic.getAttribute('aria-busy'),'true');assert.match(await message.innerText(),/Đang kết nối/);
  await page.evaluate(()=>window.speechInstances.at(-1).onstart());await page.waitForTimeout(100);assert.match(await message.innerText(),/Đang nghe/);
  await page.evaluate(()=>{let s=window.speechInstances.at(-1);s.onerror({error:'network'});s.onend()});await page.waitForTimeout(100);assert.match(await message.innerText(),/Không kết nối được dịch vụ/);assert.doesNotMatch(await message.innerText(),/Đã dừng nghe/);
  for(const [code,text] of [['not-allowed',/quyền micro/i],['service-not-allowed',/dịch vụ/],['audio-capture',/Không thu được âm thanh/],['no-speech',/Chưa nhận được lời nói/],['language-not-supported',/ngôn ngữ/]]) {await mic.tap();await page.evaluate(code=>{let s=window.speechInstances.at(-1);s.onerror({error:code});s.onend()},code);await page.waitForTimeout(80);assert.match(await message.innerText(),text);}
  await mic.tap();await page.evaluate(()=>window.speechInstances.at(-1).onend());await page.waitForTimeout(80);assert.match(await message.innerText(),/kết thúc phiên|giọng nói Google|bị ngắt/);
  await mic.tap();await page.evaluate(()=>{const s=window.speechInstances.at(-1);s.onstart();window.staleVoiceEnd=s.onend;window.voiceCount=window.speechInstances.length});await mic.tap();await page.evaluate(()=>window.speechInstances.at(-1).onend());await mic.tap();
  await page.waitForFunction(()=>window.speechInstances.length>window.voiceCount);await page.evaluate(()=>{window.staleVoiceEnd();window.speechInstances.at(-1).onstart()});await page.waitForTimeout(80);assert.match(await message.innerText(),/Đang nghe/);
  await page.evaluate(()=>{let s=window.speechInstances.at(-1);s.onresult({results:[{0:{transcript:'Nhận giọng thành công'},isFinal:true}]});s.onend()});await page.waitForTimeout(80);assert.equal(await (await quickAdd(page)).inputValue(),'Nhận giọng thành công');assert.match(await message.innerText(),/Đã dừng nghe/);
  await mic.tap();await page.evaluate(()=>{const s=window.speechInstances.at(-1);s.onstart();window.lateVoiceResult=s.onresult;});await page.getByRole('button',{name:'Thêm việc',exact:true}).tap();await (await quickAdd(page)).fill('');await page.evaluate(()=>window.lateVoiceResult({results:[{0:{transcript:'Late result'},isFinal:true}]}));assert.equal(await (await quickAdd(page)).inputValue(),'');
  await mic.tap();await context.setOffline(true);await page.waitForTimeout(200);assert.equal(await mic.isDisabled(),true);await context.setOffline(false);
  console.log('PASS voice lifecycle: confirmed start, real error codes persist after end, stale end, transcript, pending offline');
 } finally {await context.close()}
} finally {await browser.close()}
