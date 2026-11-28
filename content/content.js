(() => {
  'use strict';
  const S = globalThis.SearchCardsSettings;
  const A = globalThis.SearchCardsAdapters;
  const STYLE_ID = 'search-cards-local-variables';
  globalThis.__searchCardsController?.destroy();
  let settings = S.defaults();
  let marks = new Map();
  let inlineStyles = new Map();
  let ruleMarks = new Map();
  let ruleCounter = 0;
  let variableCSS = '';
  const ruleIDs = new WeakMap();
  const VERSION = chrome.runtime.getManifest().version;
  let snapshot = null;
  let timer = null;
  let styleNode = null;
  let backTopHost = null;
  let backTopFrame = null;
  let lastURL = '';
  let destroyed = false;
  let paintedCards = new Set();
  let suspendedRoot = null;
  let suspendedURL = '';
  const transparentFrames = new WeakSet();
  let status = { active: false, engine: S.engineFromUrl(location.href), count: 0 };
  const observer = new MutationObserver(records => {
    const relevant = records.filter(record => {
      if (record.target === backTopHost) return false;
      if (styleNode && (record.target === styleNode || record.target.parentElement === styleNode)) return false;
      if (record.type === 'childList' && [...record.addedNodes, ...record.removedNodes].length &&
        [...record.addedNodes, ...record.removedNodes].every(node => node === styleNode || node === backTopHost)) return false;
      if (record.type === 'attributes' && record.attributeName === 'style') {
        const owned = inlineStyles.get(record.target);
        if (owned && record.target.getAttribute('style') === owned.appliedStyleText) return false;
      }
      return true;
    });
    if (!relevant.length) return;
    const stylesheetChanged = relevant.some(record => record.target.nodeName === 'STYLE' || record.target.parentElement?.nodeName === 'STYLE' ||
      [...record.addedNodes].some(node => node.nodeType === 1 && node.matches('style, link[rel="stylesheet"]')));
    if (stylesheetChanged || location.href !== lastURL || !snapshot?.root.isConnected || relevant.some(record =>
      snapshot.frames.has(record.target) || snapshot.header.outer?.contains(record.target) || snapshot.header.nav?.contains(record.target) || snapshot.scope?.contains(record.target) || snapshot.root.contains(record.target))) schedule();
  });
  function observe() {
    observer.observe(document, { childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ['class', 'id', 'href', 'role', 'data-attrid', 'style', 'hidden', 'src', 'srcset'] });
  }
  function schedule() {
    if (!destroyed && timer === null) timer = setTimeout(() => { timer = null; refresh(); }, 100);
  }
  function mark(next, node, name, value = '') {
    if (!node) return;
    let attributes = next.get(node);
    if (!attributes) { attributes = new Map(); next.set(node, attributes); }
    attributes.set(`data-sce-${name}`, String(value));
  }
  function reconcile(next) {
    // Every attribute remembers its previous value so disabling is reversible.
    for (const [node, attributes] of marks) {
      for (const [name, entry] of attributes) {
        if (!next.get(node)?.has(name)) {
          if (entry.previous === null) node.removeAttribute(name);
          else node.setAttribute(name, entry.previous);
        }
      }
    }
    const applied = new Map();
    for (const [node, attributes] of next) {
      const entries = new Map();
      for (const [name, value] of attributes) {
        const oldEntry = marks.get(node)?.get(name);
        const previous = oldEntry ? oldEntry.previous : node.getAttribute(name);
        if (node.getAttribute(name) !== value) node.setAttribute(name, value);
        entries.set(name, { previous });
      }
      applied.set(node, entries);
    }
    marks = applied;
  }
  function applyInlineStyles(next) {
    for (const [node, state] of inlineStyles) {
      for (const [name, entry] of state.properties) {
        if (next.get(node)?.has(name)) continue;
        // Do not undo an independent host change made after our last application.
        if (node.style.getPropertyValue(name) === entry.appliedValue && node.style.getPropertyPriority(name) === 'important') {
          if (entry.previousValue) node.style.setProperty(name, entry.previousValue, entry.previousPriority);
          else node.style.removeProperty(name);
        }
      }
      if (!next.has(node) && !state.hadAttribute && !node.style.length) node.removeAttribute('style');
    }
    const applied = new Map();
    for (const [node, properties] of next) {
      const old = inlineStyles.get(node);
      const state = { hadAttribute: old ? old.hadAttribute : node.hasAttribute('style'), properties: new Map() };
      for (const [name, value] of properties) {
        const entry = old?.properties.get(name);
        const currentValue = node.style.getPropertyValue(name);
        const currentPriority = node.style.getPropertyPriority(name);
        const unchanged = entry && currentValue === entry.appliedValue && currentPriority === 'important';
        const previousValue = unchanged ? entry.previousValue : currentValue;
        const previousPriority = unchanged ? entry.previousPriority : currentPriority;
        if (!(unchanged && entry.requestedValue === value) && (currentValue !== value || currentPriority !== 'important')) node.style.setProperty(name, value, 'important');
        state.properties.set(name, { previousValue, previousPriority, requestedValue: value, appliedValue: node.style.getPropertyValue(name) });
      }
      state.appliedStyleText = node.getAttribute('style');
      applied.set(node, state);
    }
    inlineStyles = applied;
  }
  function reconcileStyles(next) {
    // Keep card styling out of result style attributes. Some page/filter scripts
    // classify inline-styled results as removable content.
    for (const [node, previous] of ruleMarks) {
      if (!next.has(node)) {
        if (previous === null) node.removeAttribute('data-sce-rule');
        else node.setAttribute('data-sce-rule', previous);
      }
    }
    const marked = new Map();
    const inline = new Map();
    const rules = [];
    const selector = 'html[data-sce-active="true"]' + ':not(#search-cards-native-layout)'.repeat(8);
    for (const [node, properties] of next) {
      if (!ruleIDs.has(node)) ruleIDs.set(node, String(++ruleCounter));
      const id = ruleIDs.get(node);
      marked.set(node, ruleMarks.has(node) ? ruleMarks.get(node) : node.getAttribute('data-sce-rule'));
      if (node.getAttribute('data-sce-rule') !== id) node.setAttribute('data-sce-rule', id);
      rules.push(selector + ' [data-sce-rule="' + id + '"]{' + [...properties].map(([name,value]) => name + ':' + value + '!important').join(';') + '}');
      // Only structural nodes with existing inline !important declarations need
      // an inline override. Ordinary result nodes are never written here.
      if (snapshot && !snapshot.cards.some(card=>card===node||card.contains(node)) && !snapshot.extras.some(card=>card===node||card.contains(node)) && !snapshot.features.some(card=>card===node||card.contains(node))) {
        const overrides = new Map();
        for (const [name, value] of properties) {
          const names = name === 'padding' ? ['padding-top','padding-right','padding-bottom','padding-left'] :
            name === 'overflow' ? ['overflow-x','overflow-y'] : [name];
          for (const property of names) {
            if (inlineStyles.get(node)?.properties.has(property) || node.style.getPropertyPriority(property) === 'important') overrides.set(property, value);
          }
        }
        if (overrides.size) inline.set(node, overrides);
      }
    }
    ruleMarks = marked;
    applyInlineStyles(inline);
    if (styleNode) {
      const css = variableCSS + '\n' + rules.join('\n');
      if (styleNode.textContent !== css) styleNode.textContent = css;
    }
  }
  function sidebarMetrics(found, s) {
    const show = !s.hideSidebar && innerWidth >= 1000 && found.sidebars.length > 0;
    const widths = found.sidebars.map(node => {
      const css = getComputedStyle(node);
      const pixels = name => parseFloat(css.getPropertyValue(name)) || 0;
      const content = parseFloat(css.width);
      const outer = css.boxSizing === 'border-box' ? content : content + pixels('padding-left') + pixels('padding-right') + pixels('border-left-width') + pixels('border-right-width');
      return Math.min(360, Math.max(220, Number.isFinite(outer) && outer > 0 ? outer : 280));
    });
    return { show, widths, reserve: show ? Math.max(...widths) + 24 : 0 };
  }
  function applyLayout(found, s, sidebars) {
    const next = new Map();
    const set = (node, properties) => {
      if (!node) return;
      const values = next.get(node) || new Map();
      for (const [name, value] of Object.entries(properties)) values.set(name, value);
      next.set(node, values);
    };
    const double = s.layout === 'double' && innerWidth >= 1000;
    {
      for (const frame of found.frames) set(frame, {
        'display': transparentFrames.has(frame) ? 'contents' : 'block', 'box-sizing': 'border-box', 'width': '100%', 'max-width': 'none', 'min-width': '0',
        'height': 'auto', 'max-height': 'none', 'overflow': 'visible',
        'margin-left': '0', 'margin-right': '0', 'padding-left': '0', 'padding-right': '0',
        'float': 'none', 'left': 'auto', 'right': 'auto'
      });
      set(found.stage, { 'padding-left': innerWidth <= 700 ? '12px' : '24px', 'padding-right': innerWidth <= 700 ? '12px' : '24px' });
    }
    if (status.engine === 'google') set(found.stage, { 'padding-top': '32px' });
    set(found.root, {
      'box-sizing': 'border-box', 'width': s.hideSidebar ? 'min(var(--sce-width), 100%)' : 'min(var(--sce-width), var(--sce-available-width, 100%), 100%)',
      'max-width': '100%', 'min-width': '0', 'padding': '0', 'float': 'none', 'position': 'relative', 'left': 'auto', 'right': 'auto',
      'height': 'auto', 'min-height': '0', 'max-height': 'none', 'overflow': 'visible',
      'margin-top': status.engine === 'google' ? '0' : '24px', 'margin-bottom': '24px',
      'display': double ? 'grid' : 'block', 'grid-template-columns': double ? 'repeat(2, minmax(0, 1fr))' : 'none',
      'grid-auto-flow': 'row', 'grid-auto-rows': 'auto', 'gap': double ? 'var(--sce-gap)' : '0', 'align-items': 'stretch'
    });
    set(found.root, { 'margin-left': 'auto', 'margin-right': 'auto' });
    const { groups, placeholders } = A.layoutGroups(found.root, [...found.cards,...found.features.filter(node=>found.root.contains(node))]);
    for (const group of groups) set(group, { 'display': double ? 'contents' : 'block', 'width': '100%', 'max-width': '100%', 'min-width': '0', 'margin':'0', 'padding':'0', 'height':'auto', 'min-height':'0' });
    for (const node of placeholders) set(node, { 'display': 'none' });
    for (const body of [...found.bodies, ...found.featureFrames, ...found.translationFrames]) set(body, { 'box-sizing':'border-box','width':'100%','max-width':'100%','min-width':'0','height':'auto','min-height':'0','margin':'0','padding':'0',...(status.engine==='baidu'?{'border':'0','box-shadow':'none'}:{}) });
    for (const card of found.cards) for (const control of card.querySelectorAll('.cos-swiper-control-next,.cos-swiper-control-prev')) {
      const previous = control.classList.contains('cos-swiper-control-prev');
      set(control, { 'position':'absolute', 'left':previous?'4px':'auto', 'right':previous?'auto':'4px', 'top':'50%', 'bottom':'auto', 'transform':'translateY(-50%)', 'translate':'none', 'margin':'0', 'box-sizing':'border-box', 'width':'30px', 'height':'30px', 'max-width':'100%', 'background':'var(--sce-control)', 'color':'var(--sce-text)' });
    }
    if (status.engine === 'baidu') for (const card of found.cards) for (const title of card.querySelectorAll('[class*="general-thread-cont_"]')) {
      const row = title.parentElement;
      set(row, { 'display':'grid', 'grid-template-columns':'minmax(0,1fr) auto', 'gap':'12px', 'width':'100%', 'min-width':'0', 'max-width':'100%', 'height':'auto', 'min-height':'0', 'box-sizing':'border-box', 'align-items':'start' });
      set(title, { 'width':'auto', 'min-width':'0', 'max-width':'100%', 'float':'none', 'white-space':'normal', 'overflow-wrap':'anywhere', 'height':'auto' });
      for (const link of title.querySelectorAll('a')) set(link, { 'white-space':'normal', 'overflow-wrap':'anywhere' });
      for (const extra of row.children) if (extra !== title) {
        set(extra, { 'position':'relative', 'left':'auto', 'right':'auto', 'top':'auto', 'bottom':'auto', 'width':'auto', 'min-width':'0', 'max-width':'100%', 'float':'none', 'margin':'0' });
        for (const child of extra.children) set(child, { 'width':'auto', 'float':'none', 'min-width':'0', 'max-width':'100%' });
      }
    }
    for (const frame of found.sources.frames) set(frame, { 'display':'block', 'height':'auto', 'min-height':'0', 'max-height':'none', 'position':'relative', 'top':'auto', 'bottom':'auto', 'left':'auto', 'right':'auto', 'padding-bottom':'0' });
    for (const footer of found.sources.footers) {
      set(footer, { 'position':'relative', 'top':'auto', 'bottom':'auto', 'left':'auto', 'right':'auto', 'height':'auto', 'min-height':'0', 'max-height':'none', 'box-sizing':'border-box', 'max-width':'100%', 'margin-top':'8px', 'margin-bottom':'0', 'transform':'none', 'line-height':'1.5', 'color':'var(--sce-muted)' });
      for (const child of footer.querySelectorAll('.cosc-card-footer,.cosc-source')) set(child, { 'margin-top':'0', 'margin-bottom':'0', 'top':'auto', 'bottom':'auto', 'height':'auto', 'min-height':'0' });
    }
    for (const preview of [...found.suppressedPreviews,...found.suppressedBadges]) set(preview, { 'display':'none' });
    for(const node of [...found.entityFrames,...found.aiFlows]) set(node,{'box-sizing':'border-box','width':'100%','max-width':'100%','min-width':'0','margin-left':'0','margin-right':'0','padding-left':'0','padding-right':'0'});
    for (const card of found.ai) {
      for (const list of card.querySelectorAll('ul,ol')) set(list, { 'box-sizing':'border-box', 'padding-left':'24px', 'padding-right':'0', 'color':'var(--sce-text)', 'font-size':'var(--sce-font-size)', 'line-height':'1.7' });
      for (const copy of card.querySelectorAll('p,li,.mZJni')) set(copy, { 'color':'var(--sce-text)', 'font-size':'var(--sce-font-size)', 'line-height':'1.7' });
    }
    for(const shell of found.entityShells) set(shell,{'margin-top':'0','margin-bottom':'0','padding-top':'0','padding-bottom':'0','height':'auto','min-height':'0'});
    for(const grid of found.entityGrids) {
      set(grid,{'grid-template-columns':'repeat(8,minmax(0,1fr))'});
      for(const item of grid.children) set(item,{'min-width':'0','max-width':'100%'});
    }
    for(const feature of found.features) for(const heading of feature.querySelectorAll('h2,h3,[role="heading"]')) if(/^(?:图片|Images|Image results)$/i.test(heading.textContent.trim())) set(heading,{'margin':'0 0 12px','padding':'0','font-size':'var(--sce-title-size)','line-height':'1.5'});
    for (const card of [...found.cards, ...found.extras, ...found.features]) {
      const extra = found.extras.includes(card) || found.features.includes(card) && !found.root.contains(card);
      set(card, {
        'display': s.hideAI && found.ai.has(card) ? 'none' : 'flow-root', 'box-sizing': 'border-box',
        'width': extra ? 'min(var(--sce-width), var(--sce-available-width, 100%), 100%)' : '100%', 'max-width': '100%', 'min-width': '0',
        'height': 'auto', 'min-height': '0', 'max-height': 'none', 'align-self': 'stretch', 'float': 'none', 'overflow': found.features.includes(card) && !found.translations.includes(card) ? 'hidden' : 'visible',
        'margin-top': '0', 'margin-bottom': double && !extra ? '0' : 'var(--sce-gap)',
        'margin-left': extra ? 'auto' : '0', 'margin-right': extra ? 'auto' : '0',
        'padding': innerWidth <= 700 ? 'min(var(--sce-padding), 16px)' : 'var(--sce-padding)',
        'border': '1px solid var(--sce-border)', 'border-radius': 'var(--sce-radius)',
        'background': 'var(--sce-card-fill)', 'box-shadow': 'var(--sce-shadow)'
      });
      if (!extra) set(card, { 'grid-column': found.ai.has(card) || found.features.includes(card) || card.hasAttribute('data-sce-wide') ? '1 / -1' : 'auto' });
    }
    for (const tool of found.pageTools) set(tool, { 'display':'none' });
    for (const control of found.aiControls) {
      set(control, { 'box-sizing':'border-box','width':'100%','max-width':'100%','min-width':'0','margin':'0','min-height':'46px','position':'relative','z-index':'2','color':'var(--sce-text)','background':'var(--sce-control)','border':'1px solid var(--sce-border)','border-radius':'12px' });
      for (let n=control.parentElement;n&&n!==found.root&&!found.ai.has(n);n=n.parentElement) if (getComputedStyle(n).position==='absolute') set(n, { 'left':'0','right':'0','z-index':'3' });
    }
    found.sidebars.forEach((sidebar, index) => {
      if (!sidebars.show) set(sidebar, { 'display': 'none' });
      else set(sidebar, {
        'display': 'block', 'position': 'absolute', 'float': 'none', 'box-sizing': 'border-box',
        'width': sidebars.widths[index] + 'px', 'min-width': '0', 'max-width': 'none',
        'margin-left': '0', 'margin-right': '0', 'left': '0px', 'top': '0px', 'right': 'auto'
      });
    });
    for (const block of found.auxiliary.blocks) for (const inner of block.querySelectorAll('[class*="page-inner_"]')) {
      set(inner, { 'display':'flex', 'flex-wrap':'wrap', 'justify-content':'center', 'gap':'8px', 'box-sizing':'border-box', 'width':'100%', 'max-width':'100%', 'min-width':'0', 'padding':'0', 'margin':'0' });
      for (const child of inner.children) set(child, { 'margin':'0' });
    }
    // Apply the main layout first, then match auxiliary blocks to its actual width.
    // Baidu places related searches inside #container and pagination outside it.
    for (const node of found.auxiliary.contents) set(node, {
      'box-sizing': 'border-box', 'width': '100%', 'max-width': '100%', 'min-width': '0',
      'margin-left': '0', 'margin-right': '0', 'padding-left': '0', 'padding-right': '0', 'float': 'none'
    });
    for (const node of found.auxiliary.blocks) set(node, {
      'box-sizing': 'border-box', 'max-width': '100%', 'min-width': '0', 'float': 'none', 'clear': 'both',
      'padding-left': '0', 'padding-right': '0', 'margin-left': 'auto', 'margin-right': 'auto',
      'margin-top': 'var(--sce-gap)', 'margin-bottom': 'var(--sce-gap)', 'grid-column': '1 / -1',
      'position': 'relative', 'left': 'auto', 'right': 'auto'
    });
    if (status.engine === 'baidu') for (const controls of found.header.controls) {
      const account = controls.querySelector(':scope > #user, :scope > .username, :scope > .lb');
      const avatar = account?.querySelector('.s-top-img-wrapper, img');
      // Preserve the original account trigger and its dropdown; only collapse top-level text controls.
      for (const child of controls.children) if (child.matches('a,button') && child !== account) set(child, { 'display':'none' });
      if (account) {
        set(controls, { 'width': avatar ? '36px' : '48px', 'height':'36px', 'line-height':'36px', 'min-width':'0', 'padding':'0', 'position':'absolute', 'top':'14px', 'right':'16px', 'left':'auto', 'margin':'0' });
        set(account, { 'box-sizing':'border-box', 'display':'inline-flex', 'align-items':'center', 'justify-content':'center', 'width':avatar?'36px':'48px', 'height':'36px', 'margin':'0', 'padding':'0', ...(avatar?{'font-size':'0'}:{}) });
        if (avatar) {
          for (const label of account.querySelectorAll('.s-top-username')) set(label, { 'display':'none' });
          set(avatar, { 'display':'block', 'width':'32px', 'height':'32px', 'margin':'0', 'padding':'0' });
          for (const image of account.querySelectorAll('img')) set(image, { 'width':'32px', 'height':'32px', 'border-radius':'50%', 'display':'block' });
        }
      }
    }
    reconcileStyles(next);
    const resultBox = found.root.getBoundingClientRect();
    const resultWidth = resultBox.width + 'px';
    alignHeader(found, set, resultBox);
    for (const notice of found.notices) {
      set(notice, {
        'box-sizing':'border-box', 'display':'block', 'position':'relative', 'left':'auto', 'right':'auto',
        'width':found.root.contains(notice)?'100%':resultWidth, 'max-width':'100%', 'min-width':'0',
        'margin':'0 auto var(--sce-gap)', 'padding':'0', 'height':'auto', 'min-height':'0', 'float':'none', 'grid-column':'1 / -1',
        'font-size':'var(--sce-font-size)', 'line-height':'1.6', 'color':'var(--sce-text)'
      });
      // The area chooser has its own nested padding and a negative outer margin.
      // Keep its native dialogs and menus out of the layout normalization.
      const row = notice.id === 'oFNiHe' ? notice.querySelector('.vqkKIe') : null;
      if (!row) continue;
      for (let frame=row.parentElement;frame&&frame!==notice;frame=frame.parentElement) set(frame, {
        'box-sizing':'border-box', 'width':'100%', 'max-width':'100%', 'min-width':'0',
        'margin':'0', 'padding':'0', 'height':'auto', 'min-height':'0'
      });
      set(row, {
        'box-sizing':'border-box', 'display':'flex', 'flex-wrap':'wrap', 'align-items':'center',
        'column-gap':'6px', 'row-gap':'4px', 'width':'100%', 'min-width':'0', 'max-width':'100%',
        'margin':'0', 'padding':'0', 'height':'auto', 'min-height':'32px',
        'font-size':'min(var(--sce-font-size), 14px)', 'line-height':'1.5', 'color':'var(--sce-muted)'
      });
      const heading = row.querySelector('[role="heading"],h2,h3');
      set(heading, { 'min-width':'0', 'max-width':'100%', 'margin':'0', 'font-size':'inherit', 'line-height':'inherit', 'color':'var(--sce-text)', 'white-space':'normal', 'overflow-wrap':'anywhere' });
      for (const text of heading?.querySelectorAll('span,strong,b') || []) set(text, { 'color':'inherit', 'font-size':'inherit', 'white-space':'inherit' });
      for (const control of row.querySelectorAll('a.N5az4b')) {
        if (control.closest('dialog,[role="dialog"],[role="menu"]')) continue;
        set(control, { 'display':'inline-flex', 'align-items':'center', 'min-height':'32px', 'padding':'4px 0', 'font-size':'inherit', 'line-height':'inherit', 'color':'var(--sce-accent)' });
        for (const text of control.querySelectorAll('span')) set(text, { 'color':'inherit', 'font-size':'inherit', 'line-height':'inherit' });
      }
      const more = row.querySelector(':scope > .R0cdZ');
      const trigger = more?.querySelector('a[role="button"]');
      if (trigger) {
        set(more, { 'display':'flex', 'align-items':'center', 'width':'32px', 'height':'32px', 'padding':'0', 'margin':'0' });
        set(trigger, { 'box-sizing':'border-box', 'display':'flex', 'align-items':'center', 'justify-content':'center', 'position':'relative', 'width':'32px', 'height':'32px', 'padding':'0', 'margin':'0', 'color':'var(--sce-muted)' });
        for (const icon of trigger.children) set(icon, { 'display':'flex', 'align-items':'center', 'justify-content':'center', 'position':'static', 'width':'18px', 'height':'18px', 'padding':'0', 'margin':'0', 'color':'inherit' });
      }
    }
    for (const layout of found.videoLayouts) {
      for (const frame of layout.frames) set(frame, {'box-sizing':'border-box','width':'100%','min-width':'0','max-width':'100%','margin-left':'0','margin-right':'0','padding-left':'0','padding-right':'0'});
      for (const frame of layout.textFrames) set(frame, {'box-sizing':'border-box','width':'100%','max-width':'100%','min-width':'0','height':'auto','min-height':'0','max-height':'none','white-space':'normal','-webkit-line-clamp':'unset'});
      for (const row of layout.rows) set(row, {'box-sizing':'border-box','width':'100%','max-width':'100%','min-width':'0','height':'auto','min-height':'0','padding':'14px 0','margin':'0','position':'relative','border-bottom':'1px solid var(--sce-border)'});
      for (const heading of layout.headings) set(heading, {'white-space':'normal','overflow-wrap':'anywhere','height':'auto','max-height':'none','-webkit-line-clamp':'unset','font-size':'var(--sce-title-size)','line-height':'1.45'});
      for (const control of layout.controls) set(control, {'box-sizing':'border-box','display':'flex','align-items':'center','justify-content':'center','position':'relative','width':'100%','max-width':'100%','min-width':'0','min-height':'44px','margin':'12px 0 0','padding':'10px 16px','color':'var(--sce-text)','background':'var(--sce-control)','border':'1px solid var(--sce-border)','border-radius':'10px','transform':'none','left':'auto','right':'auto','top':'auto','bottom':'auto'});
    }
    for (const layout of found.relatedLayouts) {
      for (const shell of layout.shells || []) set(shell, { 'width':'100%', 'max-width':'100%', 'min-width':'0', 'padding':'0', 'margin':'0' });
      for (const frame of layout.frames) set(frame, { 'display':'contents' });
      if (layout.list) set(layout.list, { 'display':'grid', 'grid-template-columns':resultBox.width < 560?'minmax(0,1fr)':'repeat(2,minmax(0,1fr))', 'gap':'12px', 'width':'100%', 'max-width':'100%', 'min-width':'0', 'padding':'0', 'margin':'12px 0 0' });
      for (const link of layout.links) set(link, { 'display':'flex', 'align-items':'center', 'box-sizing':'border-box', 'width':'100%', 'min-width':'0', 'height':'auto', 'min-height':'44px', 'max-width':'100%', 'margin':'0', 'padding':'12px 16px', 'float':'none', 'border':'1px solid var(--sce-border)', 'border-radius':'10px', 'background':'var(--sce-background)', 'white-space':'normal', 'overflow-wrap':'anywhere', 'text-decoration':'none' });
    }
    for (const row of found.newsRows) {
      set(row, { 'display':'block', 'box-sizing':'border-box', 'width':'100%', 'max-width':'100%', 'min-width':'0', 'height':'auto', 'min-height':'0', 'margin':'0 0 16px', 'padding':'0' });
      for (const column of row.children) set(column, { 'display':'flex', 'flex-direction':'column', 'gap':'8px', 'box-sizing':'border-box', 'width':'100%', 'max-width':'100%', 'min-width':'0', 'height':'auto', 'min-height':'0', 'padding':'0', 'margin':'0', 'float':'none' });
      for (const link of row.querySelectorAll('a[class*="main-link-block_"]')) set(link, { 'display':'block', 'box-sizing':'border-box', 'width':'100%', 'min-width':'0', 'max-width':'100%', 'height':'auto', 'margin':'0', 'padding':'0' });
      for (const copy of row.querySelectorAll('h3,p')) set(copy, { 'display':'block', 'box-sizing':'border-box', 'width':'100%', 'min-width':'0', 'max-width':'100%', 'height':'auto', 'min-height':'0', 'max-height':'none', 'margin':'0', 'padding':'0', 'white-space':'normal', 'overflow-wrap':'anywhere', 'overflow':'visible', 'text-overflow':'clip', '-webkit-line-clamp':'unset', 'line-height':copy.tagName==='H3'?'1.45':'1.75' });
      for (const copy of row.querySelectorAll('p')) set(copy, { 'margin-top':'6px' });
      for (const source of row.querySelectorAll('a[class*="source_"]')) {
        set(source, { 'display':'flex', 'align-items':'center', 'gap':'4px', 'height':'auto', 'min-height':'20px', 'line-height':'1.5', 'margin':'0', 'padding':'0' });
        for (let frame=source.parentElement;frame&&frame.parentElement!==row;frame=frame.parentElement) set(frame, { 'height':'auto', 'min-height':'20px', 'max-height':'none', 'margin':'0', 'padding':'0' });
      }
    }
    for (const layout of found.mediaLayouts) {
      const box = layout.card.getBoundingClientRect(), padding = parseFloat(getComputedStyle(layout.card).paddingLeft);
      const width = Math.min(128, Math.max(80, (box.width - 2*padding)*.24));
      const rows = Math.max(1, layout.items.filter(n => !n.hidden && !found.suppressedPreviews.has(n) && getComputedStyle(n).display !== 'none').length);
      set(layout.card, { 'display':'grid', 'grid-template-columns':width+'px minmax(0,1fr)', 'column-gap':'16px', 'row-gap':'8px', 'align-items':'start', 'align-content':'start', 'grid-template-rows':'none', 'grid-auto-rows':'auto', 'grid-auto-flow':'row', 'position':'relative' });
      for (const frame of layout.frames) set(frame, { 'display':'contents' });
      for (const item of layout.items) set(item, { 'grid-column':'2', 'grid-row':'auto', 'order':'0', 'min-width':'0', 'max-width':'100%', 'width':'100%', 'box-sizing':'border-box', 'float':'none', 'margin':'0', 'padding-left':'0', 'padding-right':'0', 'position':'relative', 'top':'auto', 'bottom':'auto', 'left':'auto', 'right':'auto', 'height':'auto', 'min-height':'0', 'max-height':'none', 'align-self':'start' });
      set(layout.title, { 'margin':'0', 'padding':'0' });
      set(layout.media, { 'display':'block', 'position':'relative', 'grid-column':'1', 'grid-row':'1 / span '+rows, 'top':'auto', 'bottom':'auto', 'left':'auto', 'right':'auto', 'order':'0', 'width':'100%', 'max-width':'100%', 'min-width':'0', 'height':'auto', 'min-height':'0', 'margin':'0', 'padding':'0', 'float':'none', 'align-self':'start', 'box-sizing':'border-box' });
      for (const frame of layout.imageFrames) set(frame, { 'display':'block', 'box-sizing':'border-box', 'width':'100%', 'max-width':'100%', 'min-width':'0', 'height':'auto', 'min-height':'0', 'max-height':'none', 'padding':'0', 'margin':'0', 'aspect-ratio':'auto', 'position':'relative', 'top':'auto', 'bottom':'auto', 'left':'auto', 'right':'auto', 'float':'none' });
      for (const layer of layout.imageLayers) set(layer, { 'display':'none' });
      set(layout.image, { 'display':'block', 'position':'static', 'width':'100%', 'max-width':'100%', 'height':'auto', 'max-height':'144px', 'object-fit':'contain', 'transform':'none', 'margin':'0', 'border-radius':'8px' });
    }
    for (const product of found.products) {
      const content = product.querySelector('[class*="content-wrap_"]');
      const padding = parseFloat(getComputedStyle(product).paddingLeft);
      const width = product.getBoundingClientRect().width - 2*padding - 2;
      const columns = Math.max(1,Math.min(6,Math.floor((width+16)/216)));
      set(product, { 'overflow':'visible' });
      for (const shell of [product.firstElementChild,content]) set(shell, { 'box-sizing':'border-box', 'width':'100%', 'min-width':'0', 'max-width':'100%', 'height':'auto', 'max-height':'none' });
      for (const title of product.querySelectorAll('h3')) set(title, { 'font-size':'var(--sce-title-size)', 'line-height':'1.5', 'margin':'0 0 16px', 'color':'var(--sce-text)' });
      if (content) for (const page of content.children) {
        // The provider's hidden pages stay hidden; its pager still chooses the active page.
        if (!page.querySelector('[class*="sku-item_"]') || page.hidden || getComputedStyle(page).display === 'none') continue;
        set(page, { 'width':'100%', 'min-width':'0', 'max-width':'100%', 'height':'auto', 'max-height':'none' });
        for (const row of page.querySelectorAll('.c-row')) {
          const count = row.querySelectorAll('[class*="sku-item_"]').length;
          const cols = Math.min(columns,count || columns);
          set(row, { 'display':'grid', 'grid-template-columns':'repeat('+cols+',minmax(0,1fr))', 'gap':'16px', 'width':'100%', 'min-width':'0', 'max-width':'100%', 'height':'auto', 'max-height':'none', 'align-items':'start', 'margin':'0 0 16px', 'padding':'0' });
        }
      }
      for (const item of product.querySelectorAll('[class*="sku-item_"]')) {
        set(item, { 'display':'flex', 'flex-direction':'column', 'gap':'8px', 'box-sizing':'border-box', 'width':'100%', 'min-width':'0', 'max-width':'100%', 'height':'auto', 'max-height':'none', 'margin':'0', 'padding':'12px', 'float':'none', 'border':'1px solid var(--sce-border)', 'border-radius':'12px', 'background':'var(--sce-card-fill)' });
        for (const caption of item.querySelectorAll('[class*="desc_"],[class*="source-name_"]')) set(caption, { 'display':'block', 'width':'100%', 'height':'auto', 'max-height':'none', 'min-width':'0', 'white-space':'normal', 'overflow':'visible', '-webkit-line-clamp':'unset', 'text-overflow':'clip', 'overflow-wrap':'anywhere', 'margin':'0', 'font-size':'var(--sce-font-size)', 'line-height':'1.6' });
        for (const price of item.querySelectorAll('[class*="price-line_"]')) set(price, { 'display':'flex', 'flex-wrap':'wrap', 'gap':'4px 8px', 'height':'auto', 'width':'100%' });
        for (const pic of item.querySelectorAll('[class*="img-wrap_"]')) {
          const paint = pic.querySelector('[class*="img-zoom_"]');
          const hasImage = paint && getComputedStyle(paint).backgroundImage !== 'none';
          set(pic, { 'display':hasImage?'block':'none', 'position':'relative', 'box-sizing':'border-box', 'width':'100%', 'height':'auto', 'aspect-ratio':'1', 'margin':'0', 'padding':'0', 'background':'transparent', 'border-radius':'8px', 'overflow':'hidden' });
          if (paint) set(paint, { 'position':'absolute', 'inset':'0', 'width':'100%', 'height':'100%', 'background-size':'contain', 'background-position':'center', 'background-repeat':'no-repeat', 'transform':'none', 'background-color':'transparent' });
          for (const mask of pic.querySelectorAll('[class*="mask_"]')) set(mask, { 'display':'none' });
        }
      }
    }
    for (const node of [...found.expanded.copy,...found.expanded.frames]) {
      const css = getComputedStyle(node);
      set(node, { 'box-sizing':'border-box', 'width':'100%', 'min-width':'0', 'max-width':'100%', 'height':'auto', 'min-height':'0', 'max-height':'none', 'white-space':'normal', 'overflow':'visible', 'text-overflow':'clip', '-webkit-line-clamp':'unset', 'line-clamp':'none', 'overflow-wrap':'anywhere' });
      if (css.display === '-webkit-box' || css.display === 'inline-block') set(node, { 'display':'block' });
    }
    for (const gallery of found.expanded.galleries) {
      const active = gallery.items.filter(item => [...item.querySelectorAll('img')].some(img => !img.complete || img.naturalWidth > 0));
      set(gallery.group, { 'display':active.length?'grid':'none', 'grid-template-columns':'repeat(auto-fit,minmax(min(100%,140px),1fr))', 'gap':'10px', 'width':'100%', 'max-width':'100%', 'min-width':'0', 'height':'auto', 'max-height':'none', 'margin':'0', 'padding':'0', 'background':'transparent', 'overflow':'visible', 'position':'relative' });
      for (const shell of gallery.shells) set(shell, { 'display':'contents' });
      for (const shell of gallery.outer) set(shell, { 'display':active.length?'block':'none', 'width':'100%', 'max-width':'100%', 'min-width':'0', 'height':'auto', 'min-height':'0', 'max-height':'none', 'background':'transparent', 'padding':'0', 'position':'relative' });
      for (const item of gallery.items) {
        set(item, { 'display':active.includes(item)?'block':'none', 'position':'relative', 'width':'100%', 'max-width':'100%', 'min-width':'0', 'height':'auto', 'max-height':'none', 'margin':'0', 'padding':'0', 'float':'none', 'background':'transparent', 'overflow':'visible' });
        for (const wrapper of item.querySelectorAll('.cos-image')) set(wrapper, { 'width':'100%', 'height':'auto', 'min-height':'0', 'max-height':'none', 'aspect-ratio':'auto', 'padding':'0', 'background':'transparent', 'overflow':'visible' });
        for (const layer of item.querySelectorAll('.cos-image-background')) set(layer, { 'display':'none' });
        for (const img of item.querySelectorAll('img')) set(img, { 'display':img.complete&&!img.naturalWidth?'none':'block', 'position':'static', 'width':'100%', 'height':'auto', 'max-height':'320px', 'max-width':'100%', 'object-fit':'contain', 'transform':'none', 'margin':'0', 'border-radius':'8px' });
      }
    }
    for(const grid of found.entityGrids) {
      const narrow=resultBox.width<900;
      if(narrow) {
        set(grid,{'grid-template-columns':'repeat(2,minmax(0,1fr))','grid-template-rows':'none','grid-auto-rows':'auto','height':'auto','gap':'12px'});
        for(const item of grid.children) {
          const photo=Boolean(item.querySelector('[data-attrid="VisualDigestFirstImageResult"]'));
          const fact=Boolean(item.querySelector('[data-attrid^="lab/fact/"]'));
          set(item,{'grid-column':fact?'auto':'1 / -1','grid-row':'auto','height':photo?Math.max(220,Math.min(300,resultBox.width*.5))+'px':fact?'140px':'auto','min-height':photo||fact?'0':'120px'});
        }
      }
      for(const photo of grid.querySelectorAll('.QJ1ykf.sDknIc')) {
        set(photo,{'height':'100%','grid-template-rows':'repeat(2,minmax(0,1fr))'});
        let n=photo.parentElement;
        while(n&&n.parentElement!==grid) {set(n,{'height':'100%','min-height':'0'});n=n.parentElement;}
        for(const image of photo.querySelectorAll('[data-attrid="VisualDigestFirstImageResult"],[data-attrid="VisualDigestImageResult"]')) set(image,{'height':'100%'});
      }
    }
    for(const feature of found.features) if(!found.root.contains(feature)) set(feature, {'width':resultWidth});
    for (const node of found.auxiliary.blocks) set(node, { 'width': found.root.contains(node) ? '100%' : resultWidth });
    // Media/source rules must also apply on pages without a recognized header or auxiliary module.
    reconcileStyles(next);
    for (const header of [found.header.form, found.header.nav].filter(Boolean)) {
      const box=header.getBoundingClientRect();
      set(header,{'left':(resultBox.left-box.left)+'px'});
    }
    if(found.header.logo && status.engine==='baidu') {
      const logo=found.header.logo,parent=logo.offsetParent || document.documentElement,box=parent.getBoundingClientRect();
      set(logo,{'left':(Math.max(12,resultBox.left-116)-box.left-parent.clientLeft+parent.scrollLeft)+'px'});
    }
    if(found.header.form || found.header.nav) reconcileStyles(next);
    if (sidebars.show) {
      const result = found.root.getBoundingClientRect();
      for (const sidebar of found.sidebars) {
        const parent = sidebar.offsetParent || document.documentElement;
        const box = parent.getBoundingClientRect();
        set(sidebar, {
          'left': (result.right + 24 - box.left - parent.clientLeft + parent.scrollLeft) + 'px',
          'top': (result.top - box.top - parent.clientTop + parent.scrollTop) + 'px'
        });
      }
      reconcileStyles(next);
    }
  }
  function alignHeader(found, set, result) {
    const h=found.header;
    if (!h.form && !h.nav) return;
    let headerHeight=64;
    let leftInset=0,rightInset=0;
    if(status.engine==='baidu') {
      const boxes=h.controls.map(n=>({n,r:n.getBoundingClientRect(),s:getComputedStyle(n)})).filter(v=>v.r.width>0&&v.r.height>0&&v.s.display!=='none'&&v.s.visibility!=='hidden');
      leftInset=result.left>=120?0:108;
      const viewport=Math.min(innerWidth,document.documentElement.clientWidth);
      const rightLimit=boxes.length?Math.min(...boxes.map(v=>viewport-(parseFloat(v.s.right)||0)-v.r.width))-16:viewport-12;
      rightInset=Math.max(0,result.right-rightLimit);
      if(boxes.length && result.width-leftInset-rightInset<220) {
        headerHeight=64+Math.ceil(Math.max(...boxes.map(v=>v.r.height)))+8;rightInset=0;
        for(const {n} of boxes) set(n,{'position':'absolute','top':'64px','right':'12px','left':'auto','margin':'0'});
      }
    }
    if(status.engine==='baidu') set(h.outer,{'top':'0px','left':'0px','width':'100%','min-width':'0','max-width':'none','height':headerHeight+'px'});
    const centered={ 'box-sizing':'border-box','width':result.width+'px','max-width':'none','min-width':'0','margin-left':'auto','margin-right':'auto','padding-left':'0','padding-right':'0','left':'auto','right':'auto','float':'none' };
    for(const frame of h.formFrames) set(frame, { 'box-sizing':'border-box','width':'100%','max-width':'none','min-width':'0','margin-left':'0','margin-right':'0','padding-left':'0','padding-right':'0',...(h.modernSearch?{'left':'auto','right':'auto','height':'auto','min-height':'0'}:{}) });
    set(h.form,{...centered,'position':'relative','flex':'none'});
    if (h.bar && h.bar!==h.form) set(h.bar,{'box-sizing':'border-box','width':'100%','max-width':'none','min-width':'0','margin-left':'0','margin-right':'0','padding-left':'0','padding-right':'0'});
    const externalLogo=result.left>=120;
    if (h.logo) set(h.logo,{'position':'absolute','left':externalLogo?'-116px':'0px','right':'auto','width':'92px','margin':'0','padding':'0','top':'12px','transform':'none'});
    if (status.engine==='google' && h.bar) {
      const inset=externalLogo?0:108;
      const reserve=innerWidth-result.right<110?90:0;
      set(h.bar,{'padding-left':inset+'px','padding-right':reserve+'px'});
      set(h.searchBox,{'box-sizing':'border-box','width':'100%','max-width':'100%','min-width':'0','margin-left':'0','margin-right':'0'});
    } else if (status.engine==='baidu' && h.modernSearch) {
      set(h.form,{'display':'block','height':'auto','top':'auto'});
      set(h.bar,{'position':'relative','left':'auto','right':'auto','top':'auto'});
    } else if (status.engine==='baidu' && h.form) {
      if(h.logo && !externalLogo) set(h.logo,{'left':'0px','position':'relative','top':'0'});
      set(h.form,{'display':'flex','align-items':'center'});
      set(h.searchBox,{'box-sizing':'border-box','flex':'1 1 auto','width':'auto','min-width':'0'});
      const input=h.form.querySelector('#kw');
      set(input,{'box-sizing':'border-box','width':'100%','min-width':'0'});
    }
    if(status.engine==='baidu') set(h.form,{'padding-left':leftInset+'px','padding-right':rightInset+'px'});
    if(h.nav) {
      set(h.nav,{...centered,'position':'relative','flex':'none'});
      for(const frame of h.navFrames) set(frame,{'box-sizing':'border-box','width':'100%','max-width':'100%','min-width':'0','margin-left':'0','margin-right':'0','padding-left':'0','padding-right':'0'});
      if(status.engine==='baidu') {
        set(h.nav,{'margin-top':headerHeight+'px','padding-top':'0','height':'auto','min-height':'40px','top':'auto'});
        for(const frame of h.navFrames) set(frame,{'position':'relative','left':'0','right':'auto','top':'auto','height':'auto','min-height':'0','display':'flex','align-items':'center','gap':'24px'});
      }
    }
  }
  function removeStyles() {
    styleNode?.remove();
    styleNode = null;
    variableCSS = '';
  }
  function removeBackTop() {
    if (backTopFrame !== null) cancelAnimationFrame(backTopFrame);
    backTopFrame = null;
    backTopHost?.remove();
    backTopHost = null;
  }
  function updateBackTop() {
    if (!status.active || destroyed) { removeBackTop(); return; }
    if (!backTopHost?.isConnected) {
      backTopHost = document.createElement('div');
      backTopHost.id = 'search-cards-back-to-top';
      backTopHost.hidden = true;
      const shadow = backTopHost.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = `
        :host { all:initial; position:fixed!important; right:max(24px,env(safe-area-inset-right))!important; bottom:max(24px,env(safe-area-inset-bottom))!important; z-index:2147483000!important; display:block!important; width:52px!important; height:56px!important; }
        :host([hidden]) { display:none!important; }
        button { all:unset; box-sizing:border-box; width:100%; height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; border:1px solid var(--sce-border,rgba(0,0,0,.08)); border-radius:12px; background:var(--sce-card-fill,#fff); color:var(--sce-text,#262626); box-shadow:0 1px 2px rgba(0,0,0,.06); cursor:pointer; font:500 11px/1.4 Inter,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei UI",sans-serif; user-select:none; transition:transform .15s,border-color .15s,background-color .15s; }
        button:hover { border-color:var(--sce-accent,#262626); background:var(--sce-hover,rgba(0,0,0,.04)); transform:translateY(-1px); }
        button:focus-visible { outline:2px solid var(--sce-ring,#a3a3a3); outline-offset:2px; }
        svg { width:21px; height:21px; flex:none; stroke:currentColor; fill:none; stroke-width:1.8; stroke-linecap:round; stroke-linejoin:round; }
        @media(max-width:700px) { :host { right:max(16px,env(safe-area-inset-right))!important; bottom:max(16px,env(safe-area-inset-bottom))!important; } }
        @media(prefers-reduced-motion:reduce) { button { transition:none; } }
      `;
      const button = document.createElement('button');
      button.type = 'button';
      button.title = '返回顶部';
      button.setAttribute('aria-label', '返回顶部');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const arrow = document.createElementNS(svg.namespaceURI, 'path');
      arrow.setAttribute('d', 'M5 4h14M6 13l6-6 6 6M12 7v13');
      svg.append(arrow);
      const label = document.createElement('span');
      label.textContent = '顶部';
      button.append(svg, label);
      button.addEventListener('click', () => window.scrollTo({ top:0, left:window.scrollX, behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth' }));
      shadow.append(style, button);
      document.documentElement.append(backTopHost);
    }
    backTopHost.hidden = window.scrollY < 300;
  }
  function scrollChanged() {
    if (destroyed || !status.active || backTopFrame !== null) return;
    backTopFrame = requestAnimationFrame(() => { backTopFrame = null; updateBackTop(); });
  }
  function restore() {
    removeBackTop();
    reconcile(new Map());
    reconcileStyles(new Map());
    removeStyles();
    snapshot = null;
    paintedCards.clear();
    status.active = false;
    status.count = 0;
  }
  function isPainted(node) {
    if (!node?.isConnected) return false;
    const rect = node.getBoundingClientRect();
    let left = Math.max(0, rect.left), right = Math.min(document.documentElement.clientWidth, rect.right), top = rect.top, bottom = rect.bottom;
    if (right - left < 1 || bottom - top < 1) return false;
    for (let parent = node; parent; parent = parent.parentElement) {
      const css = getComputedStyle(parent);
      if (css.display === 'none' || css.visibility === 'hidden' || css.visibility === 'collapse' || Number(css.opacity) === 0 || css.contentVisibility === 'hidden') return false;
      if (css.display === 'contents') continue;
      const box = parent.getBoundingClientRect();
      const clips = value => ['hidden', 'clip', 'auto', 'scroll'].includes(value);
      if (clips(css.overflowX)) { left = Math.max(left, box.left); right = Math.min(right, box.right); }
      if (clips(css.overflowY)) { top = Math.max(top, box.top); bottom = Math.min(bottom, box.bottom); }
      if (right - left < 1 || bottom - top < 1) return false;
    }
    return true;
  }
  const probeFor = card => A.resultHeading(card) || card;
  function suspend(root) {
    restore();
    suspendedRoot = root; suspendedURL = location.href;
    status.fallback = true;
    status.reason = '卡片排版已暂停。若结果仍不可见，请刷新页面，并检查其他搜索排版或过滤脚本。';
  }
  function refresh() {
    try { refreshPage(); }
    catch (error) {
      const root = snapshot?.root;
      suspend(root);
      console.warn('[Search Cards] 当前页面已恢复原生布局。', error.message);
    }
  }
  function refreshPage() {
    if (destroyed || !document.documentElement) return;
    const previouslyActive = status.active;
    const sameURL = lastURL === location.href;
    const scrollPosition = previouslyActive && sameURL && status.engine === 'baidu' ? { x:window.scrollX, y:window.scrollY } : null;
    lastURL = location.href;
    const engine = S.engineFromUrl(lastURL);
    const s = settings.engines[engine];
    status = { active: false, engine, count: 0, version: VERSION,
      eligible: S.pageIsEligible(lastURL),
      legacyConflict: Boolean(document.getElementById('AC-CSSAutoInsertBase')) };
    if (!status.eligible || !settings.enabled || !s?.enabled) { restore(); return; }
    const found = A.identify(engine);
    if (!found || found.cards.length + found.extras.length + found.features.length === 0) { restore(); return; }
    if (suspendedRoot === found.root && suspendedURL === lastURL) {
      status.fallback = true;
      status.reason = '卡片排版已暂停。若结果仍不可见，请刷新页面，并检查其他搜索排版或过滤脚本。';
      return;
    }
    const ordinary = found.cards.filter(card => !found.ai.has(card));
    const lost = [...paintedCards].filter(card => card.isConnected && ordinary.includes(card) && !isPainted(probeFor(card)));
    if (previouslyActive && lost.length) {
      // Distinguish our layout loss from content that the host intentionally hid.
      restore();
      if (lost.some(card => isPainted(probeFor(card)))) {
        suspend(found.root);
        return;
      }
    }
    const visibleBefore = ordinary.filter(card => isPainted(probeFor(card)));
    if (ordinary.length && !visibleBefore.length) {
      if (previouslyActive) suspend(found.root);
      else {
        restore();
        status.fallback = true;
        status.reason = '检测到原始搜索结果已被隐藏。请刷新页面，并检查其他搜索排版或过滤脚本；当前尚未应用卡片样式。';
      }
      return;
    }
    for (const frame of found.frames) {
      if (getComputedStyle(frame).display === 'contents') transparentFrames.add(frame);
    }
    snapshot = found;
    const next = new Map();
    const html = document.documentElement;
    mark(next, html, 'active', 'true');
    mark(next, html, 'engine', engine);
    mark(next, html, 'layout', s.layout);
    mark(next, html, 'theme', s.theme);
    mark(next, html, 'color-mode', S.paletteFor(s.cardColor).dark ? 'dark' : 'light');
    mark(next, html, 'hide-sidebar', s.hideSidebar);
    mark(next, html, 'has-sidebar', found.sidebars.length > 0);
    mark(next, html, 'hide-ai', s.hideAI);
    mark(next, html, 'title-band', s.titleBand);
    mark(next, found.root, 'list');
    mark(next, found.stage, 'stage');
    found.lanes.forEach(node => mark(next, node, 'lane'));
    found.frames.forEach(node => mark(next, node, 'frame'));
    found.sidebars.forEach(node => mark(next, node, 'sidebar'));
    const { groups, full, placeholders } = A.layoutGroups(found.root, [...found.cards,...found.features.filter(node=>found.root.contains(node))]);
    groups.forEach(node => mark(next, node, 'group'));
    full.forEach(node => mark(next, node, 'full'));
    placeholders.forEach(node => mark(next,node,'placeholder'));
    found.bodies.forEach(node => mark(next,node,'body'));
    found.notices.forEach(node => mark(next,node,'notice'));
    found.videos.forEach(node => mark(next,node,'video-module'));
    found.videoLayouts.forEach(layout=>layout.rows.forEach(node=>mark(next,node,'video-row')));
    found.features.forEach(node => {mark(next,node,'feature');mark(next,node,'full');});
    found.featureFrames.forEach(node=>mark(next,node,'feature-frame'));
    found.entities.forEach(node=>mark(next,node,'entity'));
    found.translations.forEach(node=>mark(next,node,'translation'));
    found.related.forEach(node=>mark(next,node,'related'));
    found.relatedLayouts.forEach(layout=>layout.links.forEach(node=>mark(next,node,'related-link')));
    found.newsRows.forEach(node=>mark(next,node,'news-row'));
    found.mediaLayouts.forEach(layout=>{mark(next,layout.card,'media-card');mark(next,layout.media,'media');mark(next,layout.image,'media-image');layout.items.forEach(node=>mark(next,node,'media-content'));});
    found.suppressedPreviews.forEach(node=>mark(next,node,'suppressed-preview'));
    found.suppressedBadges.forEach(node=>mark(next,node,'suppressed-badge'));
    found.sources.footers.forEach(node=>mark(next,node,'source-footer'));
    found.products.forEach(node=>mark(next,node,'product'));
    found.expanded.copy.forEach(node=>mark(next,node,'expanded-copy'));
    found.expanded.galleries.forEach(({group})=>mark(next,group,'gallery'));
    if (engine === 'baidu') for (const controls of found.header.controls) {
      const account = controls.querySelector(':scope > #user, :scope > .username');
      if (account?.querySelector('img') && (!account.hasAttribute('aria-label') || marks.get(account)?.has('aria-label'))) next.set(account, new Map([['aria-label','账户']]));
    }
    found.aiFlows.forEach(node=>mark(next,node,'ai-flow'));
    found.aiControls.forEach(node=>mark(next,node,'ai-control'));
    found.pageTools.forEach(node=>mark(next,node,'page-tool'));
    found.previews.forEach(node=>{mark(next,node,'preview-image');mark(next,node.closest('a'),'preview');});
    mark(next,found.header.form,'search-form');
    mark(next,found.header.nav,'search-nav');
    A.wideCards(found.root, found.cards, groups, full, found.ai, s.hideAI).forEach(node => mark(next, node, 'wide'));
    for (const card of [...found.cards, ...found.extras]) {
      mark(next, card, 'card');
      if (found.ai.has(card)) {
        mark(next, card, 'ai');
        mark(next, card, 'full');
      } else {
        const heading = A.resultHeading(card);
        mark(next, heading, 'title');
      }
    }
    found.extras.forEach(node => mark(next, node, 'extra'));
    found.auxiliary.blocks.forEach(node => mark(next, node, 'auxiliary'));
    found.auxiliary.contents.forEach(node => mark(next, node, 'auxiliary-content'));
    reconcile(next);
    if (!styleNode?.isConnected) {
      styleNode = document.createElement('style');
      styleNode.id = STYLE_ID;
      (document.head || html).appendChild(styleNode);
    }
    const values = S.variables(s);
    const sidebar = sidebarMetrics(found, s);
    if (sidebar.show) values['--sce-available-width'] = 'max(280px, calc(100% - ' + (sidebar.reserve * 2) + 'px))';
    const variables = Object.entries(values).map(([key, value]) => `${key}:${value}`).join(';');
    const css = `html[data-sce-active="true"]{${variables}}`;
    variableCSS = css;
    applyLayout(found, s, sidebar);
    if (visibleBefore.some(card => !isPainted(probeFor(card)))) {
      suspend(found.root);
      return;
    }
    paintedCards = new Set(ordinary.filter(card => isPainted(probeFor(card))));
    status.active = true;
    status.count = found.cards.filter(node => !s.hideAI || !found.ai.has(node)).length;
    // Intermediate width measurements temporarily shrink the double-column page.
    // Restore only scroll pixels lost during that synchronous layout transaction.
    if (scrollPosition && window.scrollY < scrollPosition.y - 1) {
      const scroller = document.scrollingElement;
      const top = Math.min(scrollPosition.y, Math.max(0, scroller.scrollHeight - scroller.clientHeight));
      if (top > window.scrollY + 1) window.scrollTo({ left:scrollPosition.x, top, behavior:'instant' });
    }
    updateBackTop();
  }
  function storageChanged(changes, area) {
    if (area === 'local' && changes[S.STORAGE_KEY]) {
      suspendedRoot = null; suspendedURL = '';
      settings = S.normalize(changes[S.STORAGE_KEY].newValue);
      schedule();
    }
  }
  function messageReceived(message, _sender, respond) {
    if (message?.type === 'search-cards:status') respond(status);
  }
  function stylesheetLoaded(event) {
    if (event.target?.matches?.('link[rel="stylesheet"],img')) schedule();
  }
  function pageHide() { observer.disconnect(); clearTimeout(timer); timer = null; }
  function pageShow() { observe(); schedule(); }
  function destroy() {
    destroyed = true;
    pageHide(); restore();
    document.removeEventListener('load', stylesheetLoaded, true);
    document.removeEventListener('error', stylesheetLoaded, true);
    window.removeEventListener('popstate', schedule);
    window.removeEventListener('hashchange', schedule);
    window.removeEventListener('resize', schedule);
    window.removeEventListener('scroll', scrollChanged);
    window.removeEventListener('pagehide', pageHide);
    window.removeEventListener('pageshow', pageShow);
    window.navigation?.removeEventListener('navigatesuccess', schedule);
    chrome.storage.onChanged.removeListener(storageChanged);
    chrome.runtime.onMessage.removeListener(messageReceived);
  }
  chrome.storage.onChanged.addListener(storageChanged);
  chrome.runtime.onMessage.addListener(messageReceived);
  document.addEventListener('load', stylesheetLoaded, true);
  document.addEventListener('error', stylesheetLoaded, true);
  window.addEventListener('popstate', schedule);
  window.addEventListener('hashchange', schedule);
  window.addEventListener('resize', schedule);
  window.addEventListener('scroll', scrollChanged, { passive:true });
  window.addEventListener('pagehide', pageHide);
  window.addEventListener('pageshow', pageShow);
  window.navigation?.addEventListener('navigatesuccess', schedule);
  globalThis.__searchCardsController = { destroy, refresh, getStatus: () => ({ ...status }) };
  observe();
  chrome.storage.local.get(S.STORAGE_KEY).then(data => {
    if (!destroyed) { settings = S.normalize(data[S.STORAGE_KEY]); refresh(); }
  }).catch(error => {
    console.warn('[Search Cards] 设置读取失败，使用默认设置。', error.message);
    if (!destroyed) refresh();
  });
})();
