import { quickAdd } from '../helpers.mjs';
import { baseURL } from '../config.mjs';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const b=await chromium.launch(),c=await b.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,timezoneId:'Asia/Ho_Chi_Minh'}),p=await c.newPage();
try {
 await p.goto(baseURL);const input=(await quickAdd(p));await input.waitFor();
 for(let i=0;i<8;i++){await input.fill('Cuộn và kéo '+i);await input.press('Enter');await p.waitForTimeout(100)} await p.reload();await p.getByRole('heading',{name:'Hôm nay',exact:true}).waitFor();
 const cdp=await c.newCDPSession(p);await p.evaluate(()=>window.scrollTo(0,250));await p.waitForTimeout(200);
 const cards=p.locator('article');let rect=await cards.nth(2).boundingBox();let x=rect.x+rect.width*.6,y=Math.min(650,rect.y+25),old=await p.evaluate(()=>scrollY);
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-130}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(400);
 let after=await p.evaluate(()=>scrollY);assert.ok(after>old+20,`scroll ${old} -> ${after}`);console.log('PASS touch swipe scrolls list',old,after);
}finally{await c.close();await b.close()}
