'use strict';
const R=require('./helpers/replay.cjs'),path=require('path'),assert=require('node:assert/strict');let checks=0;
function check(v,msg){assert.ok(v,msg);checks++}
(async()=>{if(!process.argv[2])throw Error('Provide the saved Google HTML path; its adjacent _files folder is optional.');const b=await R.launch();try{
 const p=await R.open(b,process.argv[2],'google',{theme:'dark',background:'#141414',cardColor:'#1c1c1c',accent:'#f5f5f5'});
 const baseline=await p.evaluate(()=>{const f=SearchCardsAdapters.identify('google'),a=[...f.ai][0];window.replayAI=a;window.originalAIStyle=a?.getAttribute('style');window.originalAIText=a?.textContent;window.originalExpand=[...f.aiControls][0];return{ai:f.ai.size,ordinary:f.cards.filter(n=>!f.ai.has(n)).length,heading:a?.querySelector('[role="heading"] strong')?.textContent}});
 check(baseline.ai===1,'real overview recognized');check(baseline.heading==='AI 概览','strong-wrapped semantic heading recognized');
 await R.apply(p);
 const measure=()=>p.evaluate(()=>{
  const f=SearchCardsAdapters.identify('google'),a=[...f.ai][0],control=[...f.aiControls][0],root=f.root.getBoundingClientRect();
  const box=n=>{const r=n.getBoundingClientRect(),c=getComputedStyle(n);return{x:r.x,right:r.right,y:r.y,bottom:r.bottom,w:r.width,h:r.height,display:c.display,color:c.color,bg:c.backgroundColor,bgImage:c.backgroundImage,pad:parseFloat(c.paddingLeft)}};
  const layers=[...a.querySelectorAll('.iIXkZe[aria-hidden="true"],.Zze5V[aria-hidden="true"]')].map(box).filter(r=>r.w>0&&r.h>0);
  const white=[...a.querySelectorAll('div,button')].map(box).filter(r=>r.w>100&&r.h>20&&r.display!=='none'&&r.bg==='rgb(255, 255, 255)');
  const copy=[...a.querySelectorAll('p,li,.mZJni')].map(box).filter(r=>r.w>0&&r.h>0);
  return{status:__searchCardsController.getStatus(),ai:box(a),control:box(control),root:{x:root.x,w:root.width},layers,white,copy,lists:[...a.querySelectorAll('ul,ol')].map(box).filter(r=>r.w>0),ordinary:f.cards.filter(n=>!f.ai.has(n)).map(box),video:f.videos.map(box),narrative:box(a.querySelector('.mZJni')),sameNode:a===replayAI,sameText:a.textContent===originalAIText,sameControl:control===originalExpand};
 });
 let m=await measure();console.log('Real Google AI metrics',JSON.stringify({baseline,status:m.status,ai:m.ai,control:m.control,layers:m.layers}));
 check(m.status.active,'real page adapter active');check(m.sameNode&&m.sameControl&&m.sameText,'original overview nodes and answer preserved');check(m.ai.pad===20&&m.ai.bg==='rgb(28, 28, 28)','dark card boundary and padding');check(m.copy.every(n=>n.color==='rgb(245, 245, 245)'),'dark narrative and list text readable');check(m.lists.every(n=>n.pad===24),'list indentation retained');check(m.white.length===0,'no white overlay remains in dark overview');check(m.control.w===m.ai.w-42,'expand button fills content width');check(m.narrative.w===m.ai.w-42,'narrative fills content width');check(m.layers.length>0&&m.layers.every(n=>n.x>=m.ai.x+20&&n.right<=m.ai.right-20&&n.bgImage.includes('rgb(28, 28, 28)')),'dark gradient contained in card');check(m.video.every(n=>n.h>0),'adjacent videos remain visible');
 await p.$('[data-sce-ai]').then(n=>n.screenshot({path:path.join(R.root,'docs/google-ai-actual-dark.png')}));
 await p.evaluate(()=>changePrefs({hideAI:true}));await R.wait(350);m=await measure();check(m.ai.display==='none','real overview hide switch works');check(m.ordinary.every(n=>n.h>0)&&m.video.every(n=>n.h>0),'hide switch preserves adjacent ordinary and video results');
 await p.evaluate(()=>changePrefs({hideAI:false,layout:'double',width:1220}));await R.wait(350);m=await measure();check(m.ai.w===m.root.w&&m.ai.w===1220,'real overview spans double columns');check(m.layers.every(n=>n.x>=m.ai.x+20&&n.right<=m.ai.right-20),'wide fold overlay remains contained');
 await p.setViewport({width:640,height:1200});await R.wait(350);m=await measure();check(m.ai.w<=616&&m.ai.x>=12,'real narrow overview fits viewport');check(m.control.w===m.ai.w-34&&m.narrative.w===m.ai.w-34,'narrow narrative and expand width match padding');check(m.layers.every(n=>n.x>=m.ai.x+16&&n.right<=m.ai.right-16),'narrow overlay stays inside padding');
 await p.$('[data-sce-ai]').then(n=>n.screenshot({path:path.join(R.root,'docs/google-ai-actual-narrow-dark.png')}));
 await p.evaluate(()=>changePrefs({theme:'light',background:'#fafafa',cardColor:'#ffffff',accent:'#262626'}));await R.wait(350);m=await measure();check(m.ai.bg==='rgb(255, 255, 255)','light card restored');check(m.layers.every(n=>n.bgImage.includes('rgb(255, 255, 255)')),'light fold overlay matches card');
 await p.evaluate(()=>{window.expandCalls=0;originalExpand.addEventListener('click',()=>{expandCalls++;originalExpand.setAttribute('aria-expanded','true')})});await p.$('[data-sce-ai-control]').then(n=>n.click());check(await p.evaluate(()=>expandCalls===1&&originalExpand.getAttribute('aria-expanded')==='true'),'original control accepts native click listener');
 await p.evaluate(()=>{prefs.enabled=false;changePrefs({})});await R.wait(350);check(await p.evaluate(()=>!document.documentElement.hasAttribute('data-sce-active')&&!document.querySelector('[data-sce-ai]')&&replayAI.getAttribute('style')===originalAIStyle),'disable restores original overview attributes');
 console.log('PASS',checks,'real Google AI replay checks');
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});