(() => {
  'use strict';
  const GOOGLE_RESULT = '.g, .tF2Cxc, .Ww4FFb, .cUnQKe, .vt6azd, .A6K0A';
  const AI_SELECTOR = '[data-attrid="AIOverview"], [data-attrid="ai_overview"], #m-x-content, .j2luwe.pWvJNd, .cosd-markdown, [tpl^="ai_"], [tpl*="_ai_"]';
  const RESULT_BOUNDARY = '.result, .result-op, .c-container, [tpl], ' + GOOGLE_RESULT + ', .MjjYud';
  const STRUCTURAL = '#content_left, #rso, [data-micp-id="rso"], #center_col, #search, #container, #rcnt';
  const IGNORE = new Set(['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE', 'NOSCRIPT']);
  const isElement = node => node?.nodeType === 1;
  const hasHttpLink = heading => {
    const anchor = heading.closest('a[href]') || heading.querySelector('a[href]');
    return anchor && /^https?:\/\//i.test(anchor.href);
  };
  function independentResults(node) {
    return [...node.querySelectorAll(RESULT_BOUNDARY)].filter(child =>
      !child.matches(AI_SELECTOR) && [...child.querySelectorAll('h3')].some(heading => hasHttpLink(heading) && !heading.closest(AI_SELECTOR)));
  }
  function isAI(node) {
    // A shared result wrapper must never be hidden as though it were one AI answer.
    if (node.matches(STRUCTURAL) || independentResults(node).length) return false;
    const hasOrdinaryTitle = [...node.querySelectorAll('h3')].some(heading => hasHttpLink(heading) && !heading.closest(AI_SELECTOR));
    if (hasOrdinaryTitle && !node.matches(AI_SELECTOR)) return false;
    if (node.matches(AI_SELECTOR) || node.querySelector(AI_SELECTOR)) return true;
    return [...node.querySelectorAll('h1, h2, [role="heading"]')].some(heading =>
      /^(?:百度\s*AI(?:\+|\s*总结)?|AI\s*(?:Overview|概览|摘要)|人工智能概览)\s*$/i.test(heading.textContent.trim()));
  }
  function pruneNested(nodes) {
    return [...new Set(nodes)].filter(node => !nodes.some(other => other !== node && other.contains(node)));
  }
  function baiduCards(root) {
    const results = [];
    function visit(parent, depth) {
      if (depth > 4) return;
      for (const node of parent.children) {
        if (IGNORE.has(node.tagName) || node.id === 'page' || node.id === 'rs') continue;
        const nested = independentResults(node);
        if (nested.length > 1 || (nested.length && node.querySelector(AI_SELECTOR))) {
          visit(node, depth + 1);
          continue;
        }
        if (node.matches('[tpl="sp_purc_pc"]')) { results.push(node); continue; }
        const known = node.matches('.result, .result-op, .c-container, [tpl]');
        const title = node.querySelector('h3 a[href], h2 a[href], article a[href]') ||
          [...node.querySelectorAll('h3, h2')].find(hasHttpLink);
        if ((known && (title || isAI(node))) || (isAI(node) && node.parentElement === root)) {
          results.push(node);
        } else {
          visit(node, depth + 1);
        }
      }
    }
    visit(root, 0);
    return pruneNested(results);
  }
  const AI_HEADING = /^(?:AI\s*(?:Overview|概览|摘要)|人工智能概览)\s*$/i;
  const VIDEO_HEADING = /^(?:视频|Videos|Video results)$/i;
  const MODULE_HEADING = /^(?:AI\s*(?:Overview|概览|摘要)|人工智能概览|视频|Videos|Video results|图片|Images|Image results|用户还搜索了|相关搜索|People also search for|Related searches)$/i;
  const AI_CONTROL = /^(?:(?:显示|查看)(?:更多|更少|较少)(?:\s*AI\s*概览)?|展开|收起|Show more(?:.*AI.*)?|Show less(?:.*AI.*)?)$/i;
  function moduleHeadings(scope) {
    // Google also renders the overview label as a plain span instead of a heading.
    const candidates = [...scope.querySelectorAll('h1,h2,h3,[role="heading"]'), ...[...scope.querySelectorAll('div,span')].filter(node => !node.childElementCount)];
    const matched = [...new Set(candidates)].filter(node =>
      MODULE_HEADING.test(node.textContent.trim()) && !node.closest('a,button,[role="button"],dialog,[role="dialog"],#rhs'));
    // Only discard a parent when the replacement is itself a supported heading candidate.
    // A strong/em child is text formatting, not a replacement for its role=heading parent.
    return matched.filter(node => !matched.some(child => child !== node && node.contains(child)));
  }
  function googleSemanticModules(scope, root, kind) {
    if (!scope) return [];
    const headings = moduleHeadings(scope);
    const pattern = kind === 'ai' ? AI_HEADING : VIDEO_HEADING;
    const modules = [];
    for (const seed of headings.filter(node => pattern.test(node.textContent.trim()))) {
      let selected = null;
      for (let node = seed.parentElement; node && node !== scope && node !== root; node = node.parentElement) {
        if (node.matches(STRUCTURAL) || node.contains(root) || headings.some(other => other !== seed && node.contains(other) && !pattern.test(other.textContent.trim()))) break;
        // A root-level group can contain several unrelated results. Never hide that group.
        if ([...node.querySelectorAll('.MjjYud')].some(branch => !branch.contains(seed) && !branch.closest(AI_SELECTOR))) break;
        const controls = [...node.querySelectorAll('button,[role="button"]')];
        const answer = kind === 'ai' && controls.some(control => AI_CONTROL.test((control.getAttribute('aria-label') || control.textContent).trim()));
        const videos = kind === 'video' && node.querySelector('img,video') && ([...node.querySelectorAll('h3,[role="heading"][aria-level="3"]')].some(heading => hasHttpLink(heading)) || node.querySelector('a[href*="youtube.com/watch"],a[href*="youtu.be/"],a[href*="/video/"],video'));
        if (answer || videos) selected = node;
        if (node.matches('.MjjYud,g-section-with-header')) {
          if (selected || kind === 'ai' && (node.querySelector(AI_SELECTOR) || node.textContent.trim().length > 80)) selected = node;
          break;
        }
        // Once the complete module is found, don't absorb an ordinary sibling result.
        const parent = node.parentElement;
        if (selected && parent && [...parent.querySelectorAll(GOOGLE_RESULT)].some(result => !node.contains(result))) break;
      }
      if (selected) modules.push(selected);
    }
    return pruneNested(modules);
  }
  function googleNotices(scope, root) {
    if (!scope) return [];
    return pruneNested([...scope.querySelectorAll('#fprsl,#fprs,#topstuff .spell,#oFNiHe')]
      .filter(node => !node.contains(root) && !node.closest('#rhs,dialog,[role="dialog"]')));
  }
  function googleCards(root, special = []) {
    const results = [];
    for (const heading of root.querySelectorAll('h3')) {
      if (!hasHttpLink(heading) || heading.closest(AI_SELECTOR) || special.some(node => node.contains(heading))) continue;
      let node = heading.parentElement;
      let candidate = null;
      let depth = 0;
      while (node && node !== root && depth++ < 12) {
        if (special.some(module => node.contains(module))) break;
        if (node.matches(GOOGLE_RESULT) && !candidate) candidate = node;
        if (node.matches('.MjjYud') && node.querySelectorAll('h3').length === 1) {
          candidate = node;
          break;
        }
        if (node.parentElement === root) {
          if (!candidate && node.querySelectorAll('h3').length === 1) candidate = node;
          break;
        }
        node = node.parentElement;
      }
      if (candidate && !candidate.closest('[role="dialog"], [role="navigation"]')) results.push(candidate);
    }
    // Keep an entire AI block as one special card, including its interactive controls.
    for (const node of root.children) {
      if (!IGNORE.has(node.tagName) && !special.some(module => node.contains(module)) && isAI(node) && !results.some(result => node.contains(result))) results.push(node);
    }
    return pruneNested(results);
  }
  function findExtraAI(scope, root, cards) {
    if (!scope) return [];
    const found = [];
    for (const node of scope.querySelectorAll(AI_SELECTOR)) {
      if (root.contains(node) || node.contains(root) || node.closest('dialog, [role="dialog"]')) continue;
      // Select the complete AI-only branch below its shared ancestor with results.
      // The body, clipping region, gradient and expand control must stay together.
      let wrapper = node;
      while (wrapper.parentElement && wrapper.parentElement !== scope) {
        const parent = wrapper.parentElement;
        if (parent.contains(root) || parent.matches(STRUCTURAL) || cards.some(card => parent.contains(card))) break;
        wrapper = parent;
      }
      if (!wrapper.contains(root)) found.push(wrapper);
    }
    return pruneNested(found);
  }
  function baiduAuxiliary(doc, root, cards) {
    const blocks = new Set();
    const contents = new Set();
    for (const node of doc.querySelectorAll('#rs, #rs_new, #page, [tpl="app/rs"], [tpl="app/page"]')) {
      if (node.contains(root) || cards.some(card => card.contains(node) || node.contains(card))) continue;
      const wrapper = node.closest('[tpl="app/rs"], [tpl="app/page"]') || node;
      if (wrapper.contains(root) || cards.some(card => wrapper.contains(card))) continue;
      blocks.add(wrapper);
      if (node !== wrapper) contents.add(node);
    }
    return { blocks: [...blocks], contents: [...contents] };
  }
  function resultHeading(card) {
    return [...card.querySelectorAll('h3, h2')].find(hasHttpLink) || card.querySelector('h3, h2');
  }
  function isLayoutPlaceholder(node) {
    if (IGNORE.has(node.tagName) || node.hidden) return true;
    if (node.querySelector('h1,h2,h3,[role="heading"],article,section')) return false;
    const copy = node.cloneNode(true);
    copy.querySelectorAll('script,style,link,template,noscript').forEach(child => child.remove());
    return !copy.textContent.trim() && !copy.querySelector('a[href],button,[role="button"],input:not([type="hidden"]),textarea,select,img,svg,video,canvas,iframe,[aria-label]');
  }
  function featureModules(engine, scope, root, cards, extras) {
    if (engine !== 'google' || !scope) return [];
    const found = [];
    const imageHeadings=[...scope.querySelectorAll('h2,h3,[role="heading"]')].filter(n=>/^(?:图片|Images|Image results)$/i.test(n.textContent.trim()));
    // Entity headings and their visual digest can be separate sibling branches.
    const seeds=[...imageHeadings,...scope.querySelectorAll('.kp-wholepage-osrp [data-attrid="title"],[data-attrid^="VisualDigest"]')];
    for (const seed of seeds) {
      if (seed.closest('#rhs,dialog,[role="dialog"]') || [...cards,...extras].some(card=>card.contains(seed))) continue;
      let node=seed;
      while(node.parentElement && node.parentElement!==scope && node.parentElement!==root) {
        const parent=node.parentElement;
        if(parent.contains(root)||parent.matches(STRUCTURAL)||[...cards,...extras].some(card=>parent.contains(card))) break;
        node=parent;
      }
      if(node!==seed) found.push(node);
    }
    return pruneNested(found);
  }
  function videoParts(modules) {
    return modules.map(card => {
      const headings = [...card.querySelectorAll('h3,[role="heading"][aria-level="3"]')].filter(node => !VIDEO_HEADING.test(node.textContent.trim()));
      const rows = new Set(), frames = new Set(), textFrames = new Set();
      for (const heading of headings) {
        let row = heading;
        while (row.parentElement && row.parentElement !== card && !row.querySelector('img,video')) {
          const parent = row.parentElement;
          if (headings.filter(other => parent.contains(other)).length > 1) break;
          row = parent;
        }
        if (row.querySelector('img,video')) {
          while (row.parentElement && row.parentElement !== card) {
            const parent = row.parentElement;
            if (headings.filter(other => parent.contains(other)).length > 1 || moduleHeadings(parent).some(node => VIDEO_HEADING.test(node.textContent.trim()))) break;
            row = parent;
          }
          rows.add(row);
        }
      }
      for (const row of rows) for (let node=row.parentElement;node&&node!==card;node=node.parentElement) frames.add(node);
      for (const heading of headings) {
        const row = [...rows].find(node => node.contains(heading));
        for (let node=heading.parentElement;node&&row&&node!==row;node=node.parentElement) textFrames.add(node);
      }
      const controls = pruneNested([...card.querySelectorAll('a,button,[role="button"]')].filter(node => /^(?:查看全部|查看所有|View all|See all)(?:\s*[›»>])?$/i.test(node.textContent.trim())));
      return {card, rows:[...rows], frames:[...frames], textFrames:[...textFrames], headings, controls};
    });
  }
  function translationModules(engine, scope, root, cards) {
    if (!scope) return [];
    const seeds = [...scope.querySelectorAll(engine === 'google' ? '#tw-container' : '[tpl="fy_sg_translation_san"], [tpl^="fy_"][tpl*="translation"]')];
    return pruneNested(seeds.map(seed => {
      let node = cards.find(card => card.contains(seed)) || seed;
      while (node.parentElement && node.parentElement !== scope && node.parentElement !== root) {
        const parent = node.parentElement;
        if (parent.matches(STRUCTURAL) || parent.contains(root) || cards.some(card => card !== node && !node.contains(card) && parent.contains(card))) break;
        node = parent;
      }
      return node;
    }));
  }
  function relatedModules(engine, scope, root) {
    if (!scope) return [];
    if (engine === 'baidu') return pruneNested([...scope.querySelectorAll('#rs, #rs_new, [tpl="recommend_list"], [tpl="recommend_list_san"], [tpl="app/rs"]')]
      .filter(n => !n.closest('#content_right') && !n.contains(root)).map(n => n.closest('[tpl="app/rs"]') || n));
    const found = [];
    for (const heading of scope.querySelectorAll('h2,h3,[role="heading"]')) {
      if (!/^(?:用户还搜索了|相关搜索|People also search for|Related searches)$/i.test(heading.textContent.trim()) || heading.closest('#rhs,dialog,[role="dialog"]')) continue;
      let node = heading.parentElement;
      while (node && node !== scope && node !== root && !node.contains(root)) {
        if (node.querySelectorAll('a[href*="/search?"]').length >= 2) { found.push(node); break; }
        node = node.parentElement;
      }
    }
    return pruneNested(found);
  }
  function relatedParts(modules) {
    return modules.map(card => {
      const links = [...card.querySelectorAll('a[href]')].filter(a => {
        if (!a.textContent.trim()) return false;
        try { const u = new URL(a.href); return /(?:^|\.)(?:baidu\.com|google\.[a-z.]+)$/.test(u.hostname) && (u.searchParams.has('q') || u.searchParams.has('wd') || u.searchParams.has('word')); } catch { return false; }
      });
      if (links.length < 2) return { card, links: [], list: null, frames: [] };
      let list = links[0].parentElement;
      while (list !== card && !links.every(a => list.contains(a))) list = list.parentElement;
      const frames = new Set();
      for (const link of links) for (let n = link.parentElement; n && n !== list; n = n.parentElement) frames.add(n);
      const shells = new Set();
      for (let n = list.parentElement; n && n !== card; n = n.parentElement) shells.add(n);
      return { card, links, list, frames: [...frames], shells: [...shells] };
    });
  }
  function isPreviewImage(img) {
    return img.hasAttribute('data-sce-preview-image') ||
      (img.style.position === 'absolute' && parseFloat(img.style.marginInlineStart) < 0 && img.closest('a') && !img.closest('a').querySelector('h3') && !img.closest('a').textContent.trim());
  }
  function visiblePhoto(img) {
    if (img.closest('g-scrolling-carousel,[role="listbox"],[hidden]') || img.complete && !img.naturalWidth) return false;
    const r = img.getBoundingClientRect();
    if (r.width >= 60 && r.height >= 40) return true;
    // Baidu paints some photos as backgrounds and hides the matching decoded img.
    const shell = img.closest('.cos-image');
    const paint = shell?.querySelector('.cos-image-background');
    if (!paint || !img.complete || !img.naturalWidth || getComputedStyle(paint).backgroundImage === 'none') return false;
    const box = paint.getBoundingClientRect();
    return box.width >= 60 && box.height >= 40 && getComputedStyle(shell).visibility !== 'hidden';
  }
  function mediaParts(cards, ai) {
    const layouts = [], suppressedPreviews = new Set(), suppressedBadges = new Set();
    for (const card of cards) {
      if (ai.has(card)) continue;
      const title = resultHeading(card);
      if (!title) continue;
      const images = [...card.querySelectorAll('img')];
      const previews = images.filter(isPreviewImage);
      const native = images.filter(img => !isPreviewImage(img) && visiblePhoto(img));
      const suppressOrphanBadges = media => {
        if (native.length) return;
        for (const node of card.querySelectorAll('span,div')) {
          if (node.children.length || !/^\d{1,2}:\d{2}(?::\d{2})?$/.test(node.textContent.trim()) || media?.contains(node)) continue;
          const parent = node.parentElement;
          const absolute = getComputedStyle(node).position === 'absolute' ? node : getComputedStyle(parent).position === 'absolute' && /^\d{1,2}:\d{2}(?::\d{2})?$/.test(parent.textContent.trim()) ? parent : null;
          if (absolute && !absolute.querySelector('img')) suppressedBadges.add(absolute);
        }
      };
      // Keep the provider's content image when present; an injected page preview is redundant.
      for (const img of previews) if (native.length || img.complete && !img.naturalWidth) suppressedPreviews.add(img.closest('a') || img);
      const preview = previews.find(img => (!img.complete || img.naturalWidth > 0) && (visiblePhoto(img) || img.closest('[data-sce-suppressed-preview]')));
      if (native.length > 1) continue; // Preserve native galleries and grouped news as complete modules.
      const image = native[0] || preview;
      if (!image) { suppressOrphanBadges(null); continue; }
      let media = image.closest('.c-span3,.cos-col-3,[class*="left-image_"]') || image.closest('a') || image.parentElement;
      if (!media || !card.contains(media) || media.contains(title)) continue;
      // Include the image's time/play badge even when it is a sibling of the image link.
      for (let parent = media.parentElement; parent && parent !== card && !parent.contains(title); parent = media.parentElement) {
        const copy = parent.textContent.trim();
        if (parent.querySelectorAll('img').length !== 1 || copy && !/^(?:\d{1,2}:\d{2}(?::\d{2})?|播放|视频)$/.test(copy)) break;
        media = parent;
      }
      const frames = new Set();
      let safe = true;
      for (let n = media.parentElement; n && n !== card; n = n.parentElement) {
        if (!['DIV','SECTION','ARTICLE','SPAN'].includes(n.tagName) || [...n.childNodes].some(c => c.nodeType === 3 && c.textContent.trim())) { safe = false; break; }
        frames.add(n);
      }
      if (!safe) { suppressOrphanBadges(null); continue; }
      suppressOrphanBadges(media);
      const items = [...new Set([card,...frames].flatMap(n => [...n.children]))].filter(n => n !== media && !frames.has(n) && !IGNORE.has(n.tagName) && !n.matches('.bNg8Rb,[aria-hidden="true"]'));
      const imageFrames = [];
      for (let n = image.parentElement; n && n !== media; n = n.parentElement) imageFrames.push(n);
      const imageLayers = [...(image.closest('.cos-image')?.querySelectorAll('.cos-image-background') || [])];
      layouts.push({ card, media, image, frames: [...frames], items, imageFrames, imageLayers, title });
    }
    return { layouts, suppressedPreviews, suppressedBadges };
  }
  function expandedContent(engine, cards, ai) {
    const copy = new Set(), frames = new Set(), galleries = [];
    for (const card of cards) {
      if (ai.has(card) || card.querySelector('textarea,#tw-container')) continue;
      for (const node of card.querySelectorAll('p,div,span,a')) {
        if (node.closest('[hidden],[aria-hidden="true"],dialog,[role="dialog"],[role="listbox"]') || node.textContent.trim().length < 24) continue;
        const css = getComputedStyle(node);
        if (!(parseInt(css.webkitLineClamp) > 0 || css.textOverflow === 'ellipsis' || node.hasAttribute('data-sce-expanded-copy'))) continue;
        copy.add(node);
        // Only text-only wrappers may lose their fixed width/height; keep media and widgets intact.
        for (let n = node.parentElement; n && n !== card && !n.querySelector('img,video,iframe,textarea,input,button,[role="button"],h2,h3'); n = n.parentElement) frames.add(n);
      }
      if (engine !== 'baidu') continue;
      const groups = pruneNested([...card.querySelectorAll('.cosc-image-group,[class*="image-group_"]')].filter(n => !n.closest('.cos-swiper,g-scrolling-carousel') && n.querySelectorAll('img').length > 1));
      for (const group of groups) {
        const links = [...group.querySelectorAll('a[href]')].filter(n => n.querySelector('img') && !n.querySelector('h2,h3') && !n.closest('[hidden],[aria-hidden="true"]'));
        const items = pruneNested(links);
        if (items.length < 2) continue;
        const shells = new Set();
        for (const item of items) for (let n = item.parentElement; n && n !== group; n = n.parentElement) shells.add(n);
        const outer = [];
        for (let n=group.parentElement;n&&n!==card&&!n.querySelector('h2,h3,button,input,textarea');n=n.parentElement) {
          const text = n.textContent.trim();
          if (text && !/^[^\w\u4e00-\u9fff]*\d+$/.test(text)) break;
          outer.push(n);
        }
        galleries.push({ group, items, shells:[...shells], outer });
      }
    }
    return { copy, frames, galleries };
  }
  function sourceParts(engine, cards, ai) {
    const footers = new Set(), frames = new Set();
    if (engine !== 'baidu') return { footers, frames };
    for (const card of cards) {
      if (ai.has(card)) continue;
      const seeds = pruneNested([...card.querySelectorAll('.cosc-card-footer,.c-showurl,[class*="source-pc_"],[class*="pc-source_"],.c-row[class*="source_"]')]);
      for (const footer of seeds) {
        footers.add(footer);
        for (let n = footer.parentElement; n && n !== card; n = n.parentElement) if (n.matches('.c-span9,.c-span10,.cos-col-9,[class*="content-col_"],[class*="main-info_"],[class*="content-space-between_"]')) frames.add(n);
      }
    }
    return { footers, frames };
  }
  function headerParts(engine, doc) {
    const modernSearch = engine === 'baidu' ? doc.querySelector('#main-wrapper:has(#chat-input-main)') : null;
    const form = modernSearch || doc.querySelector(engine === 'google' ? '#tsf' : '#form');
    const nav = engine === 'google' ? (doc.querySelector('[role="navigation"]:has(a[href*="udm=2"])') || doc.querySelector('#hdtb')) : doc.querySelector('#s_tab');
    const bar = engine === 'google' ? form?.querySelector('.A8SBwf') : modernSearch?.querySelector('#chat-input-main') || form;
    const searchBox = engine === 'google' ? form?.querySelector('.RNNXgb') : form?.querySelector('.s_ipt_wr');
    const logo = engine === 'google' ? form?.querySelector('.logo') : doc.querySelector('#head #result_logo, #head .s_logo, #head .s_index_logo');
    const formFrames = [];
    if (engine === 'google' && form && bar) {
      for (let n=bar.parentElement;n&&n!==form;n=n.parentElement) formFrames.push(n);
    } else if (engine === 'baidu' && form) {
      for (let n=form.parentElement;n&&n.id!=='head'&&n.tagName!=='BODY';n=n.parentElement) formFrames.push(n);
    }
    if (modernSearch && bar) for(let n=bar.parentElement;n&&n!==form;n=n.parentElement) formFrames.push(n);
    const navFrames = [];
    if (nav) {
      let node=nav;
      for (let depth=0;depth<6;depth++) {
        const children=[...node.children].filter(n=>!IGNORE.has(n.tagName));
        if (children.length!==1) break;
        node=children[0];navFrames.push(node);
      }
    }
    const controls=engine==='baidu'?[...doc.querySelectorAll('#head #u,#head #u1')]:[];
    return { controls, outer:doc.querySelector(engine==='google'?'#searchform':'#head'), form, modernSearch: Boolean(modernSearch), formHost: engine==='google'?form?.parentElement:null, bar, searchBox, logo, formFrames, nav, navFrames };
  }
  function identify(engine, doc = document) {
    const root = engine === 'baidu' ? doc.querySelector('#content_left') : doc.querySelector('#rso, [data-micp-id="rso"]');
    if (!root) return null;
    const stage = engine === 'baidu' ? doc.querySelector('#container') : doc.querySelector('#rcnt');
    const scope = stage || root.parentElement;
    const semanticAI = engine === 'google' ? googleSemanticModules(scope, root, 'ai') : [];
    const videos = engine === 'google' ? googleSemanticModules(scope, root, 'video') : [];
    const notices = engine === 'google' ? googleNotices(scope, root) : [];
    let cards = engine === 'baidu' ? baiduCards(root) : googleCards(root, [...semanticAI, ...videos]);
    cards.push(...semanticAI.filter(node => root.contains(node)));
    const products = engine === 'baidu' ? cards.filter(n=>n.matches('[tpl="sp_purc_pc"]')) : [];
    const translations = translationModules(engine, scope, root, cards);
    const related = relatedModules(engine, scope, root);
    cards = cards.filter(card => ![...translations,...related].some(node => node.contains(card)));
    const sidebars = (engine === 'baidu' ? [...doc.querySelectorAll('#content_right')] : [...doc.querySelectorAll('#rhs')])
      .filter(node => !node.contains(root) && !cards.some(card => node === card || node.contains(card)));
    const lanes = engine === 'google' ? [doc.querySelector('#center_col'), doc.querySelector('#search')].filter(node => node && node.contains(root)) : [];
    const extras = pruneNested([...findExtraAI(scope, root, cards), ...semanticAI.filter(node => !root.contains(node))]);
    const features = pruneNested([...featureModules(engine, scope, root, cards, extras), ...translations, ...related, ...products, ...videos]);
    const ai = new Set([...cards.filter(isAI), ...extras, ...semanticAI]);
    const videoLayouts = videoParts(videos);
    const translationFrames = new Set();
    for (const translation of translations) {
      const seed = translation.querySelector(engine === 'google' ? '#tw-container' : '.cosc-card-content') || translation;
      for (let n = seed; n && n !== translation; n = n.parentElement) translationFrames.add(n);
    }
    const featureFrames = new Set();
    for(const feature of features) for(const carousel of feature.querySelectorAll('g-scrolling-carousel')) for(let n=carousel;n&&n!==feature;n=n.parentElement) featureFrames.add(n);
    for(const feature of features) for(const heading of feature.querySelectorAll('h2,h3,[role="heading"]')) if(/^(?:图片|Images|Image results)$/i.test(heading.textContent.trim())) for(let n=heading.parentElement;n&&n!==feature;n=n.parentElement) featureFrames.add(n);
    const entities=features.filter(n=>n.querySelector('[data-attrid^="VisualDigest"],.kp-wholepage-osrp [data-attrid="title"]'));
    const entityFrames=new Set();
    for(const entity of entities) for(const seed of entity.querySelectorAll('[data-attrid^="VisualDigest"],[data-attrid="title"]')) for(let n=seed;n&&n!==entity;n=n.parentElement) entityFrames.add(n);
    const entityGrids=entities.flatMap(n=>[...n.querySelectorAll('.WJXODe')]);
    const entityShells=new Set();
    for(const entity of entities) {
      const grids=entityGrids.filter(n=>entity.contains(n));
      if(grids.length) for(const grid of grids) for(let n=grid.parentElement;n&&n!==entity;n=n.parentElement) entityShells.add(n);
      else for(const n of entityFrames) if(entity.contains(n)) entityShells.add(n);
    }
    const aiFlows=new Set();
    const aiControls=new Set();
    if(engine==='google') for(const card of ai) {
      // Release narrative column widths without changing Google's collapsed height or clipping.
      for (const body of card.querySelectorAll('p,ul,ol,div')) {
        if (body.closest('g-scrolling-carousel,[role="listbox"],'+GOOGLE_RESULT) || body.closest('button,[role="button"]')) continue;
        const narrative = body.matches('p,ul,ol') || body.textContent.trim().length >= 80 && !body.querySelector('div,section,article,h1,h2,h3,img,button,[role="button"]');
        if (narrative) for (let n=body;n&&n!==card;n=n.parentElement) aiFlows.add(n);
      }
      for (const heading of moduleHeadings(card).filter(n => AI_HEADING.test(n.textContent.trim()))) for (let n=heading.parentElement;n&&n!==card;n=n.parentElement) aiFlows.add(n);
      for(const body of card.querySelectorAll('#m-x-content,.mZJni')) for(let n=body;n&&n!==card;n=n.parentElement) aiFlows.add(n);
      card.querySelectorAll('.RDmXvc').forEach(n=>aiFlows.add(n));
      for (const control of card.querySelectorAll('button,[role="button"]')) {
        const label = control.getAttribute('aria-label') || control.textContent.trim();
        if (AI_CONTROL.test(label)) {
          aiControls.add(control);
          for (let n=control;n&&n!==card;n=n.parentElement) aiFlows.add(n);
        }
      }
      for (const carousel of card.querySelectorAll('g-scrolling-carousel')) for (let n=carousel;n&&n!==card;n=n.parentElement) aiFlows.add(n);
    }
    const pageTools = engine === 'baidu' ? [...doc.querySelectorAll('[class*="right-aside-qrcode-accessibility_"]')] : [];
    const header = headerParts(engine, doc);
    const bodies = cards.filter(card=>!ai.has(card)).flatMap(card=>[...card.querySelectorAll(engine==='google'?GOOGLE_RESULT:'.sc-cover-card')]);
    const previews = engine === 'google' ? cards.filter(card=>!ai.has(card)).flatMap(card=>[...card.querySelectorAll('img[style]')].filter(img=>parseFloat(img.style.marginInlineStart)<0 && img.style.position==='absolute' && img.closest('a') && !img.closest('a').querySelector('h3') && !img.closest('a').textContent.trim())) : [];
    const auxiliary = engine === 'baidu' ? baiduAuxiliary(doc, root, cards) : { blocks: [], contents: [] };
    auxiliary.blocks = auxiliary.blocks.filter(n => !related.includes(n));
    auxiliary.contents = auxiliary.contents.filter(n => !related.some(card => card.contains(n)));
    const relatedLayouts = relatedParts(related);
    // Semantic overview containers may contain reference cards with ordinary h3 titles.
    const newsCards = engine === 'baidu' ? cards.filter(card => card.matches('[tpl="rel_base_realtime"]')) : [];
    const newsRows = newsCards.flatMap(card =>
      [...card.querySelectorAll('.cos-row')].filter(row => row.querySelectorAll('h3').length === 1 && hasHttpLink(row.querySelector('h3'))));
    // A news group owns several entries even when only one of them has a photo.
    // Lay out each entry; applying the same image grid to its ancestor collapses the text column.
    const { layouts: mediaLayouts, suppressedPreviews, suppressedBadges } = mediaParts([...cards.filter(card => !newsCards.includes(card)), ...newsRows], ai);
    const sources = sourceParts(engine, cards, ai);
    const expanded = expandedContent(engine, cards, ai);
    const frames = new Set();
    for (const item of [root, ...notices, ...extras, ...features.filter(node=>!root.contains(node)), ...auxiliary.blocks.filter(node => !root.contains(node))]) {
      let parent = item.parentElement;
      while (parent && parent !== doc.documentElement) {
        if (parent !== root && !cards.includes(parent) && !extras.includes(parent) && !features.includes(parent) && !auxiliary.blocks.includes(parent)) frames.add(parent);
        parent = parent.parentElement;
      }
    }
    return { root, stage, scope, cards, sidebars, lanes, extras, ai, notices, videos, videoLayouts, frames, auxiliary, features, products, translations, translationFrames, related, relatedLayouts, newsRows, mediaLayouts, suppressedPreviews, suppressedBadges, sources, expanded, featureFrames, entities, entityFrames, entityGrids, entityShells, aiFlows, aiControls, pageTools, header, bodies, previews };
  }
  function layoutGroups(root, cards) {
    const groups = new Set();
    const full = new Set();
    const placeholders = new Set();
    for (const card of cards) {
      let parent = card.parentElement;
      while (parent && parent !== root) {
        groups.add(parent);
        parent = parent.parentElement;
      }
    }
    for (const parent of [root, ...groups]) {
      for (const child of parent.children) {
        if (!IGNORE.has(child.tagName) && !groups.has(child) && !cards.includes(child)) {
          if (isLayoutPlaceholder(child)) placeholders.add(child); else full.add(child);
        }
      }
    }
    return { groups, full, placeholders };
  }
  function wideCards(root, cards, groups, full, ai, hideAI) {
    const result = new Set();
    let run = [];
    const finish = () => {
      if (run.length % 2) result.add(run[run.length - 1]);
      run = [];
    };
    function visit(parent) {
      for (const child of parent.children) {
        if (IGNORE.has(child.tagName) || child.hidden || isLayoutPlaceholder(child) || (hideAI && ai.has(child))) continue;
        if (groups.has(child)) visit(child);
        else if (cards.includes(child) && !ai.has(child) && !full.has(child)) run.push(child);
        else finish();
      }
    }
    visit(root); finish();
    return result;
  }
  globalThis.SearchCardsAdapters = Object.freeze({ identify, layoutGroups, wideCards, isAI, isElement, resultHeading, isLayoutPlaceholder });
})();
