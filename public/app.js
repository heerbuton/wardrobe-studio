(() => {
  'use strict';

  const CATEGORIES = ['上衣', '下装', '外套', '鞋子'];
  const LAYER_ROLES = ['贴身内搭', '中层上衣', '外层外套', '下装', '鞋履'];
  const THICKNESS_LIST = ['轻薄', '适中', '偏厚', '加厚保暖'];
  const COLOR_TONES = ['深暗中性', '浅亮中性', '低饱和彩色', '高饱和亮色'];
  const FORMALITIES = ['居家运动', '日常休闲', '轻通勤', '半正式'];
  const QUICK_MATERIALS = ['纯棉', '针织', '羊毛羊绒', '牛仔', '加绒/抓绒', '冲锋防风', '羽绒', '西装斜纹', '皮革/麂皮'];
  const FIT_OPTIONS = {
    上衣: ['修身', '标准合身', '微宽松', '宽松落肩'],
    外套: ['修身', '标准合身', '微宽松', '宽松面包/廓形'],
    下装: ['修身', '直筒', '微阔腿', '宽阔腿', '锥形/束脚'],
    鞋子: ['日常百搭', '运动休闲', '复古德训/板鞋', '正式通勤']
  };
  const LENGTH_OPTIONS = {
    上衣: ['短款', '常规款', '偏长盖臀'],
    外套: ['短款', '常规款', '盖臀中长款', '过膝长款'],
    下装: ['短裤/短裙', '九分', '常规全长', '微拖地'],
    鞋子: ['低帮', '中帮', '高帮/靴子']
  };
  const SPACE_LABELS = { female: '女生', male: '男生' };
  const MODEL_SLOTS = [
    { key: 'front', label: '正面全身', hint: '自然站立、光线均匀' },
    { key: 'side', label: '侧面全身', hint: '看清身形与体态比例' },
    { key: 'back', label: '背面全身', hint: '看清肩背与裤长比例' },
    { key: 'face', label: '脸部特写', hint: '清晰正脸无过度美颜' }
  ];

  const savedSpace = localStorage.getItem('wardrobe_active_space');
  const savedDensity = localStorage.getItem('wardrobe_density');
  const state = {
    wardrobe: [],
    outfits: [],
    inspirations: [],
    studio: {},
    rules: [],
    gaps: [],
    imageApi: null,
    currentView: 'wardrobe',
    activeSpace: savedSpace === 'male' ? 'male' : savedSpace === 'female' ? 'female' : 'male',
    wardrobeCategory: '全部',
    filters: {},
    wardrobeSearch: '',
    wardrobeTempC: null,
    wardrobeSort: 'newest', // 'newest' | 'least_worn' | 'temp_cold' | 'temp_warm'
    wardrobeDensity: savedDensity === 'compact' ? 'compact' : 'comfortable',
    flippedCardIds: new Set(),
    lastRenderedWardrobeIds: [],
    lookbookSource: 'all',
    lookbookSearch: '',
    gapFilter: 'open',

    // Capture modal state
    captureMode: 'camera',
    captureDefaultIntake: 'brand_research', // 'brand_research' | 'manual_direct'
    stagedBySpace: { male: [], female: [] },
    get stagedItems() { return this.stagedBySpace[this.activeSpace]; },
    set stagedItems(items) { this.stagedBySpace[this.activeSpace] = items; },
    readingFiles: false,
    cameraRequest: 0,
    isUploading: false,
    cameraStream: null,
    cameraDevices: [],
    cameraDeviceIndex: 0,
    cameraMirrored: false,

    // Confirm / Structured Spec Workbench state
    confirmQueueIds: [],
    confirmIndex: 0,
    confirmImageView: 'flatlay', // 'flatlay' | 'original' | 'compare'
    confirmDirty: false,
    confirmEditing: false,
    savingItem: false,
    outfitDirty: false,

    // Export modal state
    exportData: null,
    exportTab: 'prompt'
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function spaceLabel(space = state.activeSpace) {
    return SPACE_LABELS[space] || '女生';
  }

  function belongsToSpace(owner) {
    return (owner || 'female') === state.activeSpace;
  }

  function currentModel() {
    return state.studio.models?.[state.activeSpace] || null;
  }

  /* ---------- Utilities ---------- */
  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function icon(name) {
    return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`;
  }

  function setActive(button, active) {
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }

  function showToast(message, type = 'info') {
    const stack = $('#toast-stack');
    const target = $('dialog[open]#lightbox-modal') || $('dialog[open]') || document.body;
    if (stack.parentElement !== target) target.append(stack);
    if (stack.lastElementChild?.textContent === message) stack.lastElementChild.remove();
    if (stack.children.length >= 2) stack.firstElementChild.remove();
    const el = document.createElement('div');
    el.className = `toast ${type === 'error' ? 'error' : ''}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 180);
    }, 3000);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `请求失败 (${res.status})`);
    }
    return data;
  }

  function readFileAsCompressedDataUrl(file, maxDim = 1800, quality = 0.88) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('文件读取失败'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('图片无法读取，请选择 JPG、PNG 或 WebP 文件'));
        img.onload = () => {
          let { width, height } = img;
          const origW = width;
          const origH = height;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
          const out = mime === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
          resolve({ dataUrl: out, width: origW, height: origH });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // Only match explicit filename keywords (never misclassify sideways jackets as shoes!)
  function guessCategory(filename = '') {
    const lower = filename.toLowerCase();
    if (/鞋|靴|运动鞋|乐福|高跟|凉鞋|板鞋|德训|马丁|shoe|boot|sneaker|loafer|heel/.test(lower)) {
      return '鞋子';
    }
    if (/外套|大衣|羽绒|风衣|夹克|西装|西服|棉服|皮衣|开衫|冲锋衣|马甲|软壳|硬壳|coat|jacket|blazer|trench|parka|down|vest/.test(lower)) {
      return '外套';
    }
    if (/裤|裙|牛仔|阔腿|直筒|西裤|短裤|半裙|连衣裙|pants|jean|skirt|trouser|shorts|dress/.test(lower)) {
      return '下装';
    }
    return '上衣';
  }

  function temperatureLabels(category) {
    return category === '鞋子' ? ['适穿温度', '跨季温区'] : ['单穿温度', '叠穿温度'];
  }

  function formatTempTag(item, layered = false) {
    const fw = item.specs?.fabricAndWarmth;
    const range = layered ? fw?.layeredTempRangeC : fw?.tempRangeC;
    if (!range) return '';
    const { min, max } = range;
    if (min === null || min === undefined || max === null || max === undefined) return '';
    return min < 0 ? `${min} 至 ${max}°C` : `${min}–${max}°C`;
  }

  function getTempFitStatus(item, tempC) {
    if (tempC === null || tempC === undefined || Number.isNaN(tempC)) return null;
    const fw = item.specs?.fabricAndWarmth || {};
    const solo = fw.tempRangeC;
    if (solo && solo.min !== null && solo.min !== undefined && solo.max !== null && solo.max !== undefined) {
      if (tempC >= Number(solo.min) && tempC <= Number(solo.max)) return item.category === '鞋子' ? 'regular' : 'solo';
    }
    const layered = fw.layeredTempRangeC;
    if (layered && layered.min !== null && layered.min !== undefined && layered.max !== null && layered.max !== undefined) {
      if (tempC >= Number(layered.min) && tempC <= Number(layered.max)) return item.category === '鞋子' ? 'crossSeason' : 'layered';
    }
    return null;
  }

  function resolveColorHexFromName(rawName) {
    const name = String(rawName || '');
    if (name.includes('黑')) return '#1D1E20';
    if (name.includes('白') && (name.includes('米') || name.includes('奶') || name.includes('燕麦'))) return '#E7DFCE';
    if (name.includes('冰') || name.includes('蓝')) return '#D7E5EC';
    if (name.includes('紫') || name.includes('丁香')) return '#DDD4EA';
    if (name.includes('绿')) return '#C4CFC1';
    if (name.includes('灰')) return '#CFD3D7';
    if (name.includes('白')) return '#F9F9F7';
    if (name.includes('卡其') || name.includes('沙') || name.includes('驼')) return '#D6C6AD';
    if (name.includes('棕') || name.includes('咖')) return '#7E5E47';
    if (name.includes('红') || name.includes('酒')) return '#8C3232';
    return '#D5D2CA';
  }

  function resolveColorHex(item) {
    const rawHex = String(item.specs?.color?.hex || '').trim();
    if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(rawHex)) return rawHex;
    return resolveColorHexFromName(item.specs?.color?.primary || item.color || '');
  }

  /* ---------- Data Sync & SSE ---------- */
  let loadRequest = 0;
  async function loadBootstrap(silent = false) {
    const request = ++loadRequest;
    try {
      const data = await api('/api/bootstrap');
      if (request !== loadRequest) return;
      const sections = ['wardrobe', 'outfits', 'inspirations', 'studio', 'rules', 'gaps', 'imageApi'];
      const changed = sections.filter((key) => JSON.stringify(state[key]) !== JSON.stringify(data[key]));
      for (const key of changed) state[key] = data[key];
      if (!silent || changed.length) renderAll();
    } catch (err) {
      if (!silent) {
        $('#wardrobe-live-summary').textContent = '暂时无法读取衣柜';
        $('#wardrobe-grid').innerHTML = `
          <div class="empty-panel"><h3>本地服务未连接</h3>
            <p>请先运行「启动衣橱后台」，再重新加载。</p>
            <button class="btn btn-secondary" data-action="retry">重新加载</button>
          </div>`;
      }
    }
  }

  function setupLiveSync() {
    const dot = $('#sync-dot');
    const label = $('#sync-label');
    const es = new EventSource('/api/events');
    es.addEventListener('connected', () => {
      dot.classList.remove('offline');
      if (label.textContent === '本地服务重连中…') loadBootstrap();
      label.textContent = '本地同步正常';
    });
    es.addEventListener('sync', () => loadBootstrap(true));
    es.onerror = () => {
      dot.classList.add('offline');
      label.textContent = '本地服务重连中…';
    };
    window.addEventListener('focus', () => {
      loadBootstrap(true);
    });
  }

  /* ---------- Render Orchestration ---------- */
  function renderAll() {
    renderSpaceChrome();
    const renderView = {
      wardrobe: renderWardrobe,
      lookbook: renderLookbook,
      inspirations: renderInspirations,
      studio: renderStudio,
      rules: renderRulesAndGaps
    };
    renderView[state.currentView]();
  }

  function renderSpaceChrome() {
    document.body.dataset.space = state.activeSpace;
    document.body.dataset.view = state.currentView;
    const lbl = spaceLabel();
    const cur = currentModel();
    const formatSpec = (m) => [m?.heightCm && `${m.heightCm} cm`, m?.weightJin && `${m.weightJin} 斤`]
      .filter(Boolean).join(' · ');
    $('#space-avatar').className = `avatar ${state.activeSpace}`;
    $('#space-title').textContent = `${lbl}空间`;
    $$('.space-tab').forEach((btn) => {
      const space = btn.dataset.space;
      setActive(btn, space === state.activeSpace);
      $(`#tab-spec-${space}`).textContent = formatSpec(state.studio.models?.[space]);
    });
    $$('.nav-item').forEach((btn) => {
      const active = btn.dataset.view === state.currentView;
      btn.classList.toggle('active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    const bg = cur?.background?.items?.find((b) => b.id === cur.background.activeId);
    const cardCount = MODEL_SLOTS.filter((s) => cur?.personalCards?.[s.key]).length;
    const engine = state.imageApi?.configured ? state.imageApi.displayName || state.imageApi.model : '未配置';
    $('#rail-studio-summary').innerHTML = `
      <div class="rail-mini-row">模特卡<strong>${cur?.mode === 'personal' ? '本人' : '默认'}（${cardCount}/4）</strong></div>
      <div class="rail-mini-row">拍摄背景<strong>${escHtml(bg?.name?.replace('默认背景 · ', '') || '默认')}</strong></div>
      <div class="rail-mini-row">生图引擎<strong>${escHtml(engine)}</strong></div>`;
    updateQueueBadge();
  }

  /* ---------- View 1: Wardrobe ---------- */
  const FILTERS = {
    season: { title: '季节', choices: ['春', '夏', '秋', '冬'], matches: (i, value) => i.specs?.fabricAndWarmth?.seasons?.includes(value) },
    thickness: { title: '厚度', choices: THICKNESS_LIST, matches: (i, value) => i.specs?.fabricAndWarmth?.thickness === value },
    status: {
      title: '入库状态', choices: ['已入库', '待核对', '待识别'],
      matches: (i, value) => i.intakeStatus === { 已入库: 'confirmed', 待核对: 'awaiting_confirm', 待识别: 'pending_research' }[value]
    },
    source: {
      title: '图片来源', choices: ['官方商品图', 'AI 白底图', '仅有实拍'],
      matches: (i, value) => value === '仅有实拍' ? !i.flatlayImage
        : i.flatlayImage && (i.imageSource === 'official_product') === (value === '官方商品图')
    }
  };

  function matchesGarment(item, query) {
    if (!query.trim()) return true;
    const s = item.specs || {};
    const text = [item.name, item.category, item.color, item.notes, s.brand, s.modelName, s.sku, s.subCategory,
      s.layerRole, s.fabricAndWarmth?.material, s.fabricAndWarmth?.thickness, s.fitAndLength?.sizeTag,
      s.color?.primary, s.color?.secondary, ...(s.styling?.styleTags || [])].join(' ').toLowerCase();
    return query.trim().toLowerCase().split(/\s+/).every((word) => text.includes(word));
  }

  function resetFilters() {
    state.wardrobeCategory = '全部';
    state.filters = {};
    state.wardrobeSearch = '';
    state.wardrobeTempC = null;
    $('#wardrobe-search').value = '';
    $('#wardrobe-temp-input').value = '';
  }

  const SORT_LABELS = {
    newest: '最新录入',
    least_worn: '穿得最少',
    temp_cold: '由冷到暖',
    temp_warm: '由暖到冷'
  };

  const garmentNodes = new WeakMap();

  function renderWardrobe() {
    const scoped = state.wardrobe.filter((i) => belongsToSpace(i.owner));
    $('.wardrobe-toolbar').classList.toggle('hidden', !scoped.length);
    const pendingResearch = scoped.filter(
      (i) => i.intakeStatus === 'pending_research' || i.imageSource === 'needs_ai_flatlay'
    );
    const awaitingConfirm = scoped.filter((i) => i.intakeStatus === 'awaiting_confirm');
    const pipeline = $('#intake-pipeline-bar');

    if (pendingResearch.length > 0 || awaitingConfirm.length > 0) {
      pipeline.classList.remove('hidden');
      const researchOnly = scoped.filter((i) => i.intakeStatus === 'pending_research').length;
      const flatlayOnly = scoped.filter(
        (i) => i.intakeStatus !== 'pending_research' && i.imageSource === 'needs_ai_flatlay'
      ).length;
      const researchParts = [];
      if (researchOnly > 0) researchParts.push(`待检索规格 ${researchOnly} 件`);
      if (flatlayOnly > 0) researchParts.push(`待转白底 ${flatlayOnly} 件`);

      $('#step-confirm-title').textContent =
        awaitingConfirm.length > 0
          ? `${awaitingConfirm.length} 件新衣待你核对确认`
          : researchParts.join(' · ');
      $('#step-research-title').textContent =
        awaitingConfirm.length > 0
          ? researchParts.length
            ? `另有 ${researchParts.join(' · ')}`
            : '核对颜色、尺码和背面图案后即可入库'
          : '可复制指令查找规格和商品图';

      $('#btn-copy-research-prompt').classList.toggle('hidden', pendingResearch.length === 0);
      const confirmBtn = $('#btn-open-confirm-workbench');
      confirmBtn.classList.toggle('hidden', awaitingConfirm.length === 0);
      confirmBtn.textContent = `核对 ${awaitingConfirm.length} 件新衣`;
    } else {
      pipeline.classList.add('hidden');
    }

    const hasTemp = state.wardrobeTempC !== null;
    const filters = Object.entries(state.filters);
    const query = state.wardrobeSearch.trim();
    const matches = scoped.filter((item) =>
      matchesGarment(item, query)
      && filters.every(([key, value]) => FILTERS[key].matches(item, value))
      && (!hasTemp || getTempFitStatus(item, state.wardrobeTempC))
    );
    const list = state.wardrobeCategory === '全部'
      ? matches : matches.filter((item) => item.category === state.wardrobeCategory);
    $$('#wardrobe-category-tabs [data-cat]').forEach((btn) => {
      const cat = btn.dataset.cat;
      setActive(btn, state.wardrobeCategory === cat);
      $('[data-cat-count]', btn).textContent = cat === '全部' ? matches.length : matches.filter((i) => i.category === cat).length;
    });

    // Sorting
    if (state.wardrobeSort === 'newest') {
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    } else if (state.wardrobeSort === 'least_worn') {
      list.sort((a, b) => (a.wearCount || 0) - (b.wearCount || 0));
    } else if (state.wardrobeSort === 'temp_cold') {
      list.sort(
        (a, b) =>
          (a.specs?.fabricAndWarmth?.tempRangeC?.min ?? 99) -
          (b.specs?.fabricAndWarmth?.tempRangeC?.min ?? 99)
      );
    } else if (state.wardrobeSort === 'temp_warm') {
      list.sort(
        (a, b) =>
          (b.specs?.fabricAndWarmth?.tempRangeC?.max ?? -99) -
          (a.specs?.fabricAndWarmth?.tempRangeC?.max ?? -99)
      );
    }

    $('#temp-filter-box').classList.toggle('has-value', hasTemp);
    $('#btn-clear-temp').disabled = !hasTemp;
    const range = $('#temp-range');
    range.value = state.wardrobeTempC ?? 10;
    range.setAttribute('aria-valuetext', hasTemp ? `${state.wardrobeTempC} 摄氏度` : '不限气温');
    $('#filter-count').hidden = !filters.length;
    $('#filter-count').textContent = filters.length;
    $('.refine-menu').classList.toggle('has-value', filters.length > 0);
    $('#btn-clear-more').disabled = !filters.length;
    $('#btn-show-results').textContent = `查看 ${list.length} ${state.wardrobeCategory === '鞋子' ? '双' : '件'}`;
    $$('#wardrobe-filters [data-filter]').forEach((btn) => {
      setActive(btn, (state.filters[btn.dataset.filter] || '') === btn.value);
    });
    let result = `共 ${list.length} ${state.wardrobeCategory === '鞋子' ? '双' : '件'}`;
    if (hasTemp && list.length) {
      const counts = { solo: 0, layered: 0, regular: 0, crossSeason: 0 };
      for (const item of list) counts[getTempFitStatus(item, state.wardrobeTempC)]++;
      result = [
        counts.solo && `${counts.solo} 件可单穿`,
        counts.layered && `${counts.layered} 件需叠穿`,
        counts.regular && `${counts.regular} 双鞋适穿`,
        counts.crossSeason && `${counts.crossSeason} 双鞋在跨季温区`
      ].filter(Boolean).join('，');
    }
    $('#wardrobe-live-summary').textContent = `${state.wardrobeCategory}，${result}`;
    $('#results-bar').classList.toggle('hidden', !hasTemp && !filters.length && !query);
    $('#result-summary').textContent = result;
    $('#active-filters').innerHTML = filters.map(([key, value]) => `
      <button type="button" class="filter-tag" data-clear-filter="${key}" aria-label="移除条件 ${escHtml(value)}">
        ${escHtml(value)}${icon('close')}
      </button>`).join('');
    $('#btn-copy-outfit-prompt').hidden = !hasTemp;

    $('#wardrobe-sort-label').textContent = SORT_LABELS[state.wardrobeSort] || '最新录入';
    $$('.sort-menu [data-sort]').forEach((btn) => setActive(btn, btn.dataset.sort === state.wardrobeSort));

    const grid = $('#wardrobe-grid');
    grid.classList.toggle('is-compact', state.wardrobeDensity === 'compact');
    $$('.density-btn').forEach((btn) => setActive(btn, btn.dataset.density === state.wardrobeDensity));
    state.lastRenderedWardrobeIds = list.map((i) => i.id);

    if (!list.length) {
      grid.innerHTML = scoped.length ? `
        <div class="empty-panel">
          <h3>没找到匹配的单品</h3>
          <p>换一个关键词，或移除部分筛选条件。</p>
          <button class="btn btn-secondary" data-action="reset-filters" type="button">重置全部筛选</button>
        </div>` : `
        <div class="empty-panel">
          <h3>为${spaceLabel()}衣柜添加第一件单品</h3>
          <p>拖入照片，或打开摄像头连续拍摄。</p>
          <div class="empty-actions">
            <button class="btn btn-secondary" data-action="open-camera" type="button">连拍录入</button>
            <button class="btn btn-primary" data-action="open-files" type="button">选择照片</button>
          </div>
        </div>`;
      return;
    }
    // Retain decoded photos while scrubbing through temperatures.
    const fitLabels = { solo: '单穿', layered: '叠穿', regular: '适穿温度', crossSeason: '跨季温区' };
    const nodes = list.map((item) => {
      if (!garmentNodes.has(item)) garmentNodes.set(item, createGarmentNode(item));
      const node = garmentNodes.get(item);
      const fit = hasTemp && getTempFitStatus(item, state.wardrobeTempC);
      const caption = $('.temperature-caption', node);
      const extended = fit === 'layered' || fit === 'crossSeason';
      const text = (fit ? fitLabels[fit] + ' ' : '') + formatTempTag(item, extended);
      caption.classList.toggle('extended', extended);
      if (caption.textContent !== text) caption.textContent = text;
      return node;
    });
    if (grid.childElementCount !== nodes.length || nodes.some((node, i) => node !== grid.children[i])) {
      grid.replaceChildren(...nodes);
    }
  }

  function createGarmentNode(item) {
    const id = escHtml(item.id);
    const both = item.flatlayImage && item.originalImage;
    const flipped = both && state.flippedCardIds.has(item.id);
    const flatlay = item.flatlayImage && !flipped;
    const img = flatlay ? item.flatlayImage : item.originalImage;
    const status = { awaiting_confirm: '待核对', pending_research: '待识别' }[item.intakeStatus];
    const fullName = item.name || item.category;
    // Keep the descriptive part of long product names together above the model number.
    const parts = fullName.replace(/（[^）]*）$/, '').trim().match(/^(.+[^%])\s+([\u4e00-\u9fa5]\S{4,})$/);
    const name = escHtml(fullName);
    const node = document.createElement('article');
    node.className = 'garment-card';
    node.dataset.garmentId = item.id;
    node.innerHTML = `
      <h3 class="garment-name"><button type="button" title="${name}" aria-label="${name}" class="garment-open">${parts ? escHtml(parts[2]) : name}</button></h3>
      <div class="garment-stage ${flatlay ? 'is-flatlay' : ''}">
        ${img ? `<img src="${escHtml(img)}" alt="${name}" loading="lazy" decoding="async" />` : icon('photo')}
        ${status ? `<span class="pending-label">${status}</span>` : ''}
        <div class="stage-actions">
          ${both ? `<button class="flip-button" type="button" data-card-flip="${id}"
            aria-pressed="${Boolean(flipped)}">${flipped ? '看商品图' : '看实拍'}</button>` : ''}
          <button class="wear-button" type="button" data-card-wear="${id}" aria-label="记录穿着，已穿 ${item.wearCount || 0} 次" title="记一次穿着">
            穿过 +1<span>${item.wearCount ? `${item.wearCount} 次` : ''}</span>
          </button>
        </div>
      </div>
      <div class="garment-info">
        <span class="temperature-caption"></span>
        ${parts ? `<span class="model-caption">${escHtml(parts[1])}</span>` : ''}
      </div>`;
    return node;
  }

  // Match flatlay thumbnails to the gallery without modifying the full-size photos.
  function matchPhotoBackdrop(img) {
    if (!img.matches('.garment-stage.is-flatlay img, .picker-chip img.is-flatlay') || new URL(img.src).origin !== location.origin) return;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, 1, 1, 0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    const light = Math.max(r, g, b);
    const dark = Math.min(r, g, b);
    if (a !== 255 || light - dark > 16 || dark < 200 || dark >= 245) return;
    // Match pale grey to the gallery white point. Limit contrast on darker studio shots.
    img.style.filter = `contrast(${Math.min(1.16, (246 - 128) / (dark - 128))})`;
    img.classList.toggle('studio-tone', dark < 225);
  }

  /* ---------- Intake Spec Confirmation & Structured Editor Workbench ---------- */
  function markConfirmDirty(dirty) {
    state.confirmDirty = dirty;
    $('#btn-confirm-save-draft').disabled = !dirty;
    const action = $('#btn-confirm-approve').hidden ? '保存' : '确认入库';
    const hint = dirty ? '切换时自动保存' : '← → 切换单品';
    $('#confirm-shortcuts').textContent = state.confirmEditing ? `${hint}　Ctrl + Enter ${action}` : hint;
  }

  function garmentOverview(item) {
    const s = item.specs;
    const fit = s.fitAndLength;
    const fw = s.fabricAndWarmth;
    const [regularTemp, extraTemp] = temperatureLabels(item.category);
    const color = s.color.primary || item.color;
    const flags = [s.styling.isBlackOuter && '黑色外套，搭配时留亮色', s.styling.isBrightAccent && '具备提亮作用'].filter(Boolean);
    const row = (title, value) => !value ? '' : `<div><dt>${title}</dt><dd>${escHtml(value)}</dd></div>`;
    const labels = getCategoryFieldLabels(item.category);
    const shoes = item.category === '鞋子';
    const length = fit.lengthCm != null ? `${fit.lengthCm} cm` : '';
    const features = [fw.windproof && '防风', fw.waterResistant && '防泼水', ...(s.styling.styleTags || [])].filter(Boolean);
    return `
      <div class="overview-col">
        <div class="overview-header">
          <h4>穿着参考</h4>
          <span>${escHtml((fw.seasons || []).join(' / '))}</span>
        </div>
        <div class="weather-pair">
          <div><span>${regularTemp}</span><strong>${escHtml(formatTempTag(item) || '未设置')}</strong></div>
          <div><span>${extraTemp}</span><strong>${escHtml(formatTempTag(item, true) || '未设置')}</strong></div>
          <div><span>厚度</span><strong>${escHtml(fw.thickness || '未设置')}</strong></div>
        </div>
        ${features.length ? `<div class="chip-list">${features.map((v) => `<span class="item-chip">${escHtml(v)}</span>`).join('')}</div>` : ''}
        ${s.styling.pairingNotes ? `<p class="pairing-notes">${escHtml(s.styling.pairingNotes)}</p>` : ''}

        <h4>单品信息</h4>
        <dl class="item-data">
          ${row('品牌', s.brand)}
          ${row('系列', s.modelName)}
          ${row('货号', s.sku)}
          ${row('分类', [item.category, s.subCategory, s.layerRole].filter(Boolean).join(' / '))}
          ${color ? `<div><dt>颜色</dt><dd><span class="color-swatch-dot" style="background:${resolveColorHex(item)}"></span>${escHtml(color)}</dd></div>` : ''}
          ${row('辅色 / 拼接', s.color.secondary)}
          ${row('色调明暗', s.color.tone)}
          ${row(shoes ? '鞋码' : '尺码', fit.sizeTag || '未填写')}
          ${row(shoes ? labels.lenTypeLabel : item.category === '下装' ? '裤长' : '衣长',
            shoes ? fit.lengthType : [fit.lengthType, length].filter(Boolean).join(' / '))}
          ${shoes ? row('鞋底厚 / 内长', length) : ''}
          ${row(labels.fitLabel, fit.fit)}
          ${row(labels.collarLabel, s.details.collar)}
          ${row('正式度', s.styling.formality)}
          ${row('搭配标记', flags.join(' / ') || '无')}
          ${row('材质', fw.material)}
          ${row('内里', fw.lining)}
          ${row('重量', fw.weightOrFill)}
          ${row(shoes ? '上脚效果' : '上身效果', fit.silhouetteNotes)}
          ${row('备注', item.notes)}
        </dl>
        ${item.llmSummary ? `<details class="image-tools-drawer"><summary>导出摘要</summary>
          <p class="item-summary">${escHtml(item.llmSummary)}</p></details>` : ''}
      </div>`;
  }

  function getCategoryFieldLabels(category) {
    if (category === '鞋子') {
      return {
        sec2Title: '鞋码、帮高与鞋楦',
        sizeLabel: '实际鞋码',
        sizePh: '如：42.5 / 43 / 44',
        lenLabel: '鞋底厚 / 内长（cm，选填）',
        lenPh: '如：3.5 或留空',
        lenTypeLabel: '帮高 / 鞋型',
        lenTypePh: '如：低帮 / 中高帮 / 厚底',
        fitLabel: '鞋楦 / 包裹脚感',
        fitPh: '如：标准楦 / 偏窄修长',
        silLabel: '上脚比例与搭配轮廓',
        collarLabel: '鞋领 / 后跟细节'
      };
    }
    if (category === '下装') {
      return {
        sec2Title: '裤码、裤长与版型',
        sizeLabel: '实际裤码',
        sizePh: '如：31 / 32 / L / 180',
        lenLabel: '裤长（cm）',
        lenPh: '如：104',
        lenTypeLabel: '裤长类型',
        lenTypePh: '如：九分 / 常规及鞋面 / 拖地微堆',
        fitLabel: '裤型',
        fitPh: '如：直筒微阔 / 束脚工装',
        silLabel: '上身比例与廓形特征',
        collarLabel: '腰头 / 裤脚细节'
      };
    }
    return {
      sec2Title: '尺码与版型',
      sizeLabel: '实际尺码标',
      sizePh: '如：L / XL / 180',
      lenLabel: '衣长（cm）',
      lenPh: '如：72',
      lenTypeLabel: '衣长类型',
      lenTypePh: '如：常规盖臀上沿 / 短款',
      fitLabel: '版型',
      fitPh: '如：微宽松落肩 / 立体合身',
      silLabel: '上身比例与廓形特征',
      collarLabel: '领型'
    };
  }

  function applyCategoryFieldLabels(category) {
    const form = $('#confirm-spec-form');
    if (!form) return;
    const L = getCategoryFieldLabels(category);
    const setTxt = (sel, txt) => {
      const el = form.querySelector(sel);
      if (el) el.textContent = txt;
    };
    const setPh = (sel, ph) => {
      const el = form.querySelector(sel);
      if (el) el.placeholder = ph;
    };
    setTxt('[data-cat-label="sec2Title"]', L.sec2Title);
    setTxt('[data-cat-label="sizeLabel"]', L.sizeLabel);
    setPh('input[name="sizeTag"]', L.sizePh);
    setTxt('[data-cat-label="lenLabel"]', L.lenLabel);
    setPh('input[name="lengthCm"]', L.lenPh);
    setTxt('[data-cat-label="lenTypeLabel"]', L.lenTypeLabel);
    setPh('input[name="lengthType"]', L.lenTypePh);
    setTxt('[data-cat-label="fitLabel"]', L.fitLabel);
    setPh('input[name="fit"]', L.fitPh);
    setTxt('[data-cat-label="silLabel"]', L.silLabel);
    setTxt('[data-cat-label="collarLabel"]', L.collarLabel);
    const [regular, extra] = temperatureLabels(category);
    setTxt('[data-cat-label="regularTemp"]', regular);
    setTxt('[data-cat-label="extraTemp"]', extra);
  }

  function buildConfirmStageHtml(item) {
    const hasFlatlay = Boolean(item.flatlayImage);
    const hasOriginal = Boolean(item.originalImage);
    const canCompare = hasFlatlay && hasOriginal;
    const viewMode =
      state.confirmImageView === 'compare' && canCompare
        ? 'compare'
        : state.confirmImageView === 'flatlay' && hasFlatlay
        ? 'flatlay'
        : 'original';
    const imgSrc = viewMode === 'flatlay' ? item.flatlayImage : item.originalImage;
    const imgSourceLabel =
      item.imageSource === 'official_product'
        ? '官方原图'
        : item.imageSource === 'ai_flatlay'
        ? 'AI 白底图'
        : '暂缺商品图';

    if (viewMode === 'compare') {
      return `<div class="confirm-main-stage is-compare">
        <div class="compare-pane">
          <img src="${escHtml(item.flatlayImage)}" alt="${escHtml(item.name)} 标准商品图" role="button" tabindex="0" data-lightbox-src="${escHtml(item.flatlayImage)}" />
          <span class="compare-label">${escHtml(imgSourceLabel)}</span>
        </div>
        <div class="compare-pane raw">
          <img src="${escHtml(item.originalImage)}" alt="${escHtml(item.name)} 原始实拍图" role="button" tabindex="0" data-lightbox-src="${escHtml(item.originalImage)}" />
          <span class="compare-label">原始实拍</span>
        </div>
      </div>`;
    }
    return `<div class="confirm-main-stage ${viewMode === 'flatlay' ? '' : 'is-raw'}">
      <img src="${escHtml(imgSrc)}" alt="${escHtml(item.name)}" role="button" tabindex="0" data-lightbox-src="${escHtml(imgSrc)}" />
      <span class="stage-zoom-hint">点击查看大图</span>
    </div>`;
  }

  function buildConfirmVisualColInnerHtml(item) {
    const r = item.research || {};
    const hasFlatlay = Boolean(item.flatlayImage);
    const hasOriginal = Boolean(item.originalImage);
    const canCompare = hasFlatlay && hasOriginal;
    const viewMode =
      state.confirmImageView === 'compare' && canCompare
        ? 'compare'
        : state.confirmImageView === 'flatlay' && hasFlatlay
        ? 'flatlay'
        : 'original';
    const imgSourceLabel =
      item.imageSource === 'official_product'
        ? '官方原图'
        : item.imageSource === 'ai_flatlay'
        ? 'AI 白底图'
        : '暂缺商品图';

    const checklistHtml =
      r.verifyChecklist && r.verifyChecklist.length
        ? `<div class="verify-box">
            <strong>建议重点核对：</strong>
            <ul>${r.verifyChecklist.map((tip) => `<li>${escHtml(tip)}</li>`).join('')}</ul>
          </div>`
        : '';

    const sourcesHtml = r.confidence || r.sources?.length || checklistHtml ? `
      <details class="image-tools-drawer" ${item.intakeStatus === 'awaiting_confirm' ? 'open' : ''}>
        <summary>识别依据与核对建议</summary>
        <div class="image-tools-inner">
          ${checklistHtml}
          ${r.confidence ? `<div>${escHtml(r.confidence)}</div>` : ''}
          ${r.sources?.length ? `<div>${escHtml(r.sources.join('、'))}</div>` : ''}
        </div>
      </details>` : '';

    return `
      <div class="confirm-stage-slot" id="confirm-stage-slot">
        ${buildConfirmStageHtml(item)}
      </div>

      <div class="mode-segment" style="width:100%;">
        <button class="seg-btn ${viewMode === 'flatlay' ? 'active' : ''}" style="flex:1;" data-confirm-img="flatlay" aria-pressed="${viewMode === 'flatlay'}" ${hasFlatlay ? '' : 'disabled'} type="button">${hasFlatlay ? imgSourceLabel : '暂无商品图'}</button>
        <button class="seg-btn ${viewMode === 'original' ? 'active' : ''}" style="flex:1;" data-confirm-img="original" aria-pressed="${viewMode === 'original'}" ${hasOriginal ? '' : 'disabled'} type="button">原始实拍</button>
        <button class="seg-btn ${viewMode === 'compare' ? 'active' : ''}" style="flex:1;" data-confirm-img="compare" aria-pressed="${viewMode === 'compare'}" ${canCompare ? '' : 'disabled'} type="button">并排对比</button>
      </div>

      <div class="wear-row">
        <span>已穿 <strong class="tabular" id="workbench-wear-count">${item.wearCount || 0}</strong> 次</span>
        <button class="btn btn-outline-sm" id="btn-workbench-wear" type="button">${icon('hanger')}记一次穿着</button>
      </div>
      <details class="image-tools-drawer">
        <summary>更换或生成商品图</summary>
        <div class="image-tools-inner">
          <div style="display:flex;gap:6px;">
            <input type="url" id="confirm-official-url" value="${escHtml(item.productImageUrl || '')}" placeholder="粘贴官方白底商品图链接…" style="flex:1;min-width:0;padding:6px 9px;border:1px solid var(--border-pane);border-radius:var(--radius-sm);font-size:12px;" />
            <button class="btn btn-secondary btn-sm" id="btn-fetch-official-img" type="button">拉取官图</button>
          </div>

          <label class="btn btn-ghost-sm" style="justify-content:center;cursor:pointer;">
            从本地上传商品图
            <input type="file" accept="image/*" hidden id="confirm-flatlay-upload" />
          </label>

          ${
            hasOriginal
              ? `<input type="text" id="confirm-seedream-note" placeholder="可选微调提示，如：前胸平滑无横缝、保持浅灰绿" style="width:100%;padding:6px 9px;border:1px solid var(--border-pane);border-radius:var(--radius-sm);font-size:12px;" />
                 <button class="btn ${hasFlatlay ? 'btn-secondary' : 'btn-primary'} btn-sm" id="btn-generate-seedream-flatlay" type="button" style="justify-content:center;width:100%;" ${state.imageApi?.configured === false ? 'disabled' : ''}>
                   ${hasFlatlay ? '用 Seedream 5.5 重新生成白底平铺图' : '用 Seedream 5.5 一键生成白底平铺图'}
                 </button>`
              : ''
          }
        </div>
      </details>

      ${sourcesHtml}
    `;
  }

  function updateConfirmVisualStageOnly() {
    const id = state.confirmQueueIds[state.confirmIndex];
    const item = state.wardrobe.find((i) => i.id === id);
    if (!item) return;
    const slot = $('#confirm-stage-slot');
    if (slot) slot.innerHTML = buildConfirmStageHtml(item);
    const hasFlatlay = Boolean(item.flatlayImage);
    const hasOriginal = Boolean(item.originalImage);
    const canCompare = hasFlatlay && hasOriginal;
    const activeView =
      state.confirmImageView === 'compare' && canCompare
        ? 'compare'
        : state.confirmImageView === 'flatlay' && hasFlatlay
        ? 'flatlay'
        : 'original';
    $$('#confirm-visual-col [data-confirm-img]').forEach((btn) => {
      setActive(btn, btn.dataset.confirmImg === activeView);
    });
  }

  function refreshConfirmVisualColOnly(item) {
    const col = $('#confirm-visual-col');
    if (!col || !item || item.id !== state.confirmQueueIds[state.confirmIndex]) return;
    state.confirmImageView = 'flatlay';
    col.innerHTML = buildConfirmVisualColInnerHtml(item);
  }

  function openConfirmWorkbench(ids, startIndex = 0) {
    if (!ids || !ids.length) {
      showToast('目前没有需要核对的衣服');
      return;
    }
    state.confirmQueueIds = ids;
    state.confirmIndex = Math.max(0, Math.min(startIndex, ids.length - 1));
    const item = state.wardrobe.find((i) => i.id === ids[state.confirmIndex]);
    state.confirmImageView = item?.flatlayImage ? 'flatlay' : 'original';
    renderConfirmWorkbench();
    $('#confirm-modal').showModal();
  }

  function renderConfirmWorkbench(editing) {
    const id = state.confirmQueueIds[state.confirmIndex];
    const item = state.wardrobe.find((i) => i.id === id);
    if (!item) {
      $('#confirm-modal').close();
      return;
    }

    $('#confirm-body').scrollTop = 0;
    const confirmed = item.intakeStatus === 'confirmed';
    state.confirmEditing = editing ?? !confirmed;
    const total = state.confirmQueueIds.length;
    $('#confirm-counter').textContent = `${state.confirmIndex + 1} / ${total}`;
    $('#btn-confirm-prev').disabled = state.confirmIndex <= 0;
    $('#btn-confirm-next').disabled = state.confirmIndex >= total - 1;
    const awaitingCount = state.wardrobe.filter(
      (i) => belongsToSpace(i.owner) && i.intakeStatus === 'awaiting_confirm'
    ).length;
    $('#btn-confirm-all-batch').hidden = item.intakeStatus !== 'awaiting_confirm' || awaitingCount <= 1;
    $('#btn-confirm-all-batch').textContent = `批量确认 ${awaitingCount} 件`;
    const status = confirmed ? '已入库' : item.intakeStatus === 'awaiting_confirm' ? '待核对' : '待识别';
    $('#confirm-modal-title').textContent = item.name;
    $('#confirm-modal-sub').textContent = `${spaceLabel()}衣柜 / ${item.category} / ${status}${state.confirmEditing ? ' / 编辑中' : ''}`;
    $('#btn-edit-garment').hidden = state.confirmEditing;
    $('#btn-cancel-edit').hidden = !state.confirmEditing;
    const save = $('#btn-confirm-save-draft');
    save.hidden = !state.confirmEditing;
    save.classList.toggle('btn-primary', confirmed);
    save.classList.toggle('btn-secondary', !confirmed);
    $('#btn-confirm-approve').hidden = confirmed || !state.confirmEditing;
    markConfirmDirty(false);

    if (!state.confirmEditing) {
      $('#confirm-body').innerHTML = `
        <div class="confirm-visual-col" id="confirm-visual-col">${buildConfirmVisualColInnerHtml(item)}</div>
        ${garmentOverview(item)}`;
      return;
    }

    const s = item.specs || {};
    const c = s.color || {};
    const f = s.fitAndLength || {};
    const fw = s.fabricAndWarmth || {};
    const d = s.details || {};
    const st = s.styling || {};

    const currentSeasons = Array.isArray(fw.seasons) ? fw.seasons : [];
    const currentSwatch = resolveColorHex(item);
    const L = getCategoryFieldLabels(item.category);
    const [regularTemp, extraTemp] = temperatureLabels(item.category);

    $('#confirm-body').innerHTML = `
      <div class="confirm-visual-col" id="confirm-visual-col">
        ${buildConfirmVisualColInnerHtml(item)}
      </div>

      <form class="confirm-form-col" id="confirm-spec-form">
        <div class="spec-section">
          <h4 class="spec-section-title">基本信息</h4>
          <div class="form-grid-2">
            <label class="field">
              <span>衣柜展示名称 *</span>
              <input type="text" name="name" value="${escHtml(item.name)}" required />
            </label>
            <label class="field">
              <span style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <span>品牌</span>
                <button type="button" id="btn-mark-unbranded" style="border:0;background:transparent;color:var(--accent-botanical);font-size:11.5px;padding:0;text-decoration:underline;flex-shrink:0;">设为无品牌/线下自购</button>
              </span>
              <input type="text" name="brand" value="${escHtml(s.brand || '')}" placeholder="如：Arc'teryx 始祖鸟，或无品牌 / 线下自购" />
            </label>
          </div>
          <div class="form-grid-2">
            <label class="field">
              <span>官方款名 / 系列</span>
              <input type="text" name="modelName" value="${escHtml(s.modelName || '')}" placeholder="如：Beta SL GORE-TEX 硬壳" />
            </label>
            <label class="field">
              <span>货号 / 款号（SKU）</span>
              <input type="text" name="sku" value="${escHtml(s.sku || '')}" placeholder="可看水洗标或鞋舌标补充" />
            </label>
          </div>
          <div class="form-grid-3">
            <label class="field">
              <span>一级分类</span>
              <select name="category">
                ${CATEGORIES.map((cat) => `<option value="${cat}" ${item.category === cat ? 'selected' : ''}>${cat}</option>`).join('')}
              </select>
            </label>
            <label class="field">
              <span>细分品类</span>
              <input type="text" name="subCategory" value="${escHtml(s.subCategory || '')}" placeholder="如：三层硬壳冲锋衣 / 慢跑鞋" />
            </label>
            <label class="field">
              <span>穿搭层级</span>
              <select name="layerRole">
                ${LAYER_ROLES.map((lr) => `<option value="${lr}" ${s.layerRole === lr ? 'selected' : ''}>${lr}</option>`).join('')}
              </select>
            </label>
          </div>
        </div>

        <div class="spec-section">
          <h4 class="spec-section-title" data-cat-label="sec2Title">${escHtml(L.sec2Title)}</h4>
          <div class="form-grid-3">
            <label class="field">
              <span data-cat-label="sizeLabel">${escHtml(L.sizeLabel)}</span>
              <input type="text" name="sizeTag" value="${escHtml(f.sizeTag || '')}" placeholder="${escHtml(L.sizePh)}" />
            </label>
            <label class="field">
              <span data-cat-label="lenLabel">${escHtml(L.lenLabel)}</span>
              <input type="number" min="0" step="any" name="lengthCm" value="${f.lengthCm ?? ''}" placeholder="${escHtml(L.lenPh)}" />
            </label>
            <label class="field">
              <span data-cat-label="lenTypeLabel">${escHtml(L.lenTypeLabel)}</span>
              <input type="text" name="lengthType" value="${escHtml(f.lengthType || '')}" placeholder="${escHtml(L.lenTypePh)}" />
            </label>
          </div>
          <div class="form-grid-2">
            <label class="field">
              <span data-cat-label="fitLabel">${escHtml(L.fitLabel)}</span>
              <input type="text" name="fit" value="${escHtml(f.fit || '')}" placeholder="${escHtml(L.fitPh)}" />
            </label>
            <label class="field">
              <span data-cat-label="silLabel">${escHtml(L.silLabel)}</span>
              <input type="text" name="silhouetteNotes" value="${escHtml(f.silhouetteNotes || '')}" placeholder="上身比例和实际穿着感受" />
            </label>
          </div>
        </div>

        <div class="spec-section">
          <h4 class="spec-section-title">材质与温度</h4>
          <div class="form-grid-2">
            <label class="field">
              <span>材质成分</span>
              <input type="text" name="material" value="${escHtml(fw.material || '')}" placeholder="如：85%再生聚酯+15%氨纶 / 3L GORE-TEX" />
            </label>
            <label class="field">
              <span>内里情况（毛圈 / 抓绒 / 充绒 / 网布等）</span>
              <input type="text" name="lining" value="${escHtml(fw.lining || '')}" placeholder="核对实际是否有绒/内胆或鞋内衬材质" />
            </label>
          </div>
          <div class="form-grid-3">
            <div class="field">
              <span>厚度等级</span>
              <input type="hidden" name="thickness" value="${escHtml(fw.thickness || '适中')}" />
              <div class="chip-picker-row" data-thickness-chips>
                ${THICKNESS_LIST.map((th) => `<button type="button" class="choice-chip ${(fw.thickness || '适中') === th ? 'active' : ''}" aria-pressed="${(fw.thickness || '适中') === th}" data-pick-thickness="${escHtml(th)}">${escHtml(th)}</button>`).join('')}
              </div>
            </div>
            <label class="field">
              <span><span data-cat-label="regularTemp">${regularTemp}</span>（°C 最低 / 最高）</span>
              <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px;">
                <input type="number" name="tempMin" value="${fw.tempRangeC?.min ?? ''}" placeholder="最低" />
                <input type="number" name="tempMax" value="${fw.tempRangeC?.max ?? ''}" placeholder="最高" />
              </div>
            </label>
            <label class="field">
              <span><span data-cat-label="extraTemp">${extraTemp}</span>（°C 最低 / 最高）</span>
              <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:6px;">
                <input type="number" name="layerTempMin" value="${fw.layeredTempRangeC?.min ?? ''}" placeholder="最低" />
                <input type="number" name="layerTempMax" value="${fw.layeredTempRangeC?.max ?? ''}" placeholder="最高" />
              </div>
            </label>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <span>适用季节（可多选）</span>
              <input type="hidden" name="seasons" value="${escHtml(currentSeasons.join('/'))}" />
              <div class="chip-picker-row" data-season-chips>
                ${['春', '夏', '秋', '冬'].map((sn) => `<button type="button" class="choice-chip ${currentSeasons.includes(sn) ? 'active' : ''}" aria-pressed="${currentSeasons.includes(sn)}" data-toggle-season="${sn}">${sn}</button>`).join('')}
              </div>
            </div>
            <label class="field">
              <span>克重 / 重量 / 充绒参考</span>
              <input type="text" name="weightOrFill" value="${escHtml(fw.weightOrFill || '')}" placeholder="如：210g/m² 有机棉 / 单只约 320g" />
            </label>
          </div>
          <div class="check-row">
            <label class="toggle-inline"><input type="checkbox" name="windproof" ${fw.windproof ? 'checked' : ''} /><span>防风</span></label>
            <label class="toggle-inline"><input type="checkbox" name="waterResistant" ${fw.waterResistant ? 'checked' : ''} /><span>防泼水 / 防水</span></label>
            <label class="toggle-inline"><input type="checkbox" name="isBlackOuter" ${st.isBlackOuter ? 'checked' : ''} /><span>属于黑色外套（触发留亮色规则）</span></label>
            <label class="toggle-inline"><input type="checkbox" name="isBrightAccent" ${st.isBrightAccent ? 'checked' : ''} /><span>具备提亮作用</span></label>
          </div>
        </div>

        <div class="spec-section">
          <h4 class="spec-section-title">颜色与搭配</h4>
          <div class="form-grid-3">
            <label class="field">
              <span>主色</span>
              <div class="color-input-wrap">
                <span class="color-swatch-dot" style="background:${escHtml(currentSwatch)};"></span>
                <input type="text" name="colorPrimary" value="${escHtml(c.primary || item.color || '')}" />
              </div>
            </label>
            <label class="field">
              <span>辅色 / 拼接色</span>
              <input type="text" name="colorSecondary" value="${escHtml(c.secondary || '')}" />
            </label>
            <label class="field">
              <span>色调明暗分组</span>
              <select name="colorTone">
                ${COLOR_TONES.map((t) => `<option value="${t}" ${c.tone === t ? 'selected' : ''}>${t}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="form-grid-3">
            <label class="field">
              <span data-cat-label="collarLabel">${escHtml(L.collarLabel)}</span>
              <input type="text" name="collar" value="${escHtml(d.collar || '')}" />
            </label>
            <label class="field">
              <span>风格标签（逗号分隔）</span>
              <input type="text" name="styleTags" value="${escHtml((st.styleTags || []).join(', '))}" />
            </label>
            <label class="field">
              <span>正式度</span>
              <select name="formality">
                ${FORMALITIES.map((fm) => `<option value="${fm}" ${st.formality === fm ? 'selected' : ''}>${fm}</option>`).join('')}
              </select>
            </label>
          </div>
          <label class="field">
            <span>搭配建议 / 禁忌</span>
            <textarea name="pairingNotes" rows="2">${escHtml(st.pairingNotes || '')}</textarea>
          </label>
          <label class="field">
            <span>备注（水洗标、采购信息等）</span>
            <textarea name="notes" rows="2">${escHtml(item.notes || '')}</textarea>
          </label>
        </div>
      </form>
    `;


  }

  function collectConfirmFormPayload() {
    const form = $('#confirm-spec-form');
    const fd = new FormData(form);
    const numOrNull = (val) => {
      const s = String(val ?? '').trim();
      return s === '' ? null : Number(s);
    };
    const tMin = numOrNull(fd.get('tempMin'));
    const tMax = numOrNull(fd.get('tempMax'));
    const ltMin = numOrNull(fd.get('layerTempMin'));
    const ltMax = numOrNull(fd.get('layerTempMax'));

    const seasons = String(fd.get('seasons') || '')
      .split(/[/,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const styleTags = String(fd.get('styleTags') || '')
      .split(/[,，、]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const currentItem = state.wardrobe.find((i) => i.id === state.confirmQueueIds[state.confirmIndex]);
    const colorPrimary = String(fd.get('colorPrimary') || '').trim();
    const prevPrimary = String(currentItem?.specs?.color?.primary || currentItem?.color || '').trim();
    const colorPayload = {
      primary: colorPrimary,
      secondary: String(fd.get('colorSecondary') || '').trim(),
      tone: String(fd.get('colorTone') || '深暗中性')
    };
    if (colorPrimary !== prevPrimary) {
      colorPayload.hex = resolveColorHexFromName(colorPrimary);
    }

    return {
      name: String(fd.get('name') || '').trim(),
      category: String(fd.get('category') || '上衣'),
      notes: String(fd.get('notes') || '').trim(),
      specs: {
        brand: String(fd.get('brand') || '').trim(),
        modelName: String(fd.get('modelName') || '').trim(),
        sku: String(fd.get('sku') || '').trim(),
        subCategory: String(fd.get('subCategory') || '').trim(),
        layerRole: String(fd.get('layerRole') || '中层上衣'),
        color: colorPayload,
        fitAndLength: {
          sizeTag: String(fd.get('sizeTag') || '').trim(),
          lengthCm: numOrNull(fd.get('lengthCm')),
          lengthType: String(fd.get('lengthType') || '').trim(),
          fit: String(fd.get('fit') || '').trim(),
          silhouetteNotes: String(fd.get('silhouetteNotes') || '').trim()
        },
        fabricAndWarmth: {
          material: String(fd.get('material') || '').trim(),
          lining: String(fd.get('lining') || '').trim(),
          thickness: String(fd.get('thickness') || '适中'),
          weightOrFill: String(fd.get('weightOrFill') || '').trim(),
          tempRangeC: { min: tMin, max: tMax },
          layeredTempRangeC: ltMin !== null && ltMax !== null ? { min: ltMin, max: ltMax } : null,
          seasons,
          windproof: form.querySelector('[name="windproof"]').checked,
          waterResistant: form.querySelector('[name="waterResistant"]').checked
        },
        details: {
          collar: String(fd.get('collar') || '').trim()
        },
        styling: {
          styleTags,
          formality: String(fd.get('formality') || '日常休闲'),
          isBlackOuter: form.querySelector('[name="isBlackOuter"]').checked,
          isBrightAccent: form.querySelector('[name="isBrightAccent"]').checked,
          pairingNotes: String(fd.get('pairingNotes') || '').trim()
        }
      }
    };
  }

  async function saveWorkbenchItem(approve = false, { silent = false } = {}) {
    const id = state.confirmQueueIds[state.confirmIndex];
    if (!id) return false;
    const form = $('#confirm-spec-form');
    if (!form || state.savingItem) return false;
    const field = form.elements;
    field.name.setCustomValidity(field.name.value.trim() ? '' : '请填写单品名称');
    for (const [low, high] of [['tempMin', 'tempMax'], ['layerTempMin', 'layerTempMax']]) {
      const min = field[low];
      const max = field[high];
      const partial = Boolean(min.value) !== Boolean(max.value);
      min.setCustomValidity(partial && !min.value ? '请补充最低温度，或同时留空' : '');
      max.setCustomValidity(partial && !max.value ? '请补充最高温度，或同时留空'
        : min.valueAsNumber > max.valueAsNumber ? '最高温度不能低于最低温度' : '');
    }
    if (!form.reportValidity()) return false;
    const payload = collectConfirmFormPayload();
    state.savingItem = true;
    try {
      const endpoint = approve ? `/api/wardrobe/${id}/confirm` : `/api/wardrobe/${id}`;
      const method = approve ? 'POST' : 'PATCH';
      const { item } = await api(endpoint, { method, body: JSON.stringify(payload) });
      const idx = state.wardrobe.findIndex((i) => i.id === item.id);
      if (idx !== -1) state.wardrobe[idx] = item;
      markConfirmDirty(false);
      renderAll();

      if (silent) return true;

      if (approve) {
        // Find next still-unconfirmed item in queue (after current, then wrap around)
        const isStillUnconfirmed = (qid) => {
          const found = state.wardrobe.find((i) => i.id === qid);
          return found && found.intakeStatus !== 'confirmed';
        };
        let nextIdx = state.confirmQueueIds.findIndex(
          (qid, qPos) => qPos > state.confirmIndex && isStillUnconfirmed(qid)
        );
        if (nextIdx === -1) {
          nextIdx = state.confirmQueueIds.findIndex((qid) => isStillUnconfirmed(qid));
        }

        if (nextIdx !== -1) {
          showToast(`已确认入库：${item.name}`);
          state.confirmIndex = nextIdx;
          const nextItem = state.wardrobe.find((i) => i.id === state.confirmQueueIds[nextIdx]);
          state.confirmImageView = nextItem?.flatlayImage ? 'flatlay' : 'original';
          renderConfirmWorkbench();
        } else {
          // If this was a batch-review queue and everything is now confirmed, close cleanly!
          const hadMultiple = state.confirmQueueIds.length > 1;
          showToast(hadMultiple ? `已确认入库：${item.name} · 本批已全部核对完成` : `已确认入库：${item.name}`);
          if (hadMultiple) {
            $('#confirm-modal').close();
          } else {
            renderConfirmWorkbench();
          }
        }
      } else {
        showToast('已保存单品修改');
        renderConfirmWorkbench(false);
      }
      return true;
    } catch (err) {
      showToast(err.message, 'error');
      return false;
    } finally {
      state.savingItem = false;
    }
  }

  async function navigateConfirmWorkbench(delta) {
    if (state.savingItem) return;
    const next = state.confirmIndex + delta;
    if (next < 0 || next >= state.confirmQueueIds.length) return;
    if (state.confirmDirty) {
      const ok = await saveWorkbenchItem(false, { silent: true });
      if (!ok) return;
      showToast('已保存当前单品的修改');
    }
    state.confirmIndex = next;
    const item = state.wardrobe.find((i) => i.id === state.confirmQueueIds[state.confirmIndex]);
    state.confirmImageView = item?.flatlayImage ? 'flatlay' : 'original';
    renderConfirmWorkbench();
  }

  /* ---------- Export Modal (Task 3) ---------- */
  async function openExportModal() {
    try {
      const data = await api(`/api/export/wardrobe-context?owner=${state.activeSpace}`, { method: 'GET' });
      state.exportData = data;
      $('#export-modal-title').textContent = `导出${spaceLabel()}衣橱数据`;
      $('#export-api-endpoint').textContent = `本地接口 GET ${location.origin}/api/export/wardrobe-context?owner=${state.activeSpace}`;
      renderExportContent();
      $('#export-modal').showModal();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderExportContent() {
    if (!state.exportData) return;
    $$('#export-mode-tabs .seg-btn').forEach((b) =>
      b.classList.toggle('active', b.dataset.exportTab === state.exportTab)
    );
    $('#export-code-box').textContent =
      state.exportTab === 'prompt'
        ? state.exportData.promptReadyText
        : JSON.stringify(state.exportData, null, 2);
  }

  /* ---------- View 2: Lookbook ---------- */
  function renderLookbook() {
    const scoped = state.outfits.filter((o) => belongsToSpace(o.owner));
    let list = scoped;
    $$('#lookbook-source-tabs .tab-chip').forEach((btn) => setActive(btn, state.lookbookSource === btn.dataset.source));
    if (state.lookbookSource !== 'all') {
      list = list.filter((o) => o.source === state.lookbookSource);
    }
    const q = state.lookbookSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((o) => {
        const hay = [
          o.title,
          o.temperature,
          o.stylingNotes,
          ...(o.itemLabels || []),
          ...(o.missingItems || []).map((m) => m.name)
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    const grid = $('#lookbook-grid');
    $('#lookbook-tools').classList.toggle('is-empty', !scoped.length);
    if (!list.length) {
      grid.innerHTML = scoped.length ? `
        <div class="empty-panel">
          <h3>没有匹配的穿搭</h3>
          <p>换一个关键词，或查看全部搭配。</p>
          <button class="btn btn-secondary" data-action="reset-lookbook" type="button">查看全部</button>
        </div>` : '';
      return;
    }

    grid.innerHTML = list
      .map((o) => {
        const itemChips = (o.itemLabels || [])
          .map((t) => `<span class="item-chip">${escHtml(t)}</span>`)
          .join('');
        const missingChips = (o.missingItems || [])
          .map((m) => `<span class="missing-chip">缺件：${escHtml(m.name)}</span>`)
          .join('');
        const lastWorn = o.wornDates && o.wornDates.length > 0 ? `穿过 ${o.wornDates.length} 次 · 最近 ${o.wornDates[0]}` : '尚未标记穿过';

        const photos = [
          { src: o.linenCoverImage, label: '单品平铺' },
          { src: o.modelTryonImage, label: '上身效果' }
        ].filter((p) => p.src);
        return `
          <article class="lookbook-card" data-outfit-id="${escHtml(o.id)}">
            <div class="swipe-frame ${photos.length === 2 ? '' : 'single'}" data-slide="0">
              <span class="temp-pill">${escHtml(o.temperature)}</span>
              <div class="lookbook-top-right">
                <span class="badge badge-owner">${o.source === 'worn' ? '实穿' : '搭配方案'}</span>
              </div>
              <div class="swipe-track">
                ${photos.map((p) => `<div class="swipe-slide">
                  <img src="${escHtml(p.src)}" alt="${escHtml(o.title)} ${p.label}" loading="lazy" />
                </div>`).join('')}
              </div>
              ${photos.length ? `<button type="button" class="lookbook-zoom" aria-label="查看大图">${icon('zoom')}</button>` : ''}
              ${photos.length === 2 ? `
                <button class="swipe-arrow prev" type="button" aria-label="上一张">${icon('left')}</button>
                <button class="swipe-arrow next" type="button" aria-label="下一张">${icon('right')}</button>
                <div class="swipe-indicator-bar">
                  <button class="slide-tab active" aria-pressed="true" data-goto="0" type="button">单品平铺</button>
                  <button class="slide-tab" aria-pressed="false" data-goto="1" type="button">上身效果</button>
                </div>` : ''}
            </div>

            <div class="lookbook-body">
              <div class="lookbook-head">
                <h3 class="lookbook-title">${escHtml(o.title)}</h3>
              </div>

              ${itemChips || missingChips ? `<div class="chip-list">${itemChips}${missingChips}</div>` : ''}
              ${o.stylingNotes ? `<p class="lookbook-note">${escHtml(o.stylingNotes)}</p>` : ''}

              <div class="lookbook-actions">
                <span class="worn-stamp">${escHtml(lastWorn)}</span>
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-ghost-sm" data-outfit-wear="${escHtml(o.id)}" type="button">今日穿过</button>
                  <button class="btn btn-ghost-sm danger-text" data-outfit-delete="${escHtml(o.id)}" type="button">删除</button>
                </div>
              </div>
            </div>
          </article>
        `;
      })
      .join('');

    bindLookbookSwipes();
  }

  function setCardSlide(frame, idx) {
    const clamped = idx <= 0 ? 0 : 1;
    frame.dataset.slide = String(clamped);
    const track = $('.swipe-track', frame);
    track.style.transform = `translateX(-${clamped * 50}%)`;
    $$('.slide-tab', frame).forEach((btn) => {
      setActive(btn, Number(btn.dataset.goto) === clamped);
    });
  }

  function bindLookbookSwipes() {
    $$('.swipe-frame').forEach((frame) => {
      const zoom = () => {
        const img = $$('.swipe-slide img', frame)[Number(frame.dataset.slide)];
        if (img) openLightbox(img.src, img.alt);
      };
      $('.lookbook-zoom', frame)?.addEventListener('click', zoom);
      let dragged = false;
      frame.addEventListener('click', (e) => {
        if (!dragged && !e.target.closest('button')) zoom();
      });
      if (frame.classList.contains('single')) return;
      const track = $('.swipe-track', frame);
      let startX = 0;
      let startTime = 0;
      let deltaX = 0;
      let dragging = false;

      $('.prev', frame).addEventListener('click', (e) => {
        e.stopPropagation();
        setCardSlide(frame, 0);
      });
      $('.next', frame).addEventListener('click', (e) => {
        e.stopPropagation();
        setCardSlide(frame, 1);
      });
      $$('.slide-tab', frame).forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          setCardSlide(frame, Number(btn.dataset.goto));
        });
      });

      frame.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || !e.isPrimary || e.target.closest('button')) return;
        dragging = true;
        dragged = false;
        startX = e.clientX;
        startTime = e.timeStamp;
        deltaX = 0;
        track.style.transition = 'none';
        frame.setPointerCapture(e.pointerId);
      });

      frame.addEventListener('pointermove', (e) => {
        if (!dragging || !frame.hasPointerCapture(e.pointerId)) return;
        deltaX = e.clientX - startX;
        if (Math.abs(deltaX) > 5) dragged = true;
        const basePct = Number(frame.dataset.slide) * 50;
        const beyondEdge = basePct ? deltaX < 0 : deltaX > 0;
        const offsetPx = beyondEdge ? 0 : Math.sign(deltaX) * Math.min(frame.clientWidth, Math.abs(deltaX));
        track.style.transform = `translateX(calc(-${basePct}% + ${offsetPx}px))`;
      });

      const endDrag = (e) => {
        if (!dragging) return;
        dragging = false;
        track.style.transition = '';
        const current = Number(frame.dataset.slide);
        const speed = Math.abs(deltaX) / Math.max(1, e.timeStamp - startTime);
        const advance = Math.abs(deltaX) > frame.clientWidth * .2 || (Math.abs(deltaX) > 16 && speed > .45);
        setCardSlide(frame, e.type === 'pointerup' && advance ? current - Math.sign(deltaX) : current);
      };

      frame.addEventListener('pointerup', endDrag);
      frame.addEventListener('pointercancel', endDrag);

    });
  }

  /* ---------- View 3: Inspirations ---------- */
  function renderInspirations() {
    const lbl = spaceLabel();
    const list = state.inspirations.filter((i) => belongsToSpace(i.owner));
    const grid = $('#inspiration-grid');
    $('#inspiration-tools').classList.toggle('is-empty', !list.length);
    grid.innerHTML = list
      .map((item) => {
        const tagsHtml = (item.styleTags || [])
          .map((t) => `<span class="item-chip">${escHtml(t)}</span>`)
          .join('');
        const aiBox = item.aiSummary
          ? `<div class="ai-style-box"><strong>风格笔记</strong> ${escHtml(item.aiSummary)}</div>`
          : '';

        return `
          <article class="insp-card" data-insp-id="${escHtml(item.id)}">
            <img src="${escHtml(item.image)}" alt="${lbl}穿搭灵感" loading="lazy" role="button" tabindex="0" data-lightbox-src="${escHtml(item.image)}" />
            <div class="insp-body">
              <div class="insp-top">
                <span class="muted" style="font-size:11.5px;">${item.createdAt ? item.createdAt.slice(0, 10) : ''}</span>
                <button class="slot-del-btn" data-insp-delete="${escHtml(item.id)}" type="button">删除</button>
              </div>
              <input
                type="text"
                class="insp-note-input"
                data-insp-note="${escHtml(item.id)}"
                value="${escHtml(item.note || '')}"
                aria-label="灵感备注" placeholder="记下喜欢的配色或剪裁"
              />
              ${tagsHtml ? `<div class="chip-list">${tagsHtml}</div>` : ''}
              ${aiBox}
            </div>
          </article>
        `;
      })
      .join('');
  }

  /* ---------- View 4: Studio ---------- */
  function renderStudio() {
    const personKey = state.activeSpace;
    const lbl = spaceLabel();
    const m = currentModel();
    if (!m) return;

    $('#studio-model-heading').textContent = `${lbl}模特`;
    const draft = $$('#model-metrics-form input').filter((field) => field.value !== field.defaultValue);

    const hasPersonalBase = Boolean(m.personalCards?.front || m.personalCards?.face);
    const activePreview = m.mode === 'personal'
      ? m.personalCards?.front || m.personalCards?.face || m.defaultModelImage
      : m.defaultModelImage;

    const slotsHtml = MODEL_SLOTS.map((slot) => {
      const imgUrl = m.personalCards?.[slot.key];
      return `
        <div class="card-slot">
          <label class="slot-box ${imgUrl ? 'filled' : ''}" title="点击上传或替换${lbl}${slot.label}">
            ${
              imgUrl
                ? `<img src="${escHtml(imgUrl)}" alt="${lbl} ${slot.label}" />`
                : `<span class="slot-plus" aria-hidden="true">+</span><strong>${slot.label}</strong><span class="muted">${slot.hint}</span>`
            }
            <input type="file" accept="image/*" class="visually-hidden" aria-label="上传${slot.label}" data-card-upload="${personKey}:${slot.key}" />
          </label>
          ${imgUrl ? `<div class="slot-label-row">
            <span>${slot.label}</span>
            <button class="slot-del-btn" data-card-delete="${personKey}:${slot.key}" type="button">移除</button>
          </div>` : ''}
        </div>
      `;
    }).join('');

    $('#model-editor').innerHTML = `
      <div class="model-preview-col">
        <div class="model-portrait-frame">
          <img src="${escHtml(activePreview)}" alt="${lbl}模特" role="button" tabindex="0" data-lightbox-src="${escHtml(activePreview)}" style="cursor:zoom-in;" />
        </div>

        <div class="mode-segment" style="width:100%;">
          <button class="seg-btn ${m.mode === 'default' ? 'active' : ''}" style="flex:1;" data-model-mode="${personKey}:default" type="button">默认形象</button>
          <button class="seg-btn ${m.mode === 'personal' ? 'active' : ''}" style="flex:1;" data-model-mode="${personKey}:personal" ${hasPersonalBase ? '' : 'title="上传正面全身照或脸部特写后即可启用"'} type="button">本人模特卡</button>
        </div>
      </div>

      <div class="cards-col">
        <form id="model-metrics-form" data-person="${personKey}" style="display:flex;flex-direction:column;gap:12px;">
          <div class="model-form-grid">
            <label class="field">
              <span>身高（cm）</span>
              <input type="number" step="0.5" name="heightCm" value="${m.heightCm ?? ''}" placeholder="如：170" />
            </label>
            <label class="field">
              <span>体重（斤，当前合 ${m.weightKg ?? '-'} kg）</span>
              <input type="number" step="0.5" name="weightJin" value="${m.weightJin ?? ''}" placeholder="如：100" />
            </label>
          </div>
          <label class="field">
            <span>身形比例与风格备注</span>
            <input type="text" name="bodyNotes" value="${escHtml(m.bodyNotes || '')}" placeholder="如：高挑纤细、肩线平直、日常偏简约质感" />
          </label>
          <div class="form-row-end">
            <button class="btn btn-primary" type="submit">保存身材参数</button>
          </div>
        </form>

        <div class="consistency-callout">
          <strong>本人模特卡</strong>
          <span>${hasPersonalBase ? '点击照片可替换，补充不同角度可帮助还原身形。' : '上传正面全身照或脸部特写后即可切换。'}</span>
        </div>

        <div class="model-card-slots">${slotsHtml}</div>
      </div>
    `;

    for (const field of draft) $('#model-metrics-form').elements[field.name].value = field.value;

    const bgItems = m.background?.items || [];
    const activeBgId = m.background?.activeId;
    $('#bg-grid').innerHTML = bgItems
      .map((bg) => {
        const isActive = bg.id === activeBgId;
        return `
          <article class="bg-card ${isActive ? 'active' : ''}">
            <div class="bg-thumb">
              <img src="${escHtml(bg.image)}" alt="${escHtml(bg.name)}" role="button" tabindex="0" data-lightbox-src="${escHtml(bg.image)}" style="cursor:zoom-in;" />
              ${isActive ? `<span class="bg-active-tag">当前启用</span>` : ''}
            </div>
            <div class="bg-footer">
              <span class="bg-name" title="${escHtml(bg.name)}">${escHtml(bg.name)}</span>
              <div style="display:flex;gap:6px;flex-shrink:0;">
                ${
                  isActive
                    ? ''
                    : `<button class="btn btn-ghost-sm" data-bg-activate="${escHtml(bg.id)}" type="button">设为背景</button>`
                }
                ${
                  bg.isDefault
                    ? ''
                    : `<button class="btn btn-ghost-sm danger-text" data-bg-delete="${escHtml(bg.id)}" type="button">删除</button>`
                }
              </div>
            </div>
          </article>
        `;
      })
      .join('');
  }

  /* ---------- View 5: Rules & Gaps ---------- */
  function renderRulesAndGaps() {
    const scopedRules = state.rules.filter((r) => belongsToSpace(r.owner));
    const enabledCount = scopedRules.filter((r) => r.enabled).length;
    $('#rules-enabled-count').textContent = `${enabledCount} 条生效`;

    $('#rules-list').innerHTML = scopedRules
      .map(
        (r) => `
        <div class="rule-row ${r.enabled ? '' : 'disabled'}">
          <input class="rule-check" type="checkbox" aria-label="启用 ${escHtml(r.title)}" data-rule-toggle="${escHtml(r.id)}" ${r.enabled ? 'checked' : ''} />
          <div class="rule-main">
            <div class="rule-title-line">
              <strong>${escHtml(r.title)}</strong>
              ${r.source && r.source !== '初始设定' ? `<span class="rule-source">${escHtml(r.source)}</span>` : ''}
            </div>
            <p class="rule-content">${escHtml(r.content)}</p>
          </div>
          <button class="slot-del-btn" data-rule-delete="${escHtml(r.id)}" type="button">删除</button>
        </div>
      `
      )
      .join('');

    const specs = state.studio.imageSpecs || {};
    const apiInfo = state.imageApi;
    $('#engine-summary').textContent = apiInfo?.configured
      ? `${apiInfo.displayName || apiInfo.model} · ${apiInfo.defaultSize || '2K'} · ${apiInfo.watermark ? '含水印' : '无水印'}`
      : '尚未配置生图引擎';
    $('#image-specs-list').innerHTML = `
      <div>
        <dt>单品平铺图</dt>
        <dd>${escHtml(specs.flatlay || '')}</dd>
      </div>
      <div>
        <dt>穿搭封面</dt>
        <dd>${escHtml(specs.lookbookCover || '')}</dd>
      </div>
      <div>
        <dt>上身效果图</dt>
        <dd>${escHtml(specs.modelTryon || '')}</dd>
      </div>
    `;

    $$('#gap-filter-tabs .mini-tab').forEach((btn) => setActive(btn, btn.dataset.gapFilter === state.gapFilter));
    const gaps = state.gaps.filter(
      (g) => belongsToSpace(g.owner) && g.status === state.gapFilter
    );
    const gapsEl = $('#gaps-list');
    if (gaps.length === 0) {
      gapsEl.innerHTML = `<p class="muted">${
        state.gapFilter === 'open' ? '暂无缺件。记录穿搭时填入的缺件也会出现在这里。' : '还没有已购入的单品。'
      }</p>`;
    } else {
      gapsEl.innerHTML = gaps
        .map(
          (g) => `
          <div class="gap-row ${g.status === 'acquired' ? 'acquired' : ''}">
            <input
              class="rule-check"
              type="checkbox"
              aria-label="已购入 ${escHtml(g.name)}"
              data-gap-toggle="${escHtml(g.id)}"
              ${g.status === 'acquired' ? 'checked' : ''}
              title="${g.status === 'acquired' ? '改回待补齐' : '标记已购入'}"
            />
            <div class="gap-main">
              <div class="rule-title-line">
                <span class="gap-name">${escHtml(g.name)}</span>
                <span class="rule-source">${escHtml(g.category)}</span>
              </div>
              ${g.reason ? `<p class="gap-reason">${escHtml(g.reason)}</p>` : ''}
            </div>
            <button class="slot-del-btn" data-gap-delete="${escHtml(g.id)}" type="button">删除</button>
          </div>
        `
        )
        .join('');
    }
  }

  /* ---------- Burst Capture & Batch Upload Modal ---------- */
  function createStagedItem(dataUrl, category = '上衣', brandHint = '') {
    const fits = FIT_OPTIONS[category] || FIT_OPTIONS['上衣'];
    const lens = LENGTH_OPTIONS[category] || LENGTH_OPTIONS['上衣'];
    return {
      uid: `stg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      dataUrl,
      category,
      owner: state.activeSpace,
      intakeMode: state.captureDefaultIntake,
      brandHint,
      sizeHint: '',
      name: '',
      color: '',
      colorTone: '深暗中性',
      thickness: '适中',
      fit: fits[1] || fits[0],
      lengthType: lens[1] || lens[0],
      materials: [],
      notes: '',
      needAiFlatlay: false,
      status: 'pending',
      progress: 0,
      errorMsg: ''
    };
  }

  function updateQueueBadge() {
    const n = state.stagedItems.filter((i) => i.status !== 'done').length;
    $('#queue-count').hidden = !n;
    $('#queue-count').textContent = n;
    $('#btn-quick-pick').title = n ? `继续录入 ${n} 张照片` : '选择本地照片或拖入图片';
  }

  function syncCaptureIntakeButtons() {
    $$('#capture-default-intake .mini-seg').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.intakeMode === state.captureDefaultIntake);
    });
  }

  function openCaptureModal(mode = 'camera') {
    const lbl = spaceLabel();
    $('#capture-modal-title').textContent = '添加单品';
    $('#capture-space-pill').textContent = `${lbl}衣柜`;
    syncCaptureIntakeButtons();
    $('#capture-modal').showModal();
    setCaptureMode(mode);
    renderStagingQueue();
  }

  function closeCaptureModal() {
    if (state.isUploading || state.readingFiles) {
      showToast('正在处理照片，请稍候');
      return;
    }
    stopCamera();
    state.stagedItems = state.stagedItems.filter((i) => i.status !== 'done');
    $('#capture-modal').close();
    $('#staging-grid').replaceChildren();
    updateQueueBadge();
    if (state.stagedItems.length) showToast(`已暂存 ${state.stagedItems.length} 张照片，刷新前可在「添加单品」继续录入`);
  }

  function setCaptureMode(mode) {
    state.captureMode = mode;
    $('#capture-modal').dataset.mode = mode;
    $$('[data-capture-mode]').forEach((b) =>
      b.classList.toggle('active', b.dataset.captureMode === mode)
    );
    if (mode === 'camera') {
      $('#camera-panel').classList.remove('hidden');
      $('#files-panel').classList.add('hidden');
      startCamera();
      $('#btn-shutter').focus({ preventScroll: true });
    } else {
      stopCamera();
      $('#camera-panel').classList.add('hidden');
      $('#files-panel').classList.remove('hidden');
    }
  }

  async function startCamera() {
    const fallback = $('#camera-fallback');
    const loading = $('#camera-loading');
    const video = $('#camera-video');
    fallback.classList.add('hidden');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      loading?.classList.add('hidden');
      fallback.classList.remove('hidden');
      $('#camera-fallback-msg').textContent = '浏览器不支持摄像头，请改用本地照片。';
      return;
    }

    stopCamera();
    loading?.classList.remove('hidden');
    const request = state.cameraRequest;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      if (request !== state.cameraRequest) return;
      state.cameraDevices = devices.filter((d) => d.kind === 'videoinput');
      const selectedDevice = state.cameraDevices[state.cameraDeviceIndex];
      const videoConstraints = selectedDevice
        ? { deviceId: { exact: selectedDevice.deviceId }, width: { ideal: 1280 }, height: { ideal: 1600 } }
        : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 1600 } };

      const stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
      if (request !== state.cameraRequest) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      state.cameraStream = stream;
      video.srcObject = stream;
      video.classList.toggle('mirrored', state.cameraMirrored);
      await video.play();
      loading?.classList.add('hidden');
    } catch (err) {
      if (request !== state.cameraRequest) return;
      stopCamera();
      loading?.classList.add('hidden');
      fallback.classList.remove('hidden');
      $('#camera-fallback-msg').textContent =
        err.name === 'NotAllowedError'
          ? '请在浏览器地址栏允许摄像头权限，或改用本地照片。'
          : '没有检测到可用摄像头。请检查设备，或改用本地照片。';
    }
  }

  function stopCamera() {
    state.cameraRequest += 1;
    $('#camera-loading')?.classList.add('hidden');
    if (state.cameraStream) {
      state.cameraStream.getTracks().forEach((t) => t.stop());
      state.cameraStream = null;
    }
    const video = $('#camera-video');
    if (video) video.srcObject = null;
  }

  function shootCameraFrame() {
    if (state.isUploading || state.readingFiles) return;
    const video = $('#camera-video');
    if (!state.cameraStream || !video.videoWidth) {
      showToast('摄像头尚未就绪，请稍候或改用本地照片', 'error');
      return;
    }
    const canvas = $('#camera-canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (state.cameraMirrored) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);

    const flash = $('#shutter-flash');
    flash.classList.add('flash');
    setTimeout(() => flash.classList.remove('flash'), 120);

    state.stagedItems.push(createStagedItem(dataUrl, '上衣', ''));
    renderStagingQueue();
    const pane = $('.staging-pane');
    pane.scrollTop = pane.scrollHeight;
  }

  async function addFilesToStaging(fileList) {
    if (state.isUploading || state.readingFiles) {
      showToast('请等当前照片处理完成再添加');
      return;
    }
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) {
      showToast('请选择图片文件', 'error');
      return;
    }
    state.readingFiles = true;
    renderStagingQueue();
    for (const file of files) {
      try {
        const { dataUrl } = await readFileAsCompressedDataUrl(file);
        const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/^(IMG|PXL|DSC|MMEXPORT|WX_CAMERA)[_-]?\d+.*/i, '');
        const hint = cleanName.length > 0 && cleanName.length <= 24 ? cleanName : '';
        state.stagedItems.push(createStagedItem(dataUrl, guessCategory(file.name), hint));
      } catch {
        showToast(`跳过无法读取的文件：${file.name}`, 'error');
      }
    }
    state.readingFiles = false;
    renderStagingQueue();
    $('.staging-pane').scrollTop = $('.staging-pane').scrollHeight;
  }

  function renderStagingQueue() {
    updateQueueBadge();
    const items = state.stagedItems;
    const pendingCount = items.filter((i) => i.status === 'pending' || i.status === 'error').length;
    const doneCount = items.filter((i) => i.status === 'done').length;

    $('#staging-count').textContent = String(items.length);
    $('#staging-empty').classList.toggle('hidden', items.length > 0);

    const busy = state.isUploading || state.readingFiles;
    const startBtn = $('#btn-start-upload');
    const allDone = doneCount > 0 && !pendingCount;
    $('#capture-modal').classList.toggle('has-files', items.length > 0);
    $('#btn-clear-staging').disabled = busy || !items.length;
    $('#btn-cancel-capture').textContent = pendingCount ? '稍后继续' : '关闭';
    $('#btn-cancel-capture').hidden = allDone;
    $$('#btn-add-more-files, #btn-trigger-file-input, #btn-shutter, #btn-cancel-capture, #close-capture-modal, [data-capture-mode], [data-intake-mode]')
      .forEach((btn) => { btn.disabled = busy; });
    startBtn.disabled = busy || !items.length;
    startBtn.textContent = state.readingFiles ? '读取中…' : state.isUploading ? '正在保存…'
      : allDone ? '返回衣柜' : pendingCount ? `保存 ${pendingCount} 件` : '保存单品';
    if (!state.isUploading) {
      $('#upload-progress-counter').textContent = `${doneCount} / ${items.length}`;
      $('#upload-progress-counter').hidden = !items.length;
      $('.progress-track').hidden = !items.length;
      const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;
      $('#upload-progress-fill').style.width = `${pct}%`;
      const direct = items.filter((i) => i.status === 'done' && i.intakeMode === 'manual_direct').length;
      const summary = [direct && `${direct} 件已入库`, doneCount > direct && `${doneCount - direct} 件待识别`].filter(Boolean);
      $('#upload-progress-label').textContent = state.readingFiles ? '正在读取照片…'
        : !items.length ? `照片将保存到${spaceLabel()}衣柜`
        : allDone ? summary.join('，') : `待保存 ${pendingCount} 件，请核对分类和录入方式`;
    }

    $('#staging-grid').innerHTML = items
      .map((item, idx) => {
        const isManual = item.intakeMode === 'manual_direct';
        const statusClass =
          item.status === 'done'
            ? 'is-done'
            : item.status === 'uploading'
            ? 'is-uploading'
            : item.status === 'error'
            ? 'is-error'
            : '';
        const statusText =
          item.status === 'done'
            ? isManual
              ? '已直接入库 ✓'
              : '已保存 ✓（待检索）'
            : item.status === 'uploading'
            ? '正在保存…'
            : item.status === 'error'
            ? item.errorMsg || '保存失败，可重试'
            : isManual
            ? '保存后直接入库'
            : '保存后进入待识别列表';
        const locked = busy || item.status === 'done';

        const catBtns = CATEGORIES.map(
          (cat) => `
          <button
            class="cat-pick ${item.category === cat ? 'active' : ''}"
            data-stg-cat="${item.uid}:${cat}"
            type="button"
            ${locked ? 'disabled' : ''}
          >${cat}</button>
        `
        ).join('');

        const fitOpts = FIT_OPTIONS[item.category] || FIT_OPTIONS['上衣'];
        const lenOpts = LENGTH_OPTIONS[item.category] || LENGTH_OPTIONS['上衣'];

        const manualFields = isManual
          ? `
            <div class="staged-manual-box">
              <div class="staged-meta-row">
                <input class="staged-name-input" data-stg-field="${item.uid}:name" value="${escHtml(item.name)}" aria-label="单品名称" placeholder="名称，如深灰直筒裤" ${locked ? 'disabled' : ''} />
                <input class="staged-name-input" style="width:68px;flex:none;" data-stg-field="${item.uid}:color" value="${escHtml(item.color)}" placeholder="颜色" ${locked ? 'disabled' : ''} />
              </div>

              <span class="staged-mini-label">厚度（自动推算适穿温度）</span>
              <div class="staged-thickness-grid">
                ${THICKNESS_LIST.map(
                  (th) => `<button class="mini-chip-btn ${item.thickness === th ? 'active' : ''}" data-stg-thickness="${item.uid}:${th}" type="button" ${locked ? 'disabled' : ''}>${th}</button>`
                ).join('')}
              </div>

              <div class="staged-select-row">
                <select class="staged-select" data-stg-select="${item.uid}:fit" aria-label="版型" ${locked ? 'disabled' : ''}>
                  ${fitOpts.map((o) => `<option value="${o}" ${item.fit === o ? 'selected' : ''}>${o}</option>`).join('')}
                </select>
                <select class="staged-select" data-stg-select="${item.uid}:lengthType" aria-label="长度类型" ${locked ? 'disabled' : ''}>
                  ${lenOpts.map((o) => `<option value="${o}" ${item.lengthType === o ? 'selected' : ''}>${o}</option>`).join('')}
                </select>
              </div>

              <div class="staged-select-row">
                <select class="staged-select" data-stg-select="${item.uid}:colorTone" aria-label="色调" ${locked ? 'disabled' : ''}>
                  ${COLOR_TONES.map((t) => `<option value="${t}" ${item.colorTone === t ? 'selected' : ''}>${t}</option>`).join('')}
                </select>
                <input class="staged-name-input" data-stg-field="${item.uid}:sizeHint" value="${escHtml(item.sizeHint)}" placeholder="尺码（可选）" ${locked ? 'disabled' : ''} />
              </div>

              <span class="staged-mini-label">材质 / 内里（可多选）</span>
              <div class="staged-mat-chips">
                ${QUICK_MATERIALS.map(
                  (mat) => `<button class="mini-chip-btn ${item.materials.includes(mat) ? 'active' : ''}" data-stg-mat="${item.uid}:${mat}" type="button" ${locked ? 'disabled' : ''}>${mat}</button>`
                ).join('')}
              </div>

              <textarea class="staged-notes-input" rows="2" data-stg-field="${item.uid}:notes" placeholder="补充描述（如：线下实体店买的，垂感好，带微绒，适合搭黑外套）" ${locked ? 'disabled' : ''}>${escHtml(item.notes)}</textarea>

              <label class="staged-checkbox">
                <input type="checkbox" data-stg-check="${item.uid}:needAiFlatlay" ${item.needAiFlatlay ? 'checked' : ''} ${locked ? 'disabled' : ''} />
                <span>标记为待生成 AI 白底图</span>
              </label>
            </div>
          `
          : `
            <div class="staged-meta-row">
              <input
                class="staged-name-input"
                data-stg-field="${item.uid}:brandHint"
                value="${escHtml(item.brandHint)}"
                aria-label="品牌或货号" placeholder="品牌或货号（选填）"
                ${locked ? 'disabled' : ''}
              />
              <input
                class="staged-name-input"
                style="width:74px;flex:none;"
                data-stg-field="${item.uid}:sizeHint"
                value="${escHtml(item.sizeHint)}"
                aria-label="尺码" placeholder="尺码"
                ${locked ? 'disabled' : ''}
              />
            </div>
          `;

        return `
          <div class="staged-card ${statusClass}" data-stg-card="${item.uid}">
            <div class="staged-thumb">
              <img src="${item.dataUrl}" alt="待上传衣服 #${idx + 1}" />
              <span class="staged-index">#${idx + 1}</span>
              ${
                locked
                  ? ''
                  : `<button class="staged-remove" data-stg-remove="${item.uid}" type="button" title="删掉拍错的">&times;</button>`
              }
            </div>
            <div class="staged-controls">
              <div class="staged-mode-row">
                <button class="staged-mode-btn ${!isManual ? 'active' : ''}" data-stg-mode="${item.uid}:brand_research" type="button" ${locked ? 'disabled' : ''}>品牌检索</button>
                <button class="staged-mode-btn ${isManual ? 'active' : ''}" data-stg-mode="${item.uid}:manual_direct" type="button" ${locked ? 'disabled' : ''}>手动录入</button>
              </div>
              <div class="cat-chip-grid">${catBtns}</div>
              ${manualFields}
              <div class="staged-status-bar">
                <span class="staged-status-text">${escHtml(statusText)}</span>
                <div class="mini-progress-track">
                  <div class="mini-progress-fill" style="width:${item.progress}%"></div>
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  async function runSequentialUpload() {
    if (state.isUploading || state.readingFiles) return;
    const todo = state.stagedItems.filter((i) => i.status === 'pending' || i.status === 'error');
    if (todo.length === 0) {
      if (state.stagedItems.length > 0 && state.stagedItems.every((i) => i.status === 'done')) {
        closeCaptureModal();
      }
      return;
    }

    state.isUploading = true;
    renderStagingQueue();

    const total = state.stagedItems.length;
    let completed = state.stagedItems.filter((i) => i.status === 'done').length;

    for (const item of todo) {
      item.status = 'uploading';
      item.progress = 35;
      $('#upload-progress-label').textContent = `正在保存第 ${completed + 1} / ${total} 件（${item.category}）…`;
      $('#upload-progress-counter').textContent = `${completed} / ${total}`;
      renderStagingQueue();

      try {
        const mats = item.materials || [];
        const hasFleece = mats.includes('加绒/抓绒');
        const mainMats = mats.filter((m) => m !== '加绒/抓绒');
        const res = await api('/api/wardrobe/upload', {
          method: 'POST',
          body: JSON.stringify({
            imageDataUrl: item.dataUrl,
            category: item.category,
            owner: item.owner,
            intakeMode: item.intakeMode,
            brandHint: item.intakeMode === 'manual_direct' ? '' : item.brandHint,
            sizeHint: item.sizeHint,
            name: item.name,
            color: item.color,
            colorTone: item.colorTone,
            thickness: item.thickness,
            fit: item.fit,
            lengthType: item.lengthType,
            material: mainMats.join(' / '),
            lining: hasFleece ? '内里加绒/抓绒' : '',
            windproof: mats.includes('冲锋防风'),
            waterResistant: mats.includes('冲锋防风'),
            notes: item.notes,
            needAiFlatlay: item.needAiFlatlay
          })
        });
        item.status = 'done';
        item.progress = 100;
        completed += 1;
        if (!state.wardrobe.some((i) => i.id === res.item.id)) state.wardrobe.unshift(res.item);
        const pct = Math.round((completed / total) * 100);
        $('#upload-progress-fill').style.width = `${pct}%`;
        $('#upload-progress-counter').textContent = `${completed} / ${total}`;
        renderSpaceChrome();
        renderWardrobe();
      } catch (err) {
        item.status = 'error';
        item.progress = 0;
        item.errorMsg = err.message || '保存失败';
      }
      renderStagingQueue();
    }

    state.isUploading = false;
    const failed = state.stagedItems.filter((i) => i.status === 'error').length;
    if (failed === 0) {
      setCaptureMode('files');
      resetFilters();
      state.wardrobeSort = 'newest';
      renderWardrobe();
      window.scrollTo(0, 0);
      showToast(`已保存至${spaceLabel()}衣柜`);
    } else {
      showToast(`${completed} 件已保存，${failed} 件失败可点击重试`, 'error');
    }
    renderStagingQueue();
  }

  /* ---------- Outfit Create Modal ---------- */
  function openOutfitModal() {
    $('#create-outfit-form').reset();
    state.outfitDirty = false;
    $('#outfit-modal-title').textContent = `记录穿搭 · ${spaceLabel()}空间`;
    const items = state.wardrobe.filter((i) => belongsToSpace(i.owner));
    $('#outfit-wardrobe-picker').innerHTML = items.map((item) => {
      const src = item.flatlayImage || item.originalImage;
      return `
        <button type="button" class="picker-chip" data-pick-item="${escHtml(item.id)}" data-pick-label="${escHtml(item.name)}"
          title="${escHtml(item.name)}" aria-pressed="false">
          ${src ? `<img class="${item.flatlayImage ? 'is-flatlay' : ''}" src="${escHtml(src)}" alt="" loading="lazy" />` : icon('photo')}
          <span>${escHtml(item.name)}</span>
          ${icon('check')}
        </button>`;
    }).join('');
    $('#picker-empty').textContent = items.length ? '没有匹配的单品' : '衣柜里还没有单品，可以只保存穿搭照片。';
    updateOutfitPicker();
    $('#outfit-modal').showModal();
  }

  function updateOutfitPicker() {
    const query = $('#picker-search').value;
    const buttons = $$('#outfit-wardrobe-picker .picker-chip');
    for (const btn of buttons) {
      const item = state.wardrobe.find((i) => i.id === btn.dataset.pickItem);
      btn.hidden = !item || !matchesGarment(item, query);
    }
    $('#picker-empty').hidden = buttons.some((btn) => !btn.hidden);
    $('#picked-count').textContent = `已选 ${buttons.filter((btn) => btn.classList.contains('selected')).length} 件`;
  }

  function clearPhotoPreview(label) {
    const img = $('img', label);
    if (img) {
      URL.revokeObjectURL(img.src);
      img.remove();
    }
  }

  /* ---------- Lightbox ---------- */
  function openLightbox(src, caption = '') {
    $('#lightbox-img').src = src;
    $('#lightbox-caption').textContent = caption;
    $('#lightbox-modal').showModal();
  }

  function askBefore(title, message, accept = '删除', danger = true) {
    const dialog = $('#decision-modal');
    $('#decision-title').textContent = title;
    $('#decision-text').textContent = message;
    $('#decision-accept').className = danger ? 'btn btn-danger' : 'btn btn-primary';
    $('#decision-accept').textContent = accept;
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise((resolve) => {
      dialog.addEventListener('close', () => resolve(dialog.returnValue === 'accept'), { once: true });
    });
  }

  async function canChangeSpace() {
    const form = $('#model-metrics-form');
    const changed = form && $$('input', form).some((field) => field.value !== field.defaultValue);
    const pending = changed || $('#new-rule-title').value || $('#new-rule-content').value ||
      $('#new-gap-name').value || $('#new-gap-reason').value;
    return !pending || askBefore('切换衣橱空间？', '当前空间仍有未保存的修改，切换后会丢失这些内容。', '放弃并切换');
  }

  function isOutfitFormDirty() {
    if (!$('#outfit-modal').open) return false;
    const hasText = ['#outfit-title', '#outfit-temp', '#outfit-missing', '#outfit-notes']
      .some((sel) => Boolean($(sel)?.value.trim()));
    const hasFile = Boolean($('#outfit-linen-file')?.files?.length || $('#outfit-tryon-file')?.files?.length);
    const hasPicked = $$('#outfit-wardrobe-picker .picker-chip.selected').length > 0;
    return hasText || hasFile || hasPicked;
  }

  async function requestClose(dialog) {
    if (dialog.id === 'capture-modal') return closeCaptureModal();
    if (dialog.id === 'confirm-modal') {
      if (state.savingItem) return;
      if (state.confirmDirty && !await askBefore('放弃单品修改？', '未保存的修改将丢失。取消后可以继续编辑。', '放弃修改')) return;
      markConfirmDirty(false);
    }
    if (dialog.id === 'outfit-modal') {
      if ($('#create-outfit-form [type=submit]').disabled) return;
      if (isOutfitFormDirty() && !await askBefore('放弃这套穿搭？', '已选的图片和关联单品尚未保存。', '放弃记录')) return;
    }
    dialog.close();
  }

  /* ---------- Event Wiring ---------- */
  function bindEvents() {
    document.addEventListener('pointerdown', () => { document.documentElement.dataset.input = 'pointer'; }, true);
    document.addEventListener('keydown', () => { document.documentElement.dataset.input = 'keyboard'; }, true);
    document.addEventListener('click', (e) => {
      for (const menu of $$('.menu[open]')) {
        if (!menu.contains(e.target) || e.target.closest('[data-close-menu]')) {
          menu.open = false;
          if (e.target.closest('[data-close-menu]')) $('summary', menu).focus();
        }
      }
    });
    $$('.space-tab').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const nextSpace = btn.dataset.space;
        $('.space-switcher').open = false;
        $('#space-choice').focus();
        if (nextSpace === state.activeSpace) return;
        if (!await canChangeSpace()) return;
        state.activeSpace = nextSpace;
        localStorage.setItem('wardrobe_active_space', nextSpace);
        resetFilters();
        state.flippedCardIds.clear();
        for (const item of state.wardrobe) garmentNodes.delete(item);
        state.lookbookSource = 'all';
        state.lookbookSearch = '';
        state.gapFilter = 'open';
        $('#lookbook-search').value = '';
        $$('#lookbook-source-tabs .tab-chip').forEach((t) => setActive(t, t.dataset.source === 'all'));
        $$('#gap-filter-tabs .mini-tab').forEach((t) => setActive(t, t.dataset.gapFilter === 'open'));
        for (const btn of $$('[data-add-form]')) {
          const form = document.getElementById(btn.getAttribute('aria-controls'));
          form.reset();
          toggleAddForm(form, false);
        }
        $('#model-editor').replaceChildren();
        closeEngineSettings();
        api('/api/studio/active-person', {
          method: 'PATCH',
          body: JSON.stringify({ person: nextSpace })
        }).catch(() => showToast('切换已在本页生效，本地服务暂时未同步', 'error'));
        renderAll();
        window.scrollTo(0, 0);
      });
    });

    $$('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.currentView = btn.dataset.view;
        $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${state.currentView}`));
        renderAll();
        window.scrollTo(0, 0);
      });
    });

    function showFilteredWardrobe() {
      renderWardrobe();
      if (!window.scrollY) return;
      const gap = $('#wardrobe-grid').getBoundingClientRect().top - $('.wardrobe-toolbar').getBoundingClientRect().bottom;
      if (gap < -1) window.scrollBy(0, gap);
    }

    $('#wardrobe-category-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      state.wardrobeCategory = btn.dataset.cat;
      showFilteredWardrobe();
    });

    $('#wardrobe-search').addEventListener('input', (e) => {
      state.wardrobeSearch = e.target.value;
      showFilteredWardrobe();
    });

    const tempInput = $('#wardrobe-temp-input');
    const range = $('#temp-range');
    $('.scale-marks').innerHTML = Array.from({ length: range.max - range.min + 1 }, (_, n) => {
      const degrees = Number(range.min) + n;
      if (degrees % 10 === 0) return `<i class="major"><span>${degrees}</span></i>`;
      return degrees % 5 === 0 ? '<i class="middle"></i>' : '<i></i>';
    }).join('');
    function applyTemperature(value) {
      if (value === state.wardrobeTempC) return;
      state.wardrobeTempC = value;
      showFilteredWardrobe();
    }
    function slideTemperature() {
      tempInput.value = range.value;
      applyTemperature(range.valueAsNumber);
    }
    range.addEventListener('input', slideTemperature);
    range.addEventListener('click', slideTemperature);
    tempInput.addEventListener('input', () => {
      if (tempInput.validity.valid) applyTemperature(tempInput.value === '' ? null : tempInput.valueAsNumber);
    });
    tempInput.addEventListener('blur', () => {
      tempInput.value = state.wardrobeTempC ?? '';
    });
    tempInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && tempInput.reportValidity()) tempInput.blur();
    });
    $('#btn-clear-temp').addEventListener('click', () => {
      tempInput.value = '';
      applyTemperature(null);
    });

    $('#wardrobe-filters').innerHTML = Object.entries(FILTERS).map(([key, group]) => `
      <fieldset class="refine-group">
        <legend>${group.title}</legend>
        ${['', ...group.choices].map((choice) =>
          `<button class="choice-chip" type="button" data-filter="${key}" value="${choice}">${choice || '全部'}</button>`
        ).join('')}
      </fieldset>`).join('');
    $('#wardrobe-filters').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-filter]');
      if (!btn) return;
      const key = btn.dataset.filter;
      if (btn.value && state.filters[key] !== btn.value) state.filters[key] = btn.value;
      else delete state.filters[key];
      showFilteredWardrobe();
    });
    $('#btn-clear-more').addEventListener('click', () => {
      state.filters = {};
      showFilteredWardrobe();
    });
    $('#btn-clear-filters').addEventListener('click', () => {
      resetFilters();
      showFilteredWardrobe();
    });
    $('#active-filters').addEventListener('click', (e) => {
      const key = e.target.closest('[data-clear-filter]')?.dataset.clearFilter;
      if (!key) return;
      delete state.filters[key];
      showFilteredWardrobe();
    });

    $('#btn-copy-outfit-prompt')?.addEventListener('click', async () => {
      const t = state.wardrobeTempC;
      const lbl = spaceLabel();
      const text = `今天 ${t}°C，请按${lbl}衣柜的最新结构化档案和全部搭配规则，直接给我配好一整套穿搭（单品颜色版型严格对照衣柜标准图）。`;
      try {
        await navigator.clipboard.writeText(text);
        showToast(`已复制「今天 ${t}°C 穿什么」提问指令`);
      } catch {
        showToast(`可直接问我：今天 ${t}°C ${lbl}穿什么`);
      }
    });

    $('.sort-menu')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sort]');
      if (!btn) return;
      state.wardrobeSort = btn.dataset.sort;
      showFilteredWardrobe();
    });

    $('#wardrobe-density-toggle')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-density]');
      if (!btn) return;
      state.wardrobeDensity = btn.dataset.density;
      localStorage.setItem('wardrobe_density', state.wardrobeDensity);
      renderWardrobe();
      $('.density-btn:not(.active)').focus({ preventScroll: true });
    });

    $('#btn-open-capture').addEventListener('click', () => openCaptureModal('camera'));
    $('#btn-quick-pick').addEventListener('click', () => openCaptureModal('files'));
    $('#btn-open-export').addEventListener('click', openExportModal);

    $('#btn-copy-research-prompt').addEventListener('click', async () => {
      const lbl = spaceLabel();
      const pendingRes = state.wardrobe.filter(
        (i) => belongsToSpace(i.owner) && i.intakeStatus === 'pending_research'
      );
      const pendingAiFlat = state.wardrobe.filter(
        (i) => belongsToSpace(i.owner) && i.intakeStatus !== 'pending_research' && i.imageSource === 'needs_ai_flatlay'
      );
      const segments = [];
      if (pendingRes.length > 0) {
        segments.push(
          `请检索${lbl}衣柜里新上传的 ${pendingRes.length} 件待识别衣服，查清品牌款型、货号、实际衣长、材质、厚度、内里和适穿温度；商品图务必先联网找官方白底商品原图，实在找不到合适官图时才兜底 AI 生图，完成后写入待确认队列`
        );
      }
      if (pendingAiFlat.length > 0) {
        segments.push(
          `另外帮我把${lbl}衣柜里 ${pendingAiFlat.length} 件线下无品牌单品（已填好参数）转成柔和纯白底哑光平铺图`
        );
      }
      const text = (segments.join('；') || `请处理${lbl}衣柜待处理单品`) + '。';
      try {
        await navigator.clipboard.writeText(text);
        showToast('已复制检索工作流指令，直接发给我即可');
      } catch {
        showToast(`请在对话里告诉我：检索${lbl}新上传的衣服规格并出白底图`);
      }
    });

    $('#btn-open-confirm-workbench').addEventListener('click', () => {
      const ids = state.wardrobe
        .filter((i) => belongsToSpace(i.owner) && i.intakeStatus === 'awaiting_confirm')
        .map((i) => i.id);
      openConfirmWorkbench(ids, 0);
    });

    for (const gallery of [$('#wardrobe-grid'), $('#outfit-wardrobe-picker')]) {
      gallery.addEventListener('load', (e) => matchPhotoBackdrop(e.target), true);
    }
    $('#wardrobe-grid').addEventListener('error', (e) => {
      const img = e.target;
      const card = img.closest('[data-garment-id]');
      if (!card || img.tagName !== 'IMG') return;
      const item = state.wardrobe.find((i) => i.id === card.dataset.garmentId);
      const stage = img.parentElement;
      if (item?.originalImage && stage.classList.contains('is-flatlay')) {
        stage.classList.remove('is-flatlay');
        img.src = item.originalImage;
      } else {
        img.outerHTML = `<span class="muted">${icon('photo')} 暂无图片</span>`;
      }
    }, true);
    $('#wardrobe-grid').addEventListener('click', async (e) => {
      const flipBtn = e.target.closest('[data-card-flip]');
      if (flipBtn) {
        e.stopPropagation();
        const id = flipBtn.dataset.cardFlip;
        if (state.flippedCardIds.has(id)) state.flippedCardIds.delete(id);
        else state.flippedCardIds.add(id);
        const stage = flipBtn.closest('.garment-stage');
        const img = $('img', stage);
        const item = state.wardrobe.find((i) => i.id === id);
        const original = state.flippedCardIds.has(id);
        setActive(flipBtn, original);
        flipBtn.textContent = original ? '看商品图' : '看实拍';
        stage.classList.toggle('is-flatlay', !original);
        if (img && item) {
          img.style.filter = '';
          img.classList.remove('studio-tone');
          img.src = original ? item.originalImage : item.flatlayImage;
        }
        return;
      }

      const wearBtn = e.target.closest('[data-card-wear]');
      if (wearBtn) {
        e.stopPropagation();
        const id = wearBtn.dataset.cardWear;
        wearBtn.disabled = true;
        try {
          const { item } = await api(`/api/wardrobe/${id}/wear`, { method: 'POST' });
          const idx = state.wardrobe.findIndex((i) => i.id === item.id);
          if (idx !== -1) state.wardrobe[idx] = item;
          if (state.wardrobeSort === 'least_worn') renderWardrobe();
          else {
            $('span', wearBtn).textContent = `${item.wearCount} 次`;
            wearBtn.setAttribute('aria-label', `记录穿着，已穿 ${item.wearCount} 次`);
          }
          showToast(`已记录穿着，共 ${item.wearCount} 次`);
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          wearBtn.disabled = false;
        }
        return;
      }

      const actionBtn = e.target.closest('[data-action]');
      if (actionBtn) {
        if (actionBtn.dataset.action === 'open-camera') openCaptureModal('camera');
        if (actionBtn.dataset.action === 'open-files') openCaptureModal('files');
        if (actionBtn.dataset.action === 'retry') loadBootstrap();
        if (actionBtn.dataset.action === 'reset-filters') {
          resetFilters();
          showFilteredWardrobe();
        }
        return;
      }

      const card = e.target.closest('[data-garment-id]');
      if (card) {
        const clickedId = card.dataset.garmentId;
        const queueIds = state.lastRenderedWardrobeIds.length
          ? state.lastRenderedWardrobeIds.slice()
          : state.wardrobe.filter((i) => belongsToSpace(i.owner)).map((i) => i.id);
        const startIdx = Math.max(0, queueIds.indexOf(clickedId));
        openConfirmWorkbench(queueIds, startIdx);
      }
    });

    // Confirmation Workbench interactions
    $('#close-confirm-modal').addEventListener('click', () => requestClose($('#confirm-modal')));
    $('#btn-edit-garment').addEventListener('click', () => {
      renderConfirmWorkbench(true);
      $('#confirm-spec-form [name="name"]').focus();
    });
    $('#btn-cancel-edit').addEventListener('click', async () => {
      if (state.savingItem) return;
      if (state.confirmDirty && !await askBefore('放弃单品修改？', '将恢复到上一次保存的内容。', '放弃修改')) return;
      renderConfirmWorkbench(false);
      $('#btn-edit-garment').focus();
    });
    $('#confirm-body').addEventListener('submit', (e) => e.preventDefault());
    $('#btn-confirm-prev').addEventListener('click', () => navigateConfirmWorkbench(-1));
    $('#btn-confirm-next').addEventListener('click', () => navigateConfirmWorkbench(1));
    $('#btn-confirm-save-draft').addEventListener('click', () => saveWorkbenchItem(false));
    $('#btn-confirm-approve').addEventListener('click', () => saveWorkbenchItem(true));

    $('#confirm-body').addEventListener('input', (e) => {
      if (e.target.closest('#confirm-spec-form')) {
        if (e.target.name === 'colorPrimary') {
          const dot = e.target.closest('.color-input-wrap')?.querySelector('.color-swatch-dot');
          if (dot) dot.style.background = resolveColorHexFromName(e.target.value);
        }
        markConfirmDirty(true);
      }
    });

    $('#btn-confirm-all-batch').addEventListener('click', async () => {
      if (!await askBefore('批量确认入库？', `这会将${spaceLabel()}衣柜中所有待核对的单品标记为已确认。`, '确认入库', false)) return;
      if (state.confirmDirty && !await saveWorkbenchItem(false, { silent: true })) return;
      try {
        const res = await api('/api/wardrobe/confirm-all', {
          method: 'POST',
          body: JSON.stringify({ owner: state.activeSpace })
        });
        await loadBootstrap(true);
        $('#confirm-modal').close();
        showToast(`已批量确认入库 ${res.confirmedCount} 件衣物`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('#btn-confirm-delete').addEventListener('click', async () => {
      const id = state.confirmQueueIds[state.confirmIndex];
      const item = state.wardrobe.find((i) => i.id === id);
      if (!item || state.savingItem || !await askBefore('删除这件单品？', `「${item.name}」及其照片会从衣柜移除，删除后无法恢复。`)) return;
      try {
        await api(`/api/wardrobe/${id}`, { method: 'DELETE' });
        state.wardrobe = state.wardrobe.filter((i) => i.id !== id);
        state.confirmQueueIds = state.confirmQueueIds.filter((qid) => qid !== id);
        renderAll();
        if (!state.confirmQueueIds.length) {
          $('#confirm-modal').close();
        } else {
          state.confirmIndex = Math.min(state.confirmIndex, state.confirmQueueIds.length - 1);
          const next = state.wardrobe.find((i) => i.id === state.confirmQueueIds[state.confirmIndex]);
          state.confirmImageView = next?.flatlayImage ? 'flatlay' : 'original';
          renderConfirmWorkbench();
        }
        showToast('已删除该衣物');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('#confirm-body').addEventListener('click', async (e) => {
      const toggle = e.target.closest('[data-confirm-img]');
      if (toggle) {
        if (toggle.disabled) return;
        state.confirmImageView = toggle.dataset.confirmImg;
        updateConfirmVisualStageOnly();
        return;
      }
      if (e.target.id === 'btn-mark-unbranded') {
        const brandInput = $('#confirm-spec-form input[name="brand"]');
        if (brandInput) {
          brandInput.value = '无品牌 / 线下自购';
          markConfirmDirty(true);
          showToast('已设为无品牌，保存后生效');
        }
        return;
      }
      if (e.target.id === 'btn-fetch-official-img') {
        const id = state.confirmQueueIds[state.confirmIndex];
        const urlVal = ($('#confirm-official-url')?.value || '').trim();
        if (!urlVal) {
          showToast('请先粘贴官方商品图链接', 'error');
          return;
        }
        e.target.disabled = true;
        e.target.textContent = '拉取中…';
        try {
          const { item } = await api(`/api/wardrobe/${id}/fetch-image`, {
            method: 'POST',
            body: JSON.stringify({ imageUrl: urlVal })
          });
          const idx = state.wardrobe.findIndex((i) => i.id === item.id);
          if (idx !== -1) state.wardrobe[idx] = item;
          renderAll();
          refreshConfirmVisualColOnly(item);
          showToast('已拉取并保存官方白底商品图');
        } catch (err) {
          showToast(err.message, 'error');
          e.target.disabled = false;
          e.target.textContent = '拉取官图';
        }
        return;
      }
      const pickThickness = e.target.closest('[data-pick-thickness]');
      if (pickThickness) {
        const val = pickThickness.dataset.pickThickness;
        const hidden = $('#confirm-spec-form input[name="thickness"]');
        if (hidden) hidden.value = val;
        $$('#confirm-spec-form [data-pick-thickness]').forEach((b) =>
          setActive(b, b === pickThickness)
        );
        markConfirmDirty(true);
        return;
      }
      const toggleSeason = e.target.closest('[data-toggle-season]');
      if (toggleSeason) {
        setActive(toggleSeason, !toggleSeason.classList.contains('active'));
        const activeSeasons = $$('#confirm-spec-form [data-toggle-season].active').map(
          (b) => b.dataset.toggleSeason
        );
        const hidden = $('#confirm-spec-form input[name="seasons"]');
        if (hidden) hidden.value = activeSeasons.join('/');
        markConfirmDirty(true);
        return;
      }
      if (e.target.id === 'btn-generate-seedream-flatlay') {
        const id = state.confirmQueueIds[state.confirmIndex];
        if (!id) return;
        const extraInstruction = ($('#confirm-seedream-note')?.value || '').trim();
        e.target.disabled = true;
        const origText = e.target.textContent;
        e.target.textContent = 'Seedream 生图中（约 15–25 秒）…';
        try {
          const { item, model } = await api(`/api/wardrobe/${id}/generate-flatlay`, {
            method: 'POST',
            body: JSON.stringify(extraInstruction ? { extraInstruction } : {})
          });
          const idx = state.wardrobe.findIndex((i) => i.id === item.id);
          if (idx !== -1) state.wardrobe[idx] = item;
          renderAll();
          refreshConfirmVisualColOnly(item);
          showToast(`已通过 ${model || 'Seedream'} 生成无水印纯白底平铺图`);
        } catch (err) {
          showToast(err.message, 'error');
          e.target.disabled = false;
          e.target.textContent = origText;
        }
        return;
      }
      const wearBtn = e.target.closest('#btn-workbench-wear');
      if (wearBtn) {
        const id = state.confirmQueueIds[state.confirmIndex];
        wearBtn.disabled = true;
        try {
          const { item } = await api(`/api/wardrobe/${id}/wear`, { method: 'POST' });
          const idx = state.wardrobe.findIndex((i) => i.id === item.id);
          if (idx !== -1) state.wardrobe[idx] = item;
          const cnt = $('#workbench-wear-count');
          if (cnt && id === state.confirmQueueIds[state.confirmIndex]) cnt.textContent = String(item.wearCount || 0);
          renderAll();
          showToast('已记录今日穿着 +1');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          wearBtn.disabled = false;
        }
      }
    });

    $('#confirm-body').addEventListener('change', async (e) => {
      if (e.target.name === 'category') applyCategoryFieldLabels(e.target.value);
      if (e.target.id === 'confirm-flatlay-upload' && e.target.files?.[0]) {
        const id = state.confirmQueueIds[state.confirmIndex];
        try {
          const { dataUrl } = await readFileAsCompressedDataUrl(e.target.files[0]);
          const { item } = await api(`/api/wardrobe/${id}`, {
            method: 'PATCH',
            body: JSON.stringify({ flatlayDataUrl: dataUrl })
          });
          const idx = state.wardrobe.findIndex((i) => i.id === item.id);
          if (idx !== -1) state.wardrobe[idx] = item;
          renderAll();
          refreshConfirmVisualColOnly(item);
          showToast('已替换标准白底商品图');
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });

    // Export modal interactions
    $('#close-export-modal').addEventListener('click', () => $('#export-modal').close());
    $('#export-mode-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-export-tab]');
      if (!btn) return;
      state.exportTab = btn.dataset.exportTab;
      renderExportContent();
    });
    $('#btn-copy-export').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('#export-code-box').textContent || '');
        showToast('已复制到剪贴板');
      } catch {
        showToast('复制失败，请手动全选复制', 'error');
      }
    });
    $('#btn-download-export').addEventListener('click', () => {
      if (!state.exportData) return;
      const blob = new Blob([JSON.stringify(state.exportData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wardrobe_${state.activeSpace}_v2.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Capture modal controls
    $('#close-capture-modal').addEventListener('click', closeCaptureModal);
    $('#btn-cancel-capture').addEventListener('click', closeCaptureModal);
    $$('[data-capture-mode]').forEach((btn) =>
      btn.addEventListener('click', () => setCaptureMode(btn.dataset.captureMode))
    );
    $$('#capture-default-intake .mini-seg').forEach((btn) =>
      btn.addEventListener('click', () => {
        state.captureDefaultIntake = btn.dataset.intakeMode;
        syncCaptureIntakeButtons();
      })
    );
    $('#btn-shutter').addEventListener('click', shootCameraFrame);
    $('#btn-retry-camera').addEventListener('click', startCamera);
    $('#btn-switch-to-files').addEventListener('click', () => setCaptureMode('files'));
    $('#btn-camera-mirror').addEventListener('click', () => {
      state.cameraMirrored = !state.cameraMirrored;
      $('#btn-camera-mirror').textContent = `镜像：${state.cameraMirrored ? '开' : '关'}`;
      $('#camera-video').classList.toggle('mirrored', state.cameraMirrored);
    });
    $('#btn-camera-switch').addEventListener('click', () => {
      if (state.cameraDevices.length > 1) {
        state.cameraDeviceIndex = (state.cameraDeviceIndex + 1) % state.cameraDevices.length;
        startCamera();
      } else {
        showToast('当前设备只检测到一个摄像头');
      }
    });

    const fileInput = $('#wardrobe-file-input');
    $('#btn-trigger-file-input').addEventListener('click', () => fileInput.click());
    $('#btn-add-more-files').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async (e) => {
      await addFilesToStaging(e.target.files);
      fileInput.value = '';
    });

    $('#wardrobe-dropzone').addEventListener('click', (e) => {
      if (!e.target.closest('button, input') && !state.readingFiles) fileInput.click();
    });

    $('#btn-clear-staging').addEventListener('click', async () => {
      if (state.isUploading || state.readingFiles) return;
      if (state.stagedItems.some((i) => i.status !== 'done') &&
          !await askBefore('清空预览？', '未保存的照片和输入内容会被移除，已保存的单品不受影响。', '清空')) return;
      state.stagedItems = [];
      renderStagingQueue();
    });

    $('#btn-start-upload').addEventListener('click', runSequentialUpload);

    $('#staging-grid').addEventListener('click', (e) => {
      const rem = e.target.closest('[data-stg-remove]');
      if (rem) {
        state.stagedItems = state.stagedItems.filter((i) => i.uid !== rem.dataset.stgRemove);
        renderStagingQueue();
        return;
      }
      const modeBtn = e.target.closest('[data-stg-mode]');
      if (modeBtn) {
        const [uid, mode] = modeBtn.dataset.stgMode.split(':');
        const found = state.stagedItems.find((i) => i.uid === uid);
        if (found) {
          found.intakeMode = mode;
          renderStagingQueue();
        }
        return;
      }
      const catBtn = e.target.closest('[data-stg-cat]');
      if (catBtn) {
        const [uid, cat] = catBtn.dataset.stgCat.split(':');
        const found = state.stagedItems.find((i) => i.uid === uid);
        if (found) {
          found.category = cat;
          const fits = FIT_OPTIONS[cat] || FIT_OPTIONS['上衣'];
          const lens = LENGTH_OPTIONS[cat] || LENGTH_OPTIONS['上衣'];
          if (!fits.includes(found.fit)) found.fit = fits[1] || fits[0];
          if (!lens.includes(found.lengthType)) found.lengthType = lens[1] || lens[0];
          renderStagingQueue();
        }
        return;
      }
      const thBtn = e.target.closest('[data-stg-thickness]');
      if (thBtn) {
        const [uid, th] = thBtn.dataset.stgThickness.split(':');
        const found = state.stagedItems.find((i) => i.uid === uid);
        if (found) {
          found.thickness = th;
          renderStagingQueue();
        }
        return;
      }
      const matBtn = e.target.closest('[data-stg-mat]');
      if (matBtn) {
        const [uid, mat] = matBtn.dataset.stgMat.split(':');
        const found = state.stagedItems.find((i) => i.uid === uid);
        if (found) {
          if (found.materials.includes(mat)) {
            found.materials = found.materials.filter((m) => m !== mat);
          } else {
            found.materials.push(mat);
          }
          renderStagingQueue();
        }
      }
    });

    $('#staging-grid').addEventListener('input', (e) => {
      const inp = e.target.closest('[data-stg-field]');
      if (!inp) return;
      const [uid, field] = inp.dataset.stgField.split(':');
      const found = state.stagedItems.find((i) => i.uid === uid);
      if (found) found[field] = inp.value;
    });

    $('#staging-grid').addEventListener('change', (e) => {
      const sel = e.target.closest('[data-stg-select]');
      if (sel) {
        const [uid, field] = sel.dataset.stgSelect.split(':');
        const found = state.stagedItems.find((i) => i.uid === uid);
        if (found) found[field] = sel.value;
        return;
      }
      const chk = e.target.closest('[data-stg-check]');
      if (chk) {
        const [uid, field] = chk.dataset.stgCheck.split(':');
        const found = state.stagedItems.find((i) => i.uid === uid);
        if (found) found[field] = chk.checked;
      }
    });

    // Lookbook
    $('#lookbook-source-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.tab-chip');
      if (!btn) return;
      state.lookbookSource = btn.dataset.source;
      $$('#lookbook-source-tabs .tab-chip').forEach((t) => t.classList.toggle('active', t === btn));
      renderLookbook();
    });
    $('#lookbook-search').addEventListener('input', (e) => {
      state.lookbookSearch = e.target.value;
      renderLookbook();
    });

    $('#btn-open-outfit-modal').addEventListener('click', openOutfitModal);
    $('#close-outfit-modal').addEventListener('click', () => requestClose($('#outfit-modal')));
    $('#cancel-outfit-modal').addEventListener('click', () => requestClose($('#outfit-modal')));

    $('#create-outfit-form').addEventListener('input', (e) => {
      if (e.target.id !== 'picker-search') state.outfitDirty = true;
    });
    $$('.outfit-upload input').forEach((input) => {
      input.addEventListener('change', () => {
        const label = input.closest('label');
        clearPhotoPreview(label);
        if (input.files[0]) {
          const img = new Image();
          img.src = URL.createObjectURL(input.files[0]);
          img.alt = '';
          label.prepend(img);
          state.outfitDirty = true;
        }
      });
    });
    $('#outfit-modal').addEventListener('close', () => {
      $$('.outfit-upload').forEach(clearPhotoPreview);
      $('#create-outfit-form').reset();
      $('#outfit-wardrobe-picker').replaceChildren();
      state.outfitDirty = false;
    });
    $('#picker-search').addEventListener('input', updateOutfitPicker);
    $('#picker-search').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') e.preventDefault();
    });
    $('#outfit-wardrobe-picker').addEventListener('click', (e) => {
      const chip = e.target.closest('.picker-chip');
      if (!chip) return;
      const selected = chip.classList.toggle('selected');
      chip.setAttribute('aria-pressed', String(selected));
      state.outfitDirty = true;
      updateOutfitPicker();
    });

    $('#create-outfit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const linenFile = $('#outfit-linen-file').files?.[0];
      const tryonFile = $('#outfit-tryon-file').files?.[0];
      const submit = $('button[type=submit]', e.target);
      if (submit.disabled) return;
      if (!$('#outfit-temp').value.trim()) {
        $('#outfit-temp').focus();
        showToast('请填写适穿温度', 'error');
        return;
      }
      if (!linenFile && !tryonFile) {
        $('#outfit-linen-file').focus();
        showToast('请至少上传一张平铺图或实穿照', 'error');
        return;
      }
      submit.disabled = true;
      submit.textContent = '正在保存…';
      try {
        const linenCoverDataUrl = linenFile ? (await readFileAsCompressedDataUrl(linenFile)).dataUrl : null;
        const modelTryonDataUrl = tryonFile ? (await readFileAsCompressedDataUrl(tryonFile)).dataUrl : null;
        const selectedChips = $$('#outfit-wardrobe-picker .picker-chip.selected');
        const wardrobeItemIds = selectedChips.map((c) => c.dataset.pickItem);
        const itemLabels = selectedChips.map((c) => c.dataset.pickLabel);
        const missingRaw = $('#outfit-missing').value.trim();
        const missingItems = missingRaw
          ? missingRaw.split(/[,，、]+/).map((s) => ({ name: s.trim(), category: '其他配饰' })).filter((m) => m.name)
          : [];

        await api('/api/outfits', {
          method: 'POST',
          body: JSON.stringify({
            temperature: $('#outfit-temp').value.trim(),
            owner: state.activeSpace,
            title: $('#outfit-title').value.trim(),
            source: $('#outfit-source').value,
            linenCoverDataUrl,
            modelTryonDataUrl,
            wardrobeItemIds,
            itemLabels,
            missingItems,
            stylingNotes: $('#outfit-notes').value.trim(),
            syncGaps: true
          })
        });
        state.lookbookSource = 'all';
        state.lookbookSearch = $('#lookbook-search').value = '';
        $('#outfit-modal').close();
        await loadBootstrap();
        showToast(`穿搭已保存到${spaceLabel()}图鉴`);
      } catch (err) {
        showToast(err.message, 'error');
      } finally {
        submit.disabled = false;
        submit.textContent = '保存到图鉴';
      }
    });

    $('#lookbook-grid').addEventListener('click', async (e) => {
      if (e.target.closest('[data-action="reset-lookbook"]')) {
        state.lookbookSource = 'all';
        state.lookbookSearch = $('#lookbook-search').value = '';
        renderLookbook();
        return;
      }
      const wearBtn = e.target.closest('[data-outfit-wear]');
      if (wearBtn) {
        try {
          await api(`/api/outfits/${wearBtn.dataset.outfitWear}/wear`, { method: 'POST' });
          await loadBootstrap(true);
          showToast('已记录今日穿搭并更新单品穿着次数');
        } catch (err) {
          showToast(err.message, 'error');
        }
        return;
      }
      const delBtn = e.target.closest('[data-outfit-delete]');
      if (delBtn) {
        if (!await askBefore('删除穿搭记录？', '这套穿搭和照片将被删除，衣柜里的单品会保留。')) return;
        try {
          await api(`/api/outfits/${delBtn.dataset.outfitDelete}`, { method: 'DELETE' });
          await loadBootstrap(true);
          showToast('已删除该穿搭卡片');
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });

    // Inspirations
    const inspInput = $('#insp-file-input');
    $('#btn-upload-insp').addEventListener('click', () => inspInput.click());
    inspInput.addEventListener('change', async (e) => {
      await uploadInspirations(e.target.files);
      inspInput.value = '';
    });

    // Route a drop or paste to exactly one place, even with a dialog open.
    function receivePhotos(files) {
      const dialog = $('dialog[open]');
      if ($('#decision-modal').open || $('#lightbox-modal').open) return;
      if (dialog?.id === 'capture-modal') {
        addFilesToStaging(files);
      } else if (!dialog && state.currentView === 'wardrobe') {
        openCaptureModal('files');
        addFilesToStaging(files);
      } else if (!dialog && state.currentView === 'inspirations') {
        uploadInspirations(files);
      }
    }

    document.addEventListener('dragover', (e) => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      if ($('dialog[open]') || !['wardrobe', 'inspirations'].includes(state.currentView)) return;
      $('.view.active').classList.add('drag-over');
    });
    document.addEventListener('dragleave', (e) => {
      if (!e.relatedTarget) $('.view.active').classList.remove('drag-over');
    });
    document.addEventListener('drop', (e) => {
      $('.view.active').classList.remove('drag-over');
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      receivePhotos(e.dataTransfer.files);
    });
    document.addEventListener('paste', (e) => {
      const files = Array.from(e.clipboardData?.files || []).filter((f) => f.type.startsWith('image/'));
      if (files.length) receivePhotos(files);
    });

    $('#inspiration-grid').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-insp-delete]');
      if (!del) return;
      if (!await askBefore('移除这张灵感？', '灵感照片和笔记将一并删除。')) return;
      try {
        await api(`/api/inspirations/${del.dataset.inspDelete}`, { method: 'DELETE' });
        await loadBootstrap(true);
        showToast('已移除灵感截图');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('#inspiration-grid').addEventListener('change', async (e) => {
      const inp = e.target.closest('[data-insp-note]');
      if (!inp) return;
      try {
        await api(`/api/inspirations/${inp.dataset.inspNote}`, {
          method: 'PATCH',
          body: JSON.stringify({ note: inp.value })
        });
        const item = state.inspirations.find((i) => i.id === inp.dataset.inspNote);
        if (item) item.note = inp.value;
        showToast('备注已保存');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Studio
    $('#model-editor').addEventListener('click', async (e) => {
      const modeBtn = e.target.closest('[data-model-mode]');
      if (modeBtn) {
        const [person, mode] = modeBtn.dataset.modelMode.split(':');
        const m = state.studio.models?.[person];
        if (mode === 'personal' && !m?.personalCards?.front && !m?.personalCards?.face) {
          showToast('请先上传本人正面全身或脸部特写照片', 'error');
          return;
        }
        try {
          const { studio } = await api(`/api/studio/models/${person}`, {
            method: 'PATCH',
            body: JSON.stringify({ mode })
          });
          state.studio = studio;
          renderAll();
          showToast(mode === 'personal' ? '已切换为本人模特卡' : '已切回默认亚洲形象');
        } catch (err) {
          showToast(err.message, 'error');
        }
        return;
      }

      const delCard = e.target.closest('[data-card-delete]');
      if (delCard) {
        const [person, slot] = delCard.dataset.cardDelete.split(':');
        if (!await askBefore('移除模特照片？', '这张照片会从当前模特卡中删除。', '移除')) return;
        try {
          const { studio } = await api(`/api/studio/models/${person}/card/${slot}`, { method: 'DELETE' });
          state.studio = studio;
          renderAll();
          showToast('已移除该模特卡照片');
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });

    $('#model-editor').addEventListener('change', async (e) => {
      const inp = e.target.closest('[data-card-upload]');
      if (!inp || !inp.files?.[0]) return;
      const [person, slot] = inp.dataset.cardUpload.split(':');
      try {
        const { dataUrl } = await readFileAsCompressedDataUrl(inp.files[0]);
        const { studio } = await api(`/api/studio/models/${person}/card`, {
          method: 'POST',
          body: JSON.stringify({ slot, imageDataUrl: dataUrl })
        });
        state.studio = studio;
        renderAll();
        showToast('本人模特卡照片已保存');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('#model-editor').addEventListener('submit', async (e) => {
      if (e.target.id !== 'model-metrics-form') return;
      e.preventDefault();
      const person = e.target.dataset.person;
      const fd = new FormData(e.target);
      try {
        const { studio } = await api(`/api/studio/models/${person}`, {
          method: 'PATCH',
          body: JSON.stringify({
            heightCm: fd.get('heightCm'),
            weightJin: fd.get('weightJin'),
            bodyNotes: fd.get('bodyNotes')
          })
        });
        state.studio = studio;
        e.target.reset();
        renderAll();
        showToast('身材参数已保存');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Backgrounds
    const bgInput = $('#bg-file-input');
    $('#btn-upload-bg').addEventListener('click', () => bgInput.click());
    bgInput.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const owner = state.activeSpace;
      try {
        const { dataUrl } = await readFileAsCompressedDataUrl(file);
        const bgName = file.name.replace(/\.[^.]+$/, '') || '自家背景';
        const { studio } = await api(`/api/studio/models/${owner}/backgrounds`, {
          method: 'POST',
          body: JSON.stringify({ name: bgName, imageDataUrl: dataUrl, setActive: true })
        });
        state.studio = studio;
        renderAll();
        showToast(`已设为${spaceLabel(owner)}空间的新背景`);
      } catch (err) {
        showToast(err.message, 'error');
      }
      bgInput.value = '';
    });

    $('#bg-grid').addEventListener('click', async (e) => {
      const act = e.target.closest('[data-bg-activate]');
      if (act) {
        try {
          const { studio } = await api(`/api/studio/models/${state.activeSpace}/backgrounds/active`, {
            method: 'PATCH',
            body: JSON.stringify({ activeId: act.dataset.bgActivate })
          });
          state.studio = studio;
          renderAll();
          showToast('已切换当前启用背景');
        } catch (err) {
          showToast(err.message, 'error');
        }
        return;
      }
      const del = e.target.closest('[data-bg-delete]');
      if (del) {
        if (!await askBefore('删除拍摄背景？', '若正在使用此背景，将自动切回默认场景。')) return;
        try {
          const { studio } = await api(
            `/api/studio/models/${state.activeSpace}/backgrounds/${del.dataset.bgDelete}`,
            { method: 'DELETE' }
          );
          state.studio = studio;
          renderAll();
          showToast('已删除自定义背景');
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });

    // Rules & Gaps
    function toggleAddForm(form, open) {
      const btn = $(`[aria-controls="${form.id}"]`);
      form.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
      btn.textContent = open ? '收起' : form.id === 'add-rule-form' ? '添加规则' : '添加缺件';
      if (open) $('input', form).focus();
    }
    for (const btn of $$('[data-add-form]')) {
      btn.addEventListener('click', () => {
        const form = document.getElementById(btn.getAttribute('aria-controls'));
        toggleAddForm(form, form.hidden);
      });
    }
    $('#add-rule-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const title = $('#new-rule-title').value.trim();
      const content = $('#new-rule-content').value.trim();
      if (!content) return;
      try {
        await api('/api/rules', {
          method: 'POST',
          body: JSON.stringify({
            owner: state.activeSpace,
            title,
            content,
            source: '手动新增'
          })
        });
        e.target.reset();
        toggleAddForm(e.target, false);
        await loadBootstrap(true);
        showToast(`已记住${spaceLabel()}的新搭配规则`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('#rules-list').addEventListener('change', async (e) => {
      const chk = e.target.closest('[data-rule-toggle]');
      if (!chk) return;
      chk.disabled = true;
      try {
        await api(`/api/rules/${chk.dataset.ruleToggle}`, {
          method: 'PATCH',
          body: JSON.stringify({ enabled: chk.checked })
        });
        await loadBootstrap(true);
      } catch (err) {
        chk.checked = !chk.checked;
        showToast(err.message, 'error');
      } finally {
        chk.disabled = false;
      }
    });

    $('#rules-list').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-rule-delete]');
      if (!del) return;
      if (!await askBefore('删除这条规则？', '删除后无法恢复。也可以关闭左侧开关，暂时停用这条规则。')) return;
      try {
        await api(`/api/rules/${del.dataset.ruleDelete}`, { method: 'DELETE' });
        await loadBootstrap(true);
        showToast('规则已删除');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('#gap-filter-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.mini-tab');
      if (!btn) return;
      state.gapFilter = btn.dataset.gapFilter;
      renderRulesAndGaps();
    });

    $('#add-gap-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('#new-gap-name').value.trim();
      if (!name) return;
      try {
        await api('/api/gaps', {
          method: 'POST',
          body: JSON.stringify({
            owner: state.activeSpace,
            name,
            category: $('#new-gap-category').value,
            reason: $('#new-gap-reason').value.trim()
          })
        });
        e.target.reset();
        toggleAddForm(e.target, false);
        state.gapFilter = 'open';
        renderRulesAndGaps();
        await loadBootstrap(true);
        showToast(`已记入${spaceLabel()}缺口清单`);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    $('#gaps-list').addEventListener('change', async (e) => {
      const chk = e.target.closest('[data-gap-toggle]');
      if (!chk) return;
      chk.disabled = true;
      try {
        await api(`/api/gaps/${chk.dataset.gapToggle}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: chk.checked ? 'acquired' : 'open' })
        });
        await loadBootstrap(true);
        showToast(chk.checked ? '已标为已购入' : '已移回待补齐');
      } catch (err) {
        chk.checked = !chk.checked;
        showToast(err.message, 'error');
      } finally {
        chk.disabled = false;
      }
    });

    $('#gaps-list').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-gap-delete]');
      if (!del || !await askBefore('从缺口清单删除？', '这条记录将被永久移除。')) return;
      try {
        await api(`/api/gaps/${del.dataset.gapDelete}`, { method: 'DELETE' });
        await loadBootstrap(true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Global Lightbox
    document.addEventListener('click', (e) => {
      const lb = e.target.closest('[data-lightbox-src]');
      if (lb) openLightbox(lb.dataset.lightboxSrc, lb.alt || '');
    });
    $('#close-lightbox').addEventListener('click', () => $('#lightbox-modal').close());
    $$('dialog:not(#decision-modal)').forEach((dialog) => {
      dialog.addEventListener('cancel', (e) => {
        e.preventDefault();
        requestClose(dialog);
      });
      let outside = false;
      dialog.addEventListener('pointerdown', (e) => { outside = e.target === dialog; });
      dialog.addEventListener('click', (e) => {
        if (outside && e.target === dialog) requestClose(dialog);
        outside = false;
      });
    });

    // External Image API settings inline editor
    function closeEngineSettings() {
      $('#img-api-key').value = '';
      $('#image-api-form').classList.add('hidden');
      $('#btn-toggle-image-api-form').setAttribute('aria-expanded', 'false');
    }
    $('#btn-toggle-image-api-form').addEventListener('click', () => {
      const form = $('#image-api-form');
      if (!form.classList.contains('hidden')) return closeEngineSettings();
      const settings = state.imageApi || {};
      $('#img-api-model').value = settings.model || '';
      $('#img-api-size').value = settings.defaultSize || '2K';
      $('#img-api-endpoint').value = settings.endpoint || '';
      $('#img-api-watermark').checked = Boolean(settings.watermark);
      form.classList.remove('hidden');
      $('#btn-toggle-image-api-form').setAttribute('aria-expanded', 'true');
      $('#img-api-model').focus();
    });
    $('#btn-cancel-image-api').addEventListener('click', closeEngineSettings);
    $('#image-api-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const payload = {
          model: $('#img-api-model').value.trim(),
          defaultSize: $('#img-api-size').value,
          endpoint: $('#img-api-endpoint').value.trim(),
          watermark: $('#img-api-watermark').checked
        };
        const newKey = $('#img-api-key').value.trim();
        if (newKey) payload.apiKey = newKey;
        const updated = await api('/api/settings/image-api', {
          method: 'PUT',
          body: JSON.stringify(payload)
        });
        state.imageApi = updated;
        closeEngineSettings();
        renderAll();
        showToast('生图引擎配置已更新');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    // Global Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      const inField = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;

      if (e.isComposing || $('#decision-modal').open || $('#lightbox-modal').open) return;
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('img[data-lightbox-src]')) {
        e.preventDefault();
        e.target.click();
        return;
      }
      if (e.key === 'Escape') {
        const menu = $('.menu[open]');
        if (menu && !$('dialog[open]')) {
          e.preventDefault();
          menu.open = false;
          $('summary', menu).focus();
        }
        return;
      }
      if ($('#capture-modal').open) {
        if (e.code === 'Space' && state.captureMode === 'camera' && !inField && tag !== 'button') {
          e.preventDefault();
          shootCameraFrame();
        }
        return;
      }

      if ($('#confirm-modal').open) {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          if (state.confirmEditing) {
            const approve = !$('#btn-confirm-approve').hidden;
            if (approve || state.confirmDirty) saveWorkbenchItem(approve);
          }
          return;
        }
        if (!inField && e.key === 'ArrowLeft' && state.confirmIndex > 0) {
          e.preventDefault();
          $('#btn-confirm-prev').click();
          return;
        }
        if (!inField && e.key === 'ArrowRight' && state.confirmIndex < state.confirmQueueIds.length - 1) {
          e.preventDefault();
          $('#btn-confirm-next').click();
          return;
        }
        return;
      }

      if ($('dialog[open]')) return;
      if (!inField && e.key === '/' && state.currentView === 'wardrobe') {
        const menu = $('.menu[open]');
        if (menu) menu.open = false;
        const searchEl = $('#wardrobe-search');
        if (searchEl) {
          e.preventDefault();
          searchEl.focus();
          searchEl.select();
        }
      }
    });
  }

  async function uploadInspirations(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    const owner = state.activeSpace;
    let saved = 0;
    for (const file of files) {
      try {
        const { dataUrl } = await readFileAsCompressedDataUrl(file);
        await api('/api/inspirations', {
          method: 'POST',
          body: JSON.stringify({ imageDataUrl: dataUrl, owner })
        });
        saved += 1;
      } catch (err) {
        showToast(`上传失败：${err.message}`, 'error');
      }
    }
    if (saved > 0) {
      await loadBootstrap(true);
      showToast(`已保存 ${saved} 张截图到${spaceLabel(owner)}灵感库`);
    }
  }

  window.addEventListener('beforeunload', (e) => {
    const queued = Object.values(state.stagedBySpace).some((items) => items.some((i) => i.status !== 'done'));
    if (queued || state.readingFiles || isOutfitFormDirty() || ($('#confirm-modal').open && state.confirmDirty)) {
      e.preventDefault();
      e.returnValue = true;
    }
  });

  /* ---------- Init ---------- */
  bindEvents();
  loadBootstrap(false);
  setupLiveSync();
})();
