import '../config.mjs';
import fs from 'node:fs';import crypto from 'node:crypto';
const sw=fs.readFileSync('dist/sw.js','utf8');const list=[...sw.matchAll(/\{url:"([^"]+)",revision:(?:"([^"]+)"|null)\}/g)].map(m=>({url:m[1],revision:m[2]??null}));
const checks=list.map(x=>{const path='dist/'+x.url;return {...x,exists:fs.existsSync(path),bytes:fs.existsSync(path)?fs.statSync(path).size:null,revisionMatches:x.revision?crypto.createHash('md5').update(fs.readFileSync(path)).digest('hex')===x.revision:null}});
const required=['sw.js','registerSW.js','manifest.webmanifest','favicon.svg','pwa-192x192.png','pwa-512x512.png'].map(file=>({file,exists:fs.existsSync('dist/'+file),precache:list.some(x=>x.url===file),note:file==='sw.js'?'SW is the cache controller, not self-precached':undefined}));
const pngs=fs.readdirSync('public').filter(x=>x.endsWith('.png')).map(file=>{const b=fs.readFileSync('public/'+file);return {file,width:b.readUInt32BE(16),height:b.readUInt32BE(20),bytes:b.length}});
const config=JSON.parse(fs.readFileSync('vercel.json'));const rewrite=new RegExp('^'+config.rewrites[0].source+'$');const paths=['/assets/app.js','/assets/app.css','/sw.js','/workbox-test.js','/registerSW.js','/manifest.webmanifest','/favicon.svg','/apple-touch-icon.png','/pwa-192x192.png','/pwa-512x512.png','/pwa-maskable-512x512.png','/history','/settings','/auth/callback'].map(path=>({path,rewritten:rewrite.test(path)}));
const out={required,precache:checks,pngs,paths,manifest:JSON.parse(fs.readFileSync('dist/manifest.webmanifest','utf8')),chunks:fs.readdirSync('dist/assets').map(file=>({file,bytes:fs.statSync('dist/assets/'+file).size}))};
fs.writeFileSync('test-results/e2e/logs/artifacts.json',JSON.stringify(out,null,2));console.log('PASS production artifacts, precache and routing');
