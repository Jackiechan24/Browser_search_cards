'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { launch } = require('./helpers/browser.cjs');
const base = path.resolve(__dirname, '..');
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="148" height="84"><rect width="148" height="84" fill="#8c9dad"/><text x="14" y="48" fill="white">Video preview</text></svg>');
const organic = id => '<div class="MjjYud" id="'+id+'"><div class="g"><div>Public example · example.org</div><a href="https://example.org/'+id+'"><h3>Independent ordinary result '+id+'</h3></a><p class="VwiC3b">This ordinary result must stay visible when AI overviews are hidden.</p></div></div>';
const ai = '<div class="MjjYud" id="overview"><section><header><div role="heading" aria-level="2"><strong>AI 概览</strong></div></header><div class="answer-width"><div class="answer-clip"><p><b>Century AI</b> is an educational platform. This overview includes native reference cards.</p><h2>Main options</h2><ul><li>Personalized learning for students.</li><li>Teacher reports and progress.</li></ul><div class="g"><a href="https://reference.example.org"><h3>Native AI reference</h3></a></div></div><div class="answer-fade" aria-hidden="true"></div><div class="answer-controls"><button id="expand" aria-expanded="false">展开</button></div></div></section></div>';
const videos = '<div class="MjjYud" id="video-module"><g-section-with-header><header><h2>视频</h2></header><div class="video-list">'+[1,2,3].map(i=>'<article class="video-item"><div class="video-top"><a href="https://www.youtube.com/watch?v=public'+i+'" class="video-image"><img src="'+image+'"><span class="duration">4:20</span></a><div class="video-copy"><a href="https://www.youtube.com/watch?v=public'+i+'"><h3>CENTURY overview for schools, with a long title that should wrap inside the available card width '+i+'</h3></a><div>YouTube · CENTURY Tech</div><div>2026年11月16日</div></div></div><p>This video describes personalized learning and analytics for teachers. All descriptions stay inside the module with consistent spacing.</p></article>').join('')+'</div><a href="https://www.google.com/search?q=Century+AI&udm=7" id="view-all">查看全部 ›</a></g-section-with-header></div>';
const html='<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#fff;font:15px Arial}#searchform{height:120px;border-bottom:1px solid #ccc}#rcnt{margin-left:180px;width:900px}#center_col{width:900px}#rso{width:652px;margin-left:0}.MjjYud{margin-bottom:20px}.g{width:652px}p{margin:8px 0}h3{margin:6px 0;font-weight:500;font-size:20px}#fprs{width:652px;margin:35px 0 45px}.answer-width{width:652px}.answer-clip{height:230px;overflow:hidden}.answer-controls{width:652px}#expand{width:652px;height:48px}.video-list{width:652px}.video-top{display:grid;grid-template-columns:148px 1fr;gap:20px;width:652px}.video-image{position:relative;display:block;width:148px;height:84px}.video-image img{width:148px;height:84px}.duration{position:absolute;left:6px;bottom:4px;color:white;background:#333;border-radius:4px}#view-all{display:block;width:370px;position:relative;left:150px;text-align:center;padding:12px;background:#eee}.video-item{width:652px;border-bottom:1px solid #ccc;padding:10px 0}.video-copy{width:480px}a{color:#1a0dab}</style></head><body><div id="searchform"></div><div id="rcnt"><div id="topstuff"><div id="fprs">显示的是以下查询字词的结果： <a id="correction" href="https://www.google.com/search?q=Century+AI">Century AI</a><br>仍然搜索： <a href="https://www.google.com/search?q=Centry+AI">Centry AI</a></div></div><div id="center_col"><div id="rso"><div id="shared">'+organic('before')+ai+videos+organic('after')+'</div></div></div></div></body></html>';
let checks=0;
function check(value, message){assert.ok(value,message);checks++;}
(async()=>{
 const browser=await launch();
 try{
 const page=await browser.newPage();await page.setViewport({width:2200,height:1400});
 await page.setOfflineMode(true);await page.setContent(html);
 await page.addScriptTag({path:path.join(base,'shared/settings.js')});
 await page.evaluate(()=>{
  window.originalSettings=SearchCardsSettings;window.SearchCardsSettings={...originalSettings,engineFromUrl:()=> 'google',pageIsEligible:()=>true};
  window.prefs=SearchCardsSettings.defaults();Object.assign(prefs.engines.google,{width:1220,padding:20,hideAI:true});
  let changed;window.chrome={runtime:{getManifest:()=>({version:'0.2.10'}),onMessage:{addListener(){},removeListener(){}}},storage:{local:{get:async()=>({searchCardsSettings:prefs})},onChanged:{addListener(fn){changed=fn},removeListener(){}}}};
  window.changePrefs=(patch)=>{Object.assign(prefs.engines.google,patch);changed({searchCardsSettings:{newValue:prefs}},'local')};
  window.counters={expand:0,correction:0,video:0};document.querySelector('#expand').onclick=()=>{counters.expand++;document.querySelector('#expand').setAttribute('aria-expanded','true');document.querySelector('.answer-clip').style.height='auto'};
  document.querySelector('#correction').onclick=e=>{e.preventDefault();counters.correction++};document.querySelector('#view-all').onclick=e=>{e.preventDefault();counters.video++};
 });
 await page.addStyleTag({path:path.join(base,'content/content.css')});
 await page.addScriptTag({path:path.join(base,'content/adapters.js')});await page.addScriptTag({path:path.join(base,'content/content.js')});await wait(450);
 const metrics=()=>page.evaluate(()=>{
  const box=s=>{let n=document.querySelector(s),r=n.getBoundingClientRect(),c=getComputedStyle(n);return{x:r.x,y:r.y,w:r.width,h:r.height,display:c.display,padding:c.padding,background:c.backgroundColor}};
  return{status:__searchCardsController.getStatus(),root:box('#rso'),notice:box('#fprs'),ai:box('#overview'),video:box('[data-sce-video-module]'),before:box('#before'),after:box('#after'),viewAll:box('#view-all'),rows:[...document.querySelectorAll('[data-sce-video-row]')].map(n=>{let r=n.getBoundingClientRect();return{x:r.x,w:r.width,h:r.height}}),markers:document.querySelector('#overview').hasAttribute('data-sce-ai'),flows:[...document.querySelectorAll('[data-sce-ai-flow]')].map(n=>n.className)};
 });
 let m=await metrics();console.log('Initial',JSON.stringify(m));
 check(m.status.active,'adapter active');check(m.markers,'new overview recognized with h3 references');check(m.ai.display==='none','hideAI hides whole overview');check(m.before.h>0&&m.after.h>0,'ordinary peers visible');check(m.video.h>0&&m.video.padding==='20px','video is a padded card');check(m.rows.length===3,'three native video rows');check(Math.abs(m.notice.x-m.root.x)<1&&Math.abs(m.notice.w-m.root.w)<1,'correction notice aligned');check(m.rows.every(r=>r.x>=m.video.x+20&&r.x+r.w<=m.video.x+m.video.w-20),'video rows inside card padding');check(Math.abs(m.viewAll.w-(m.video.w-42))<2,'view all fills card content');
 await page.click('#correction');await page.click('#view-all');check(await page.evaluate(()=>counters.correction===1&&counters.video===1),'native links preserved');
 await page.evaluate(()=>changePrefs({hideAI:false}));await wait(350);m=await metrics();check(m.ai.h>0&&m.ai.padding==='20px','shown overview is a card');
 await page.click('#expand');check(await page.evaluate(()=>counters.expand===1&&document.querySelector('#expand').getAttribute('aria-expanded')==='true'),'native overview expand preserved');
 check(await page.evaluate(()=>Math.abs(document.querySelector('#expand').getBoundingClientRect().width-(document.querySelector('#overview').getBoundingClientRect().width-42))<2),'overview expand uses content width');
 await page.evaluate(()=>changePrefs({layout:'double'}));await wait(350);m=await metrics();check(m.video.w===m.root.w,'video spans double columns');check(m.ai.w===m.root.w,'overview spans double columns');check(Math.abs(m.notice.x-m.root.x)<1,'double notice aligned');
 await page.setViewport({width:640,height:1300});await wait(350);m=await metrics();check(m.video.w<=616,'narrow video card stays in viewport');check(m.notice.w===m.root.w,'narrow notice aligned');
 check(await page.evaluate(()=>[...document.querySelectorAll('.video-copy h3')].every(n=>n.getBoundingClientRect().right<=document.querySelector('[data-sce-video-module]').getBoundingClientRect().right-16)),'narrow video headings contained');
 await page.setViewport({width:2200,height:1400});await page.evaluate(()=>{changePrefs({theme:'dark',background:'#141414',cardColor:'#1c1c1c',accent:'#f5f5f5',hideAI:true})});await wait(350);m=await metrics();check(m.ai.display==='none'&&m.video.h>0,'dark hideAI keeps video');
 // Replace the complete overview branch, as Google does after asynchronous responses.
 await page.evaluate(ai=>{document.querySelector('#overview').outerHTML=ai},ai);await wait(350);m=await metrics();check(m.ai.display==='none'&&m.markers,'late overview replacement hidden');
 const stylesBeforeDisable=await page.evaluate(()=>document.querySelector('#before').getAttribute('style'));check(stylesBeforeDisable===null,'ordinary result inline styles untouched');
 await page.evaluate(()=>{prefs.enabled=false;changePrefs({})});await wait(350);
 check(await page.evaluate(()=>!document.documentElement.hasAttribute('data-sce-active')&&!document.querySelector('[data-sce-video-module],[data-sce-notice],[data-sce-ai]')),'disable removes all new markers');
 check(await page.evaluate(()=>getComputedStyle(document.querySelector('#overview')).display!=='none'&&document.querySelector('#fprs').getBoundingClientRect().width===652),'disable restores native overview and notice');
 await page.evaluate(()=>{prefs.enabled=true;changePrefs({hideAI:false,theme:'light',background:'#fafafa',cardColor:'#ffffff',accent:'#262626'})});await wait(350);
 await page.screenshot({path:path.join(base,'docs/google-modules-wide.png'),fullPage:true});
 await page.setViewport({width:640,height:1300});await wait(350);await page.screenshot({path:path.join(base,'docs/google-modules-narrow.png'),fullPage:true});

 // Heading-only, expanded answers and extra overview branches must honor the same setting.
 await page.evaluate(()=>{
  changePrefs({hideAI:true});
  const extra=document.createElement('section');extra.id='extra-ai';extra.innerHTML='<div><h2>AI Overview</h2></div><div style="width:652px"><p>Additional generated overview text provides a separate public explanation of the search topic.</p><button>Show more</button></div>';document.querySelector('#rcnt').prepend(extra);
  const ordinary=document.createElement('div');ordinary.className='MjjYud';ordinary.id='ai-title-result';ordinary.innerHTML='<a href="https://ordinary.example.org"><h3>AI Overview</h3></a><p>An ordinary article about AI overviews.</p>';document.querySelector('#rso').append(ordinary);
 });await wait(350);
 check(await page.evaluate(()=>getComputedStyle(document.querySelector('#extra-ai')).display==='none'),'outside-root English overview hidden');
 check(await page.evaluate(()=>getComputedStyle(document.querySelector('#ai-title-result')).display!=='none'&&!document.querySelector('#ai-title-result').hasAttribute('data-sce-ai')),'ordinary linked AI title is not hidden');
 await page.evaluate(()=>document.querySelector('#overview').querySelector('#expand').remove());await wait(350);
 check(await page.evaluate(()=>document.querySelector('#overview').hasAttribute('data-sce-ai')&&getComputedStyle(document.querySelector('#overview')).display==='none'),'fully expanded overview still recognized without expand control');
 await page.evaluate(()=>{document.querySelector('#fprs').id='fprsl';changePrefs({hideAI:false,layout:'single'})});await wait(350);
 check(await page.evaluate(()=>Math.abs(document.querySelector('#fprsl').getBoundingClientRect().left-document.querySelector('#rso').getBoundingClientRect().left)<1),'alternate correction notice id aligned');
 check(await page.evaluate(()=>Math.abs(document.querySelector('.answer-width').getBoundingClientRect().width-(document.querySelector('#overview').getBoundingClientRect().width-34))<2),'narrow overview narrative width fills card');
 check(await page.evaluate(()=>document.querySelector('.answer-clip').style.height===''),'collapsed clipping is not overridden inline');
 console.log('PASS',checks,'Google module checks');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
