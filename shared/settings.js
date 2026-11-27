/* Search Cards — original implementation, MIT license. */
(() => {
  'use strict';
  const STORAGE_KEY = 'searchCardsSettings';
  const GOOGLE_HOSTS = new Set([
    'www.google.com', 'www.google.com.hk', 'www.google.com.tw', 'www.google.co.jp',
    'www.google.co.uk', 'www.google.com.sg', 'www.google.com.au', 'www.google.ca',
    'www.google.de', 'www.google.fr', 'www.google.es', 'www.google.it', 'www.google.nl',
    'www.google.co.in', 'www.google.co.kr', 'www.google.com.br'
  ]);
  /* Neutral palette aligned with the coss ui / Cal.com token set. */
  const PALETTES = Object.freeze({
    light: Object.freeze({ background: '#fafafa', cardColor: '#ffffff', accent: '#262626' }),
    dark: Object.freeze({ background: '#141414', cardColor: '#1c1c1c', accent: '#f5f5f5' })
  });
  const BASE = Object.freeze({
    enabled: true, layout: 'single', width: 960, gap: 16, padding: 20, radius: 14,
    fontSize: 15, titleSize: 18, theme: 'light', cardStyle: 'solid', gradientEnd: '#f2f3f5', shadow: 'soft', titleBand: false,
    hideSidebar: true, hideAI: false, ...PALETTES.light
  });
  const LIMITS = Object.freeze({
    width: [640, 1600], gap: [8, 48], padding: [12, 36], radius: [0, 28],
    fontSize: [13, 20], titleSize: [16, 26]
  });
  const clone = value => JSON.parse(JSON.stringify(value));
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const color = (value, fallback) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
  function normalizeEngine(value) {
    const input = isObject(value) ? value : {};
    const result = { ...BASE };
    for (const key of ['enabled', 'titleBand', 'hideSidebar', 'hideAI']) {
      if (typeof input[key] === 'boolean') result[key] = input[key];
    }
    for (const [key, [min, max]] of Object.entries(LIMITS)) {
      if (typeof input[key] === 'number' && Number.isFinite(input[key])) {
        result[key] = Math.min(max, Math.max(min, Math.round(input[key])));
      }
    }
    if (['single', 'double'].includes(input.layout)) result.layout = input.layout;
    if (['light', 'dark'].includes(input.theme)) result.theme = input.theme;
    if (['solid', 'gradient'].includes(input.cardStyle)) result.cardStyle = input.cardStyle;
    result.gradientEnd = color(input.gradientEnd, result.theme === 'dark' ? '#2b2b2b' : '#f2f3f5');
    if (['none', 'soft'].includes(input.shadow)) result.shadow = input.shadow;
    for (const key of ['background', 'cardColor', 'accent']) {
      result[key] = color(input[key], PALETTES[result.theme][key]);
    }
    return result;
  }
  function normalize(value) {
    const input = isObject(value) ? value : {};
    return {
      version: 1,
      enabled: typeof input.enabled === 'boolean' ? input.enabled : true,
      engines: {
        baidu: normalizeEngine(input.engines?.baidu),
        google: normalizeEngine(input.engines?.google)
      }
    };
  }
  function engineFromUrl(value) {
    try {
      const url = new URL(value);
      if (!['https:', 'http:'].includes(url.protocol)) return null;
      if (['www.baidu.com', 'www1.baidu.com', 'ipv6.baidu.com'].includes(url.hostname)) return 'baidu';
      if (GOOGLE_HOSTS.has(url.hostname)) return 'google';
    } catch (_) { /* Ignore invalid URLs. */ }
    return null;
  }
  function pageIsEligible(value) {
    try {
      const url = new URL(value);
      const engine = engineFromUrl(url.href);
      if (engine === 'baidu') {
        return /^\/s\/?$/.test(url.pathname) && (url.searchParams.has('wd') || url.searchParams.has('word')) &&
          !['news', 'baiduimage', 'vsearch', 'shop'].includes(url.searchParams.get('tn'));
      }
      if (engine === 'google') {
        return ['/search', '/webhp'].includes(url.pathname) && url.searchParams.has('q') &&
          !url.searchParams.get('tbm') && [null, '', '14'].includes(url.searchParams.get('udm'));
      }
    } catch (_) { /* Ignore invalid URLs. */ }
    return false;
  }
  function paletteFor(cardColor) {
    const values = cardColor.slice(1).match(/../g).map(value => parseInt(value, 16) / 255);
    const luminance = values.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    const dark = luminance[0] * 0.2126 + luminance[1] * 0.7152 + luminance[2] * 0.0722 < 0.35;
    return dark
      ? { dark: true, text: '#f5f5f5', muted: '#a3a3a3', control: 'rgba(255,255,255,.06)', hover: 'rgba(255,255,255,.10)', keyword: '#ffb4b4', visited: '#d4b8ff', border: 'rgba(255,255,255,.08)', band: 'rgba(255,255,255,.05)', ring: '#8a8a8a' }
      : { dark: false, text: '#262626', muted: '#6b6b6b', control: 'rgba(0,0,0,.04)', hover: 'rgba(0,0,0,.07)', keyword: '#b42318', visited: '#6d4f9c', border: 'rgba(0,0,0,.08)', band: 'rgba(0,0,0,.035)', ring: '#a3a3a3' };
  }
  function variables(settings) {
    const s = normalizeEngine(settings);
    const p = paletteFor(s.cardColor);
    const softShadow = p.dark
      ? '0 1px 2px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.06)'
      : '0 1px 2px rgba(0,0,0,.05), inset 0 1px 0 rgba(0,0,0,.045)';
    return {
      '--sce-width': `${s.width}px`, '--sce-gap': `${s.gap}px`, '--sce-padding': `${s.padding}px`,
      '--sce-radius': `${s.radius}px`, '--sce-font-size': `${s.fontSize}px`, '--sce-title-size': `${s.titleSize}px`,
      '--sce-background': s.background, '--sce-card': s.cardColor, '--sce-card-fill': s.cardStyle === 'gradient' ? `linear-gradient(135deg, ${s.cardColor}, ${s.gradientEnd})` : s.cardColor, '--sce-accent': s.accent,
      '--sce-control': p.control, '--sce-hover': p.hover, '--sce-keyword': p.keyword, '--sce-visited': p.visited,
      '--sce-text': p.text, '--sce-muted': p.muted, '--sce-border': p.border, '--sce-band': p.band, '--sce-ring': p.ring,
      '--sce-shadow': s.shadow === 'soft' ? softShadow : 'none'
    };
  }
  function preset(name) {
    if (['gradient','compact'].includes(name)) return normalizeEngine({ ...BASE, cardStyle: 'gradient', cardColor: '#ffffff', gradientEnd: '#f2f3f5', radius: 16 });
    if (name === 'night') return normalizeEngine({ ...BASE, theme: 'dark', ...PALETTES.dark });
    return clone(BASE);
  }
  globalThis.SearchCardsSettings = Object.freeze({
    STORAGE_KEY, BASE, LIMITS, PALETTES, normalize, normalizeEngine, engineFromUrl, pageIsEligible,
    paletteFor, variables, preset, defaults: () => normalize({})
  });
})();
