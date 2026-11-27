'use strict';
const fs=require('fs'),path=require('path');const { launch } = require('./browser.cjs');
const root=path.resolve(__dirname,'../..'),wait=ms=>new Promise(r=>setTimeout(r,ms));
async function open(browser,capture,engine='google',patch={}){
 const page=await browser.newPage();await page.setViewport({width:2200,height:1400});await page.setOfflineMode(true);
 const raw=fs.readFileSync(capture,'utf8'),assetDir=capture.replace(/\.html?$/i,'_files');const images={},css=[];
 if(fs.existsSync(assetDir))for(const name of fs.readdirSync(assetDir)){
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
 await page.setContent(clean);await page.addScriptTag({path:path.join(root,'shared/settings.js')});
 await page.evaluate(({engine,patch})=>{
  const original=SearchCardsSettings;window.SearchCardsSettings={...original,engineFromUrl:()=>engine,pageIsEligible:()=>true};
  window.prefs=original.defaults();Object.assign(prefs.engines[engine],{width:960,...patch});let changed;
  window.chrome={runtime:{getManifest:()=>({version:'test'}),onMessage:{addListener(){},removeListener(){}}},storage:{local:{get:async()=>({searchCardsSettings:prefs})},onChanged:{addListener(fn){changed=fn},removeListener(){}}}};
  window.changePrefs=patch=>{Object.assign(prefs.engines[engine],patch);changed?.({searchCardsSettings:{newValue:prefs}},'local')};
 },{engine,patch});
 await page.addScriptTag({path:path.join(root,'content/adapters.js')});return page;
}
async function apply(page){await page.addStyleTag({path:path.join(root,'content/content.css')});await page.addScriptTag({path:path.join(root,'content/content.js')});await wait(400)}
module.exports={launch,open,apply,root,wait};
