import { quickAdd } from '../helpers.mjs';
import { baseURL } from '../config.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
for(const viewport of [{width:390,height:844},{width:375,height:667},{width:1440,height:900}]) {
 const mobile=viewport.width<1024, context=await browser.newContext({viewport,hasTouch:mobile,isMobile:mobile,timezoneId:'Asia/Ho_Chi_Minh'}),page=await context.newPage();
 try{
  await page.goto(baseURL);const input=(await quickAdd(page));await input.waitFor();
  for(let i=0;i<6;i++){await input.fill(`Task xác minh ${i}`);await input.press('Enter');await page.waitForTimeout(150)}
  await page.reload();await page.getByRole('heading',{name:'Hôm nay',exact:true}).waitFor();const cards=page.locator('article');await cards.first().getByRole('button',{name:'Bắt đầu đồng hồ'}).click();await page.waitForTimeout(500);await cards.nth(1).getByRole('button',{name:'Bắt đầu đồng hồ'}).click();await page.waitForTimeout(700);
  for(const name of ['Hôm nay','Lịch sử','Thống kê','Cài đặt']) {await page.getByRole('button',{name:new RegExp('^'+name+'(?:\\s*\\d+)?$')}).filter({visible:true}).first().click();await page.waitForTimeout(350);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${viewport.width} ${name} overflow`)}
  await page.getByRole('button',{name:/^Hôm nay(?:\s*\d+)?$/}).filter({visible:true}).first().click();
  if(mobile){
   for(const sel of ['Kéo để sắp xếp','Hoàn thành việc','Tạm dừng đồng hồ','Mở chế độ tập trung']){const r=await cards.first().getByRole('button',{name:sel,exact:true}).boundingBox();assert.ok(r.width>=(sel==='Kéo để sắp xếp'?24:44)&&r.height>=44,`${viewport.width} ${sel}: ${r.width}x${r.height}`)}
   const quick=await quickAdd(page);assert.ok((await quick.evaluate(e=>parseFloat(getComputedStyle(e).fontSize)))>=16);await page.getByRole('dialog',{name:'Thêm việc mới',exact:true}).getByRole('button',{name:'Đóng',exact:true}).click();const summary=page.getByRole('button',{name:'Mở danh sách đồng hồ',exact:true});await summary.click();const list=page.locator('#active-timer-list');assert.equal(await list.getByRole('button',{name:'Tạm dừng đồng hồ'}).count(),2);assert.ok(await list.getByRole('button',{name:'Tạm dừng đồng hồ'}).last().isVisible());await page.getByRole('button',{name:'Thu gọn danh sách đồng hồ',exact:true}).click();
  }
  await cards.first().getByRole('button',{name:'Mở chế độ tập trung'}).click();const focus=page.getByRole('dialog',{name:'Chế độ tập trung'});await focus.waitFor();assert.equal(await focus.locator('kbd').isVisible(),!mobile);await page.getByRole('button',{name:'Thoát chế độ tập trung'}).first().click();
  const last=cards.last();await last.scrollIntoViewIfNeeded();await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));await page.waitForTimeout(250);let box=await last.boundingBox();let bottom=await page.evaluate(()=>{let n=[...document.querySelectorAll('nav[aria-label="Điều hướng chính"]')].find(el=>el.getBoundingClientRect().height>0);return n?n.getBoundingClientRect().top:innerHeight});if(mobile)assert.ok(box.y+box.height<bottom-48,`${viewport.width} last task covered: ${JSON.stringify(box)}`);await last.getByRole('button',{name:'Bắt đầu đồng hồ'}).click();console.log('PASS',viewport.width,'overflow, timers, last task',mobile?'targets 44 and input 16':'');
 }finally{await context.close()}
}
await browser.close();
