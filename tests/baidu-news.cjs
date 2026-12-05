'use strict';
const path=require('path'),assert=require('node:assert/strict');
const R=require('./helpers/replay.cjs');let checks=0;
function check(value,message){assert.ok(value,message);checks++}
async function verify(page,label){
 const m=await page.evaluate(()=>{
  const rect=n=>n.getBoundingClientRect(),near=(a,b)=>Math.abs(a-b)<1;
  const f=SearchCardsAdapters.identify('baidu');
  const news=f.cards.find(n=>n.matches('[tpl="rel_base_realtime"]'));
  const outer=rect(news),css=getComputedStyle(news),pad=parseFloat(css.paddingLeft);
  const left=outer.left+pad+parseFloat(css.borderLeftWidth),right=outer.right-parseFloat(css.paddingRight)-parseFloat(css.borderRightWidth);
  const rows=f.newsRows.map(row=>{
   const r=rect(row),h=rect(row.querySelector('h3')),p=rect(row.querySelector('p'));
   const layout=f.mediaLayouts.find(l=>l.card===row),image=layout&&rect(layout.image);
   const source=row.querySelector('a[class*="source_"]'),s=source&&rect(source);
   return{gap:image?h.left-image.right:null,inside:r.left>=outer.left+pad-1&&r.right<=outer.right-pad+1,
    full:near(h.right,r.right)&&near(p.right,r.right),noIndent:image||near(h.left,r.left),
    flow:p.top>=h.bottom+5&&(!s||s.top>=p.bottom&&s.bottom<=r.bottom+1),
    unclipped:row.querySelector('p').scrollHeight<=p.height+1,
    picture:!image||image.width>0&&image.height>0&&near(image.width/image.height,layout.image.naturalWidth/layout.image.naturalHeight),
    avatars:[...row.querySelectorAll('a[class*="source_"] img')].every(img=>{const b=rect(img);return b.width<=20&&b.bottom<=r.bottom+1})};
  });
  const ordinary=f.mediaLayouts.filter(l=>f.cards.includes(l.card)&&l.card.hasAttribute('tpl')&&!l.card.matches('[tpl="rel_base_realtime"]'));
  return{rows,headingAligned:near(rect(news.querySelector('h3')).left,left),rowsFull:f.newsRows.every(row=>near(rect(row).left,left)&&near(rect(row).right,right)),count:f.cards.length,ordinary:ordinary.map(l=>{const image=rect(l.image);const body=l.items.find(n=>n.querySelector('p,.c-font-normal'))||l.items[0];return{gap:rect(body).left-image.right,inBounds:rect(body).right<=rect(l.card).right-parseFloat(getComputedStyle(l.card).paddingRight)+1}}),
   text:originalNodes.every(([n,,text])=>n.isConnected&&n.textContent===text),
   styles:originalNodes.every(([n,style])=>n.getAttribute('style')===style)};
 });
 check(m.rows.length===3,label+': three native news entries remain');
 check(m.headingAligned&&m.rowsFull,label+': module heading and every news row use the full padded card width');
 check(m.rows.every(r=>r.gap===null||Math.abs(r.gap-16)<1),label+': photos use a 16px text gap');
 check(m.rows.every(r=>r.inside&&r.full&&r.noIndent),label+': text fills its column inside the card padding');
 check(m.rows.every(r=>r.flow&&r.unclipped&&r.avatars),label+': multiline title, summary and source do not overlap or clip');
 check(m.rows.every(r=>r.picture),label+': native photos retain their aspect ratio');
 check(m.ordinary.length>0&&m.ordinary.every(r=>Math.abs(r.gap-16)<1&&r.inBounds),label+': ordinary results share the same gap and padding');
 check(m.text&&m.styles,label+': provider nodes, text and inline styles are preserved without errors');
 console.log(label,JSON.stringify({cards:m.count,rows:m.rows.map(r=>({gap:r.gap,full:r.full,flow:r.flow}))}));
}
(async()=>{
 const browser=await R.launch();try{
  const capture=process.argv[2]||path.join(__dirname,'fixtures/baidu-news.html');
  const page=await R.open(browser,capture,'baidu',{width:1220,fontSize:16,titleSize:20});
  page.on('pageerror',error=>{throw error});
  await page.evaluate(()=>{
   const f=SearchCardsAdapters.identify('baidu');
   window.originalNodes=f.cards.flatMap(card=>[card,...card.querySelectorAll('h3,p,img,a')]).map(n=>[n,n.getAttribute('style'),n.textContent]);
   window.clicked=0;f.newsRows[0].querySelector('a').addEventListener('click',event=>{event.preventDefault();clicked++});
  });
  await R.apply(page);await verify(page,'single 1220');
  await page.evaluate(()=>changePrefs({layout:'double',width:1220}));await R.wait(300);await verify(page,'double 1220');
  await page.evaluate(()=>changePrefs({width:1600}));await R.wait(300);await verify(page,'double 1600');
  await page.setViewport({width:640,height:1000});await R.wait(350);await verify(page,'narrow 640');
  await page.setViewport({width:390,height:1000});await R.wait(350);await verify(page,'narrow 390');
  await page.evaluate(()=>changePrefs(SearchCardsSettings.preset('night')));await R.wait(300);await verify(page,'dark 390');
  await page.evaluate(()=>SearchCardsAdapters.identify('baidu').newsRows[0].querySelector('a').click());
  check(await page.evaluate(()=>clicked===1),'native image link event survives relayout');
  await page.evaluate(()=>{prefs.enabled=false;changePrefs({})});await R.wait(300);
  check(await page.evaluate(()=>!document.documentElement.hasAttribute('data-sce-active')&&!document.querySelector('[data-sce-news-row],[data-sce-media-card]')&&originalNodes.every(([n,s,t])=>n.isConnected&&n.getAttribute('style')===s&&n.textContent===t)),'disable restores native news rows, photos, content and styles');
  // Photo count must never turn the complete news group into one lead-image result.
  if(!process.argv[2]) for(const selected of [[],[0],[1],[2],[0,1,2]]) {
   const variant=await R.open(browser,capture,'baidu',{width:1220,fontSize:16,titleSize:20});
   await variant.evaluate(selected=>{
    const rows=SearchCardsAdapters.identify('baidu').newsRows;
    const template=rows.find(row=>row.querySelector('.cos-col-3')).querySelector('.cos-col-3').cloneNode(true);
    window.fixturePhotoTemplate=template;
    rows.forEach((row,index)=>{
     const photo=row.querySelector('.cos-col-3'),content=row.querySelector('.cos-col-9,.cos-col-12');
     if(selected.includes(index)) {if(!photo) row.prepend(template.cloneNode(true));content.classList.replace('cos-col-12','cos-col-9')}
     else {photo?.remove();content.classList.replace('cos-col-9','cos-col-12')}
    });
    const f=SearchCardsAdapters.identify('baidu');window.originalNodes=f.cards.flatMap(card=>[card,...card.querySelectorAll('h3,p,img,a')]).map(n=>[n,n.getAttribute('style'),n.textContent]);
   },selected);
   await R.apply(variant);await verify(variant,'photo rows '+JSON.stringify(selected));
   await variant.setViewport({width:390,height:1000});await R.wait(250);await verify(variant,'narrow photo rows '+JSON.stringify(selected));
   await variant.setViewport({width:2200,height:1400});await R.wait(250);
   await variant.evaluate(()=>changePrefs({layout:'double',width:1220}));await R.wait(250);await verify(variant,'double photo rows '+JSON.stringify(selected));
   if(!selected.length) for(const index of [2,0]) {
    await variant.evaluate(index=>{
     const row=SearchCardsAdapters.identify('baidu').newsRows[index];
     row.prepend(fixturePhotoTemplate.cloneNode(true));row.querySelector('.cos-col-12').classList.replace('cos-col-12','cos-col-9');
    },index);
    await R.wait(300);await verify(variant,'late photo row '+index);
   }
   await variant.close();
  }
  console.log('PASS',checks,'Baidu news checks');
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
