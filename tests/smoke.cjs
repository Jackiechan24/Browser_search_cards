'use strict';
const fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const { launch } = require('./helpers/browser.cjs');
const base=path.resolve(__dirname,'..'),wait=ms=>new Promise(r=>setTimeout(r,ms));let checks=0;
function check(v,msg){assert.ok(v,msg);checks++}
(async()=>{
 const browser=await launch({args:['--disable-extensions-except='+base,'--load-extension='+base]});
 try{
  const popup=await browser.newPage();await popup.goto('chrome-extension://cijgojbjgkmaebpaabgifndhdoafphpn/popup/popup.html');
  const ui=await popup.evaluate(()=>({version:chrome.runtime.getManifest().version,selects:document.querySelectorAll('select').length,labels:document.body.innerText,permissions:chrome.runtime.getManifest().permissions,logo:[...document.querySelectorAll('.engine-logo')].map(n=>({w:n.getBoundingClientRect().width,h:n.getBoundingClientRect().height}))}));
  check(ui.version==='0.2.10','MV3 popup loads new version');check(ui.selects===0,'segmented UI preserved');check(ui.labels.includes('单列居中')&&ui.labels.includes('双列居中'),'centered layout controls preserved');check(JSON.stringify(ui.permissions)==='["storage","activeTab"]','permissions unchanged');
  await popup.evaluate(async()=>{const s=SearchCardsSettings.defaults();s.engines.google.hideAI=true;await chrome.storage.local.set({searchCardsSettings:s})});
  await popup.reload();check(await popup.evaluate(async()=>{const s=await chrome.storage.local.get('searchCardsSettings');return s.searchCardsSettings.engines.google.hideAI}),'real MV3 storage persists preference');
  console.log('MV3 popup',JSON.stringify({version:ui.version,permissions:ui.permissions}));
  const capture=process.argv[2];if(capture&&fs.existsSync(capture)){
   const page=await browser.newPage();await page.setViewport({width:2200,height:1400});await page.setOfflineMode(true);
   const raw=fs.readFileSync(capture,'utf8'),assetDir=capture.replace(/\.html?$/i,'_files');const images={},css=[];
   for(const name of fs.readdirSync(assetDir)){
    const f=path.join(assetDir,name);if(!fs.statSync(f).isFile())continue;const data=fs.readFileSync(f),h=data.subarray(0,12).toString('hex');
    if(/\.css$/i.test(name)){css.push(data.toString('utf8'));continue}
    const type=h.startsWith('89504e47')?'image/png':h.startsWith('ffd8ff')?'image/jpeg':h.startsWith('47494638')?'image/gif':h.startsWith('52494646')&&data.subarray(8,12).toString()==='WEBP'?'image/webp':null;
    if(type)images[name]='data:'+type+';base64,'+data.toString('base64');
   }
   const clean=await page.evaluate(({raw,images,css})=>{
    const doc=new DOMParser().parseFromString(raw,'text/html');doc.querySelectorAll('script,iframe,frame,object,embed,link,base,meta[http-equiv],#search-cards-local-variables,#search-cards-back-top').forEach(n=>n.remove());
    const imageURL=value=>{if(!value||value.startsWith('data:'))return value;try{return images[decodeURIComponent(value.split('/').pop().split('?')[0])]||''}catch{return ''}};
    for(const n of doc.querySelectorAll('*'))for(const a of [...n.attributes]){if(/^on/i.test(a.name)||a.name.startsWith('data-sce-'))n.removeAttribute(a.name);else if(a.name==='src')n.setAttribute(a.name,imageURL(a.value));else if(a.name==='srcset')n.removeAttribute(a.name);else if(a.name==='style')n.setAttribute(a.name,a.value.replace(/url\(["']?([^)'"\s]+)["']?\)/g,(_m,u)=>'url("'+imageURL(u)+'")'));}
    for(const text of css){const style=doc.createElement('style');style.textContent=text.replace(/url\(["']?([^)'"\s]+)["']?\)/g,(_m,u)=>'url("'+imageURL(u)+'")');doc.head.append(style)}
    return doc.documentElement.outerHTML;
   },{raw,images,css});
   await page.setContent(clean);await page.addScriptTag({path:path.join(base,'shared/settings.js')});
   await page.evaluate(()=>{
    const original=SearchCardsSettings;window.SearchCardsSettings={...original,engineFromUrl:()=> 'baidu',pageIsEligible:()=>true};
    window.prefs=original.defaults();Object.assign(prefs.engines.baidu,{width:1220,layout:'double'});let changed;
    window.chrome={runtime:{getManifest:()=>({version:'0.2.10'}),onMessage:{addListener(){},removeListener(){}}},storage:{local:{get:async()=>({searchCardsSettings:prefs})},onChanged:{addListener(fn){changed=fn},removeListener(){}}}};
    window.changePrefs=patch=>{Object.assign(prefs.engines.baidu,patch);changed({searchCardsSettings:{newValue:prefs}},'local')};
   });
   await page.addScriptTag({path:path.join(base,'content/adapters.js')});
   const expected=await page.evaluate(()=>{const f=SearchCardsAdapters.identify('baidu');window.originalCards=new Map(f.cards.map(n=>[n,n.getAttribute('style')]));return{cards:f.cards.length,products:f.products.length}});
   await page.addStyleTag({path:path.join(base,'content/content.css')});await page.addScriptTag({path:path.join(base,'content/content.js')});await wait(650);
   let m=await page.evaluate(()=>({status:__searchCardsController.getStatus(),cards:document.querySelectorAll('[data-sce-card]').length,products:document.querySelectorAll('[data-sce-product]').length,related:document.querySelectorAll('[data-sce-related]').length,styleUnchanged:[...originalCards].every(([n,s])=>n.getAttribute('style')===s),width:document.querySelector('#content_left').getBoundingClientRect().width}));
   console.log('Baidu saved-page replay',JSON.stringify({expected,...m}));check(m.status.active,'saved Baidu page active');check(m.products===1&&expected.products===1,'shopping module preserved');check(m.cards===expected.cards,'ordinary result count preserved');check(m.related>0,'related cards preserved');check(m.styleUnchanged,'ordinary/product inline styles preserved');check(m.width===1220,'double column content width preserved');
   await page.setViewport({width:640,height:1200});await wait(500);check(await page.evaluate(()=>document.querySelector('#content_left').getBoundingClientRect().width<=616),'Baidu narrow layout fits');
   await page.evaluate(()=>{prefs.enabled=false;changePrefs({})});await wait(350);check(await page.evaluate(()=>!document.documentElement.hasAttribute('data-sce-active')&&!document.querySelector('[data-sce-card],[data-sce-feature]')),'Baidu disable restores original nodes');
  }
  console.log('PASS',checks,'MV3/Baidu smoke checks');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
