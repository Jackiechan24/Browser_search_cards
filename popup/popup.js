(() => {
  'use strict';
  const S = globalThis.SearchCardsSettings;
  const $ = id => document.getElementById(id);
  const numericKeys = Object.keys(S.LIMITS);
  const colorKeys = ['background', 'cardColor', 'accent', 'gradientEnd'];
  const booleanKeys = ['enabled', 'titleBand', 'hideSidebar', 'hideAI'];
  const segmentKeys = ['layout', 'shadow'];
  let model = S.defaults();
  let engine = 'baidu';
  let currentTab = null;
  let pageStatus = null;
  let saving = false;
  let failed = false;
  const operations = [];
  function showSave(text, error = false) {
    const status = $('save-status');
    status.textContent = error ? text : '';
    status.dataset.error = String(error);
  }
  function renderPreview() {
    const s = model.engines[engine];
    const p = S.paletteFor(s.cardColor);
    const preview = $('preview');
    const variables = {
      background: s.background, card: S.variables(s)['--sce-card-fill'], accent: s.accent, text: p.text, muted: p.muted,
      border: p.border, radius: `${Math.min(s.radius, 18)}px`,
      shadow: s.shadow === 'soft' ? '0 1px 2px rgba(0,0,0,.05), inset 0 1px 0 rgba(0,0,0,.045)' : 'none',
      band: s.titleBand ? p.band : 'transparent'
    };
    for (const [key, value] of Object.entries(variables)) preview.style.setProperty(`--preview-${key}`, value);
    preview.querySelector('h2').style.fontSize = `${Math.max(16, s.titleSize * .9)}px`;
    preview.querySelector('p').style.fontSize = `${Math.max(13, s.fontSize * .86)}px`;
    preview.querySelector('.preview-card').style.padding = `${s.padding * .65}px`;
    $('gradient-color-field').hidden = s.cardStyle !== 'gradient';
    document.querySelectorAll('[data-preset]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.preset === (s.cardStyle === 'gradient' ? 'gradient' : p.dark ? 'night' : 'clean'))));
    for (const key of numericKeys) $(`${key}-value`).textContent = `${s[key]}px`;
  }
  function renderStatus() {
    const label = engine === 'baidu' ? '百度' : 'Google';
    const activeEngine = S.engineFromUrl(currentTab?.url);
    $('conflict').hidden = !pageStatus?.legacyConflict;
    $('compat-notice').hidden = !pageStatus?.fallback;
    if (pageStatus?.reason) $('compat-notice').textContent = pageStatus.reason;
    $('build-version').textContent = 'v' + chrome.runtime.getManifest().version;
    if (!model.enabled || !model.engines[engine].enabled) {
      $('page-status').textContent = `${label}卡片展示已关闭，设置仍会保留。`;
    } else if (pageStatus?.active && activeEngine === engine) {
      $('page-status').textContent = `当前${label}页面 · 已识别 ${pageStatus.count} 条卡片结果`;
    } else if (activeEngine === engine && S.pageIsEligible(currentTab?.url)) {
      $('page-status').textContent = '设置已就绪；首次安装后，请刷新当前搜索页面。';
    } else {
      $('page-status').textContent = `设置将自动应用于${label}的网页搜索结果。`;
    }
  }
  function renderSegment(key, value) {
    const root = $(key);
    root.dataset.value = value;
    root.querySelectorAll('button[data-value]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.value === value));
    });
  }
  function render() {
    const s = model.engines[engine];
    $('master-enabled').checked = model.enabled;
    $('engine-label').textContent = engine === 'baidu' ? '百度' : ' Google';
    $('engine-enabled').checked = s.enabled;
    for (const key of [...numericKeys, ...colorKeys]) $(key).value = s[key];
    for (const key of segmentKeys) renderSegment(key, s[key]);
    for (const key of booleanKeys.filter(key => key !== 'enabled')) $(key).checked = s[key];
    document.querySelectorAll('[data-engine]').forEach(tab => {
      const selected = tab.dataset.engine === engine;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    $('engine-panel').setAttribute('aria-labelledby', `tab-${engine}`);
    renderPreview(); renderStatus();
  }
  async function persist() {
    if (saving) return;
    saving = true;
    failed = false;
    showSave('');
    try {
      while (operations.length) {
        const batch = operations.splice(0);
        try {
          const data = await chrome.storage.local.get(S.STORAGE_KEY);
          const latest = S.normalize(data[S.STORAGE_KEY]);
          for (const operation of batch) {
            if (operation.global !== undefined) latest.enabled = operation.global;
            else if (operation.reset) latest.engines[operation.engine] = S.preset(operation.reset);
            else Object.assign(latest.engines[operation.engine], operation.patch);
          }
          const saved = S.normalize(latest);
          await chrome.storage.local.set({ [S.STORAGE_KEY]: saved });
          if (!operations.length) model = saved;
        } catch (error) {
          operations.unshift(...batch);
          throw error;
        }
      }
      showSave('');
    } catch (error) {
      failed = true;
      showSave('保存失败，点击重试', true);
      console.warn('[Search Cards] 设置未保存：', error.message);
    } finally {
      saving = false;
      if (!failed) {
        if (operations.length) void persist();
        else render();
      }
    }
  }
  function update(patch) {
    model.engines[engine] = S.normalizeEngine({ ...model.engines[engine], ...patch });
    operations.push({ engine, patch });
    renderPreview(); renderStatus();
    void persist();
  }
  for (const key of [...numericKeys, ...colorKeys]) {
    $(key).addEventListener('input', event => update({ [key]: numericKeys.includes(key) ? Number(event.target.value) : event.target.value }));
  }
  for (const key of segmentKeys) {
    $(key).addEventListener('click', event => {
      const button = event.target.closest?.('button[data-value]');
      if (!button || !$(key).contains(button)) return;
      renderSegment(key, button.dataset.value);
      update({ [key]: button.dataset.value });
    });
  }
  for (const key of booleanKeys) {
    const input = key === 'enabled' ? $('engine-enabled') : $(key);
    input.addEventListener('change', event => update({ [key]: event.target.checked }));
  }
  $('master-enabled').addEventListener('change', event => {
    model.enabled = event.target.checked;
    operations.push({ global: model.enabled });
    renderStatus(); void persist();
  });
  document.querySelectorAll('[data-engine]').forEach(tab => {
    tab.addEventListener('click', () => { engine = tab.dataset.engine; render(); });
    tab.addEventListener('keydown', event => {
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        engine = event.key === 'Home' ? 'baidu' : event.key === 'End' ? 'google' : engine === 'baidu' ? 'google' : 'baidu';
        render(); $(`tab-${engine}`).focus();
      }
    });
  });
  function applyPreset(name) {
    const preset = S.preset(name);
    const patch = Object.fromEntries(['theme','cardStyle','gradientEnd','background','cardColor','accent'].map(key => [key,preset[key]]));
    model.engines[engine] = S.normalizeEngine({ ...model.engines[engine], ...patch });
    operations.push({ engine, patch });
    render(); void persist();
  }
  document.querySelectorAll('[data-preset]').forEach(button => button.addEventListener('click', () => applyPreset(button.dataset.preset)));
  $('reset').addEventListener('click', () => { model.engines[engine] = S.preset('clean'); operations.push({ engine, reset: 'clean' }); render(); void persist(); });
  $('save-status').addEventListener('click', () => { if (failed) void persist(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[S.STORAGE_KEY] && !saving && !operations.length) {
      model = S.normalize(changes[S.STORAGE_KEY].newValue); render();
    }
  });
  async function init() {
    try {
      const data = await chrome.storage.local.get(S.STORAGE_KEY);
      model = S.normalize(data[S.STORAGE_KEY]);
      [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      engine = S.engineFromUrl(currentTab?.url) || 'baidu';
      if (currentTab?.id && S.pageIsEligible(currentTab.url)) {
        pageStatus = await chrome.tabs.sendMessage(currentTab.id, { type: 'search-cards:status' }).catch(() => null);
      }
      render();
    } catch (error) {
      render(); showSave('读取失败，请重新打开', true);
    }
  }
  render(); void init();
})();
