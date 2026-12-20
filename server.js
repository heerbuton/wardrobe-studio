const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 4180);

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const IMAGES_DIR = path.join(DATA_DIR, 'images');

const SUBDIRS = ['originals', 'flatlays', 'outfits', 'inspirations', 'backgrounds', 'models'];
const VALID_CATEGORIES = ['上衣', '下装', '外套', '鞋子'];
const VALID_PERSONS = ['female', 'male'];
const VALID_MODEL_SLOTS = ['front', 'side', 'back', 'face'];
const VALID_INTAKE_STATUSES = ['pending_research', 'awaiting_confirm', 'confirmed'];

for (const sub of SUBDIRS) {
  fs.mkdirSync(path.join(IMAGES_DIR, sub), { recursive: true });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon'
};

function readJson(filename, fallback) {
  const filePath = path.join(DATA_DIR, filename);
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJson(filename, data) {
  const filePath = path.join(DATA_DIR, filename);
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function makeId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
}

function normalizeOwner(owner) {
  return VALID_PERSONS.includes(owner) ? owner : 'female';
}

function defaultLayerRole(category) {
  if (category === '外套') return '外层外套';
  if (category === '下装') return '下装';
  if (category === '鞋子') return '鞋履';
  return '中层上衣';
}

function createEmptySpecs(category = '上衣', colorPrimary = '', brandHint = '') {
  return {
    brand: brandHint || '',
    modelName: '',
    sku: '',
    subCategory: '',
    layerRole: defaultLayerRole(category),
    color: {
      primary: colorPrimary || '',
      secondary: '',
      hex: '',
      tone: '深暗中性',
      pattern: ''
    },
    fitAndLength: {
      fit: '',
      lengthType: '',
      lengthCm: null,
      sizeTag: '',
      silhouetteNotes: ''
    },
    fabricAndWarmth: {
      material: '',
      texture: '',
      thickness: '适中',
      lining: '',
      weightOrFill: '',
      tempRangeC: { min: null, max: null },
      layeredTempRangeC: null,
      seasons: [],
      windproof: false,
      waterResistant: false
    },
    details: {
      collar: '',
      closure: '',
      pockets: '',
      highlights: []
    },
    styling: {
      styleTags: [],
      formality: '日常休闲',
      isBlackOuter: false,
      isBrightAccent: false,
      pairingNotes: ''
    }
  };
}

function buildLlmSummary(item) {
  const s = item.specs || {};
  const c = s.color || {};
  const f = s.fitAndLength || {};
  const fw = s.fabricAndWarmth || {};
  const st = s.styling || {};

  const parts = [];
  const head = `[${item.category}/${s.layerRole || defaultLayerRole(item.category)}]`;
  const title = [s.brand, s.modelName || item.name].filter(Boolean).join(' ');
  parts.push(`${head} ${title}`);

  const colorDesc = [c.primary || item.color, c.secondary ? `拼${c.secondary}` : '', c.tone ? `(${c.tone})` : '']
    .filter(Boolean)
    .join('');
  if (colorDesc) parts.push(`颜色:${colorDesc}`);

  const fitDesc = [
    f.fit,
    f.lengthType,
    f.lengthCm ? `约${f.lengthCm}cm` : '',
    f.sizeTag ? `${f.sizeTag}码` : ''
  ]
    .filter(Boolean)
    .join('/');
  if (fitDesc) parts.push(`版型衣长:${fitDesc}`);

  const matDesc = [fw.thickness, fw.material, fw.lining].filter(Boolean).join('、');
  if (matDesc) parts.push(`材质厚度:${matDesc}`);

  const tempBits = [];
  const isFootwear = item.category === '鞋子';
  if (fw.tempRangeC && fw.tempRangeC.min !== null && fw.tempRangeC.max !== null) {
    tempBits.push(`${isFootwear ? '适穿温度' : '单穿'}${fw.tempRangeC.min}-${fw.tempRangeC.max}°C`);
  }
  if (fw.layeredTempRangeC && fw.layeredTempRangeC.min !== null && fw.layeredTempRangeC.max !== null) {
    tempBits.push(`${isFootwear ? '跨季温区' : '叠穿'}${fw.layeredTempRangeC.min}-${fw.layeredTempRangeC.max}°C`);
  }
  const weatherFlags = [fw.windproof ? '防风' : '', fw.waterResistant ? '防泼水' : ''].filter(Boolean).join('/');
  if (weatherFlags) tempBits.push(weatherFlags);
  if (tempBits.length) parts.push(`温区:${tempBits.join('，')}`);

  if (st.pairingNotes) parts.push(`搭配:${String(st.pairingNotes).trim().replace(/[。．.]+$/, '')}`);
  return parts.join('；') + '。';
}

function inferTempByThickness(category, thickness) {
  if (category === '鞋子') {
    if (thickness === '加厚保暖') return { min: -5, max: 12, seasons: ['冬'] };
    if (thickness === '轻薄') return { min: 15, max: 32, seasons: ['春', '夏', '秋'] };
    return { min: 5, max: 26, seasons: ['春', '秋', '冬'] };
  }
  if (category === '外套') {
    if (thickness === '加厚保暖') return { min: -5, max: 8, seasons: ['冬'] };
    if (thickness === '偏厚') return { min: 3, max: 14, seasons: ['秋', '冬'] };
    if (thickness === '适中') return { min: 10, max: 19, seasons: ['春', '秋', '冬'] };
    return { min: 14, max: 23, seasons: ['春', '秋'] };
  }
  if (category === '下装') {
    if (thickness === '加厚保暖') return { min: -5, max: 10, seasons: ['冬'] };
    if (thickness === '偏厚') return { min: 2, max: 15, seasons: ['秋', '冬'] };
    if (thickness === '适中') return { min: 10, max: 23, seasons: ['春', '秋', '冬'] };
    return { min: 18, max: 32, seasons: ['春', '夏', '秋'] };
  }
  // 上衣
  if (thickness === '加厚保暖') return { min: 0, max: 12, seasons: ['冬'] };
  if (thickness === '偏厚') return { min: 8, max: 17, seasons: ['秋', '冬'] };
  if (thickness === '适中') return { min: 13, max: 22, seasons: ['春', '秋', '冬'] };
  return { min: 18, max: 30, seasons: ['春', '夏', '秋'] };
}

function normalizeGarmentItem(raw) {
  const category = VALID_CATEGORIES.includes(raw.category) ? raw.category : '上衣';
  const baseSpecs = createEmptySpecs(category, raw.color || '', raw.brandHint || '');
  const incoming = raw.specs || {};

  const specs = {
    brand: incoming.brand ?? baseSpecs.brand,
    modelName: incoming.modelName ?? baseSpecs.modelName,
    sku: incoming.sku ?? baseSpecs.sku,
    subCategory: incoming.subCategory ?? baseSpecs.subCategory,
    layerRole: incoming.layerRole || baseSpecs.layerRole,
    color: { ...baseSpecs.color, ...(incoming.color || {}) },
    fitAndLength: { ...baseSpecs.fitAndLength, ...(incoming.fitAndLength || {}) },
    fabricAndWarmth: {
      ...baseSpecs.fabricAndWarmth,
      ...(incoming.fabricAndWarmth || {}),
      tempRangeC: {
        ...baseSpecs.fabricAndWarmth.tempRangeC,
        ...(incoming.fabricAndWarmth?.tempRangeC || {})
      },
      layeredTempRangeC: incoming.fabricAndWarmth?.layeredTempRangeC ?? baseSpecs.fabricAndWarmth.layeredTempRangeC
    },
    details: { ...baseSpecs.details, ...(incoming.details || {}) },
    styling: { ...baseSpecs.styling, ...(incoming.styling || {}) }
  };

  let intakeStatus = raw.intakeStatus;
  if (!VALID_INTAKE_STATUSES.includes(intakeStatus)) {
    intakeStatus = raw.verifiedByUser
      ? 'confirmed'
      : raw.flatlayImage
      ? 'awaiting_confirm'
      : 'pending_research';
  }

  const normalized = {
    schemaVersion: '2.0',
    id: raw.id || makeId('item'),
    owner: normalizeOwner(raw.owner),
    name: raw.name || `${category}单品`,
    category,
    color: specs.color.primary || raw.color || '',
    season:
      (specs.fabricAndWarmth.seasons && specs.fabricAndWarmth.seasons.length > 0
        ? specs.fabricAndWarmth.seasons.join('/')
        : raw.season) || '当季',
    notes: raw.notes || '',
    originalImage: raw.originalImage || null,
    flatlayImage: raw.flatlayImage || null,
    intakeMode: raw.intakeMode === 'manual_direct' ? 'manual_direct' : 'brand_research',
    imageSource:
      raw.imageSource ||
      (raw.flatlayImage ? 'ai_flatlay' : raw.intakeMode === 'manual_direct' ? 'original_accepted' : 'original_pending'),
    productImageUrl: raw.productImageUrl || '',
    status: raw.flatlayImage ? 'ready' : raw.intakeMode === 'manual_direct' ? 'ready' : 'pending_flatlay',
    intakeStatus,
    specs,
    research: {
      searchedAt: raw.research?.searchedAt || null,
      confidence: raw.research?.confidence || '',
      sources: Array.isArray(raw.research?.sources) ? raw.research.sources : [],
      verifyChecklist: Array.isArray(raw.research?.verifyChecklist) ? raw.research.verifyChecklist : []
    },
    wearCount: Number(raw.wearCount || 0),
    lastWornAt: raw.lastWornAt || null,
    verifiedByUser: Boolean(raw.verifiedByUser || intakeStatus === 'confirmed'),
    verifiedAt: raw.verifiedAt || null,
    createdAt: raw.createdAt || new Date().toISOString()
  };

  normalized.llmSummary = raw.llmSummary || buildLlmSummary(normalized);
  return normalized;
}

function deepMergeSpecs(existingSpecs, patchSpecs) {
  if (!patchSpecs || typeof patchSpecs !== 'object') return existingSpecs;
  return {
    ...existingSpecs,
    ...patchSpecs,
    color: { ...(existingSpecs.color || {}), ...(patchSpecs.color || {}) },
    fitAndLength: { ...(existingSpecs.fitAndLength || {}), ...(patchSpecs.fitAndLength || {}) },
    fabricAndWarmth: {
      ...(existingSpecs.fabricAndWarmth || {}),
      ...(patchSpecs.fabricAndWarmth || {}),
      tempRangeC: {
        ...(existingSpecs.fabricAndWarmth?.tempRangeC || {}),
        ...(patchSpecs.fabricAndWarmth?.tempRangeC || {})
      },
      layeredTempRangeC:
        patchSpecs.fabricAndWarmth && 'layeredTempRangeC' in patchSpecs.fabricAndWarmth
          ? patchSpecs.fabricAndWarmth.layeredTempRangeC
          : existingSpecs.fabricAndWarmth?.layeredTempRangeC ?? null
    },
    details: { ...(existingSpecs.details || {}), ...(patchSpecs.details || {}) },
    styling: { ...(existingSpecs.styling || {}), ...(patchSpecs.styling || {}) }
  };
}

function saveDataUrlImage(dataUrl, subdir, filenamePrefix) {
  if (!SUBDIRS.includes(subdir)) {
    throw new Error('无效的图片存储目录');
  }
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    throw new Error('图片格式无效，请上传常见图片文件');
  }
  const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('图片编码解析失败');
  }
  let ext = match[1].toLowerCase();
  if (ext === 'jpeg') ext = 'jpg';
  if (ext === 'svg+xml') ext = 'svg';
  if (!['jpg', 'png', 'webp', 'gif'].includes(ext)) {
    ext = 'jpg';
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length) {
    throw new Error('图片内容为空');
  }
  const safePrefix = (filenamePrefix || 'img').replace(/[^a-zA-Z0-9_-]/g, '');
  const filename = `${safePrefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
  const fullPath = path.join(IMAGES_DIR, subdir, filename);
  fs.writeFileSync(fullPath, buffer);
  return `/media/${subdir}/${filename}`;
}

function deleteMediaIfOwned(mediaUrl) {
  if (!mediaUrl || typeof mediaUrl !== 'string' || !mediaUrl.startsWith('/media/')) return;
  const rel = mediaUrl.slice('/media/'.length);
  const parts = rel.split('/');
  if (parts.length !== 2 || !SUBDIRS.includes(parts[0])) return;
  const filename = parts[1];
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) return;
  if (['default-glass-door.jpg', 'default-female.jpg', 'default-male.jpg'].includes(filename)) {
    return;
  }
  const fullPath = path.join(IMAGES_DIR, parts[0], filename);
  if (fs.existsSync(fullPath)) {
    try {
      fs.unlinkSync(fullPath);
    } catch {
      // ignore cleanup error
    }
  }
}

function parseBody(req, maxBytes = 35 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('单张图片体积超出限制（最大 35MB）'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('请求 JSON 格式错误'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function sendFile(res, filePath, cacheControl = 'no-cache') {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': cacheControl
  });
  fs.createReadStream(filePath).pipe(res);
}

const sseClients = new Set();
let watchTimer = null;

function broadcastSync(reason = 'disk_update') {
  const payload = `event: sync\ndata: ${JSON.stringify({ reason, at: Date.now() })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

try {
  fs.watch(DATA_DIR, { persistent: false }, (_eventType, filename) => {
    if (!filename || !filename.endsWith('.json')) return;
    clearTimeout(watchTimer);
    watchTimer = setTimeout(() => broadcastSync(filename), 220);
  });
} catch {
  // fs.watch optional
}

function maskApiKey(key) {
  const s = String(key || '').trim();
  if (!s) return '';
  if (s.length <= 12) return `${s.slice(0, 3)}***${s.slice(-2)}`;
  return `${s.slice(0, 8)}...${s.slice(-5)}`;
}

function readImageApiConfig() {
  const cfg = readJson('image_api.json', {});
  return {
    provider: cfg.provider || 'volcengine_ark',
    displayName: cfg.displayName || '火山方舟 Doubao Seedream 5.5',
    endpoint: cfg.endpoint || 'https://ark.cn-beijing.volces.com/api/v3/images/generations',
    apiKey: String(cfg.apiKey || process.env.ARK_API_KEY || '').trim(),
    model: cfg.model || 'doubao-seedream-5-5-261028',
    defaultSize: cfg.defaultSize || '2K',
    defaultOutputFormat: cfg.defaultOutputFormat || 'png',
    watermark: cfg.watermark === true,
    updatedAt: cfg.updatedAt || null
  };
}

function getPublicImageApiStatus() {
  const cfg = readImageApiConfig();
  return {
    configured: Boolean(cfg.apiKey && cfg.endpoint && cfg.model),
    provider: cfg.provider,
    displayName: cfg.displayName,
    endpoint: cfg.endpoint,
    model: cfg.model,
    defaultSize: cfg.defaultSize,
    defaultOutputFormat: cfg.defaultOutputFormat,
    watermark: cfg.watermark,
    apiKeyMasked: maskApiKey(cfg.apiKey),
    updatedAt: cfg.updatedAt
  };
}

function mediaPathToDataUri(mediaPath) {
  if (!mediaPath || typeof mediaPath !== 'string') return null;
  if (/^data:image\//i.test(mediaPath) || /^https?:\/\//i.test(mediaPath)) {
    return mediaPath;
  }
  if (!mediaPath.startsWith('/media/')) return null;
  const rel = mediaPath.slice('/media/'.length);
  const parts = rel.split('/');
  if (parts.length !== 2 || !SUBDIRS.includes(parts[0])) return null;
  const filename = parts[1];
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) return null;
  const fullPath = path.join(IMAGES_DIR, parts[0], filename);
  if (!fs.existsSync(fullPath)) return null;
  const ext = path.extname(filename).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
      ? 'image/webp'
      : 'image/jpeg';
  const b64 = fs.readFileSync(fullPath).toString('base64');
  return `data:${mime};base64,${b64}`;
}

function buildGarmentFlatlayPrompt(item, extraInstruction = '') {
  const s = item.specs || {};
  const c = s.color || {};
  const f = s.fitAndLength || {};
  const fw = s.fabricAndWarmth || {};
  const d = s.details || {};

  const colorText = [c.primary || item.color, c.secondary ? `，细节配色：${c.secondary}` : '']
    .filter(Boolean)
    .join('');
  const highlightsText =
    Array.isArray(d.highlights) && d.highlights.length
      ? `关键细节必须完整保留：${d.highlights.join('、')}。`
      : '';
  const textureText = fw.texture || fw.material || '哑光织物面料';

  const orientationRule =
    item.category === '鞋子'
      ? '将鞋子完整摆正为标准电商纯白底单品展示角度（双只并排或单只标准侧面清晰展示），保留真实鞋型、鞋带与鞋底纹路。'
      : item.category === '下装'
      ? '将下装完整平整地竖直平铺摆正（裤腰朝上、裤脚朝下，双腿自然对称舒展）。'
      : '将衣物完整平整地竖直平铺摆正（领口朝上、下摆朝下，两只袖子沿衣身两侧自然对称下垂舒展）。';

  return [
    `以图1中的这件真实${item.category || '衣物'}（${item.name || ''}）为唯一参考，生成一张专业电商平铺白底商品图。`,
    orientationRule,
    `严格还原图1中这件单品的真实颜色（${colorText || '与原图完全一致'}）、版型轮廓（${f.fit || '保持原版型'}）、领口（${d.collar || '与原图一致'}）、袖口与下摆结构，以及图1上原有的所有Logo、字母、刺绣、拼接线和拉链纽扣细节；严禁凭空添加原图没有的Logo、印花或装饰，也不要抹掉原图已有的标识。`,
    highlightsText,
    `背景必须是干净柔和的纯白色（#FFFFFF），彻底去除图1中的床单、地板、人腿、塑料袋、吊牌及所有周围杂物，仅在衣物边缘保留极轻柔的自然贴地接触影。`,
    `面料质感（${textureText}）呈现真实哑光质感、不要塑料反光，保留轻微自然的衣物纹理与柔和褶皱，顶部均匀漫反射棚拍柔光。`,
    '画面中只有这一件完整单品，居中留白适中；绝对不要衣架、不要模特、不要水印、不要任何文字标签或边框。',
    extraInstruction ? `额外要求：${String(extraInstruction).trim()}` : ''
  ]
    .filter(Boolean)
    .join('');
}

async function generateWithExternalImageApi({
  prompt,
  referenceMediaPaths = [],
  size,
  outputFormat,
  background,
  watermark
}) {
  const cfg = readImageApiConfig();
  if (!cfg.apiKey) {
    throw new Error('尚未配置外接生图 API Key（请检查 data/image_api.json）');
  }
  const refs = (Array.isArray(referenceMediaPaths) ? referenceMediaPaths : [referenceMediaPaths])
    .map(mediaPathToDataUri)
    .filter(Boolean);

  const reqBody = {
    model: cfg.model,
    prompt: String(prompt || '').trim(),
    size: size || cfg.defaultSize || '2K',
    response_format: 'url',
    output_format: outputFormat || cfg.defaultOutputFormat || 'png',
    stream: false,
    watermark: watermark !== undefined ? Boolean(watermark) : Boolean(cfg.watermark)
  };
  if (background) {
    reqBody.background = background;
  }
  if (refs.length === 1) {
    reqBody.image = refs[0];
  } else if (refs.length > 1) {
    reqBody.image = refs;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  let apiResp;
  let apiJson;
  try {
    apiResp = await fetch(cfg.endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`
      },
      body: JSON.stringify(reqBody)
    });
    const text = await apiResp.text();
    try {
      apiJson = JSON.parse(text);
    } catch {
      apiJson = { raw: text };
    }
  } finally {
    clearTimeout(timeout);
  }

  if (!apiResp.ok) {
    const errMsg =
      apiJson?.error?.message ||
      apiJson?.message ||
      apiJson?.raw ||
      `HTTP ${apiResp.status}`;
    const safeModeTip = /Safe Experience Mode/i.test(String(errMsg))
      ? '（火山方舟账号已达「安心体验模式」限额并暂停服务，请在火山方舟控制台「开通管理 / Model Activation」中关闭安心体验模式或调高限额后重试）'
      : '';
    const err = new Error(`外接生图 API 调用失败 (${apiResp.status})${safeModeTip}：${errMsg}`);
    err.statusCode = apiResp.status === 429 ? 429 : 502;
    throw err;
  }

  const first = Array.isArray(apiJson?.data) ? apiJson.data[0] : null;
  if (!first) {
    throw new Error('外接生图 API 未返回图片数据');
  }

  let buffer;
  let ext = (outputFormat || cfg.defaultOutputFormat || 'png').toLowerCase() === 'jpeg' ? 'jpg' : 'png';
  let remoteUrl = '';

  if (first.b64_json) {
    buffer = Buffer.from(first.b64_json, 'base64');
  } else if (first.url) {
    remoteUrl = first.url;
    const dlController = new AbortController();
    const dlTimeout = setTimeout(() => dlController.abort(), 60000);
    try {
      const imgResp = await fetch(first.url, { signal: dlController.signal });
      if (!imgResp.ok) {
        throw new Error(`下载生成图片失败 (HTTP ${imgResp.status})`);
      }
      const ct = (imgResp.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('jpeg') || ct.includes('jpg')) ext = 'jpg';
      else if (ct.includes('webp')) ext = 'webp';
      else if (ct.includes('png')) ext = 'png';
      buffer = Buffer.from(await imgResp.arrayBuffer());
    } finally {
      clearTimeout(dlTimeout);
    }
  } else {
    throw new Error('外接生图返回结构缺少 url 或 b64_json');
  }

  if (!buffer || !buffer.length) {
    throw new Error('外接生图返回空图片');
  }

  return {
    buffer,
    ext,
    remoteUrl,
    model: apiJson.model || cfg.model,
    usage: apiJson.usage || null
  };
}

function getBootstrapPayload() {
  const wardrobe = readJson('wardrobe.json', { items: [] });
  const outfits = readJson('outfits.json', { outfits: [] });
  const inspirations = readJson('inspirations.json', { inspirations: [] });
  const studio = readJson('studio.json', {});
  const rules = readJson('rules.json', { rules: [] });
  const gaps = readJson('gaps.json', { gaps: [] });

  return {
    schemaVersion: '2.0',
    wardrobe: (wardrobe.items || []).map(normalizeGarmentItem),
    outfits: outfits.outfits || [],
    inspirations: inspirations.inspirations || [],
    studio,
    rules: rules.rules || [],
    gaps: gaps.gaps || [],
    imageApi: getPublicImageApiStatus(),
    workspaceDataDir: DATA_DIR
  };
}

function buildApiExportContext(owner) {
  const targetOwner = normalizeOwner(owner);
  const bootstrap = getBootstrapPayload();
  const profile = bootstrap.studio.models?.[targetOwner] || {};
  const allItems = bootstrap.wardrobe.filter((i) => i.owner === targetOwner);
  const rules = bootstrap.rules.filter((r) => (r.owner || 'female') === targetOwner && r.enabled);
  const openGaps = bootstrap.gaps.filter((g) => (g.owner || 'female') === targetOwner && g.status === 'open');
  const learnedInspirations = bootstrap.inspirations
    .filter((i) => (i.owner || 'female') === targetOwner && i.aiSummary)
    .map((i) => ({ note: i.note, styleTags: i.styleTags, aiSummary: i.aiSummary }));

  const compactItems = allItems.map((i) => ({
    id: i.id,
    name: i.name,
    category: i.category,
    intakeStatus: i.intakeStatus,
    verifiedByUser: i.verifiedByUser,
    wearCount: i.wearCount,
    lastWornAt: i.lastWornAt,
    specs: i.specs,
    llmSummary: i.llmSummary
  }));

  const promptLines = [
    `# ${profile.label || targetOwner}结构化衣橱上下文（Schema v2.0，无需读图）`,
    `身高体重：${profile.heightCm || '-'}cm / ${profile.weightJin || '-'}斤（${profile.weightKg || '-'}kg）；身形备注：${profile.bodyNotes || '无'}`,
    '',
    '## 必须遵守的穿搭规则',
    ...rules.map((r, idx) => `${idx + 1}. ${r.title}：${r.content}`),
    '',
    `## 衣柜单品清单（共 ${compactItems.length} 件，已确认 ${compactItems.filter((i) => i.verifiedByUser).length} 件）`,
    ...compactItems.map(
      (i, idx) =>
        `${idx + 1}. [${i.id}] ${i.llmSummary}（已穿${i.wearCount}次；状态:${i.intakeStatus}）`
    )
  ];
  if (openGaps.length) {
    promptLines.push('', '## 当前缺口清单（衣柜里没有的配饰/单品）');
    openGaps.forEach((g) => promptLines.push(`- ${g.name}（${g.category}）：${g.reason || '待补齐'}`));
  }

  return {
    schemaVersion: '2.0',
    exportedAt: new Date().toISOString(),
    owner: targetOwner,
    personProfile: {
      label: profile.label,
      heightCm: profile.heightCm,
      weightJin: profile.weightJin,
      weightKg: profile.weightKg,
      bodyNotes: profile.bodyNotes
    },
    stats: {
      totalItems: compactItems.length,
      confirmedItems: compactItems.filter((i) => i.intakeStatus === 'confirmed').length,
      awaitingConfirmItems: compactItems.filter((i) => i.intakeStatus === 'awaiting_confirm').length,
      pendingResearchItems: compactItems.filter((i) => i.intakeStatus === 'pending_research').length,
      byCategory: {
        上衣: compactItems.filter((i) => i.category === '上衣').length,
        下装: compactItems.filter((i) => i.category === '下装').length,
        外套: compactItems.filter((i) => i.category === '外套').length,
        鞋子: compactItems.filter((i) => i.category === '鞋子').length
      }
    },
    activeRules: rules.map((r) => ({ id: r.id, title: r.title, content: r.content, source: r.source })),
    openGaps: openGaps.map((g) => ({ name: g.name, category: g.category, reason: g.reason })),
    learnedInspirations,
    garments: compactItems,
    promptReadyText: promptLines.join('\n')
  };
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${HOST}:${PORT}`);
  const pathname = decodeURIComponent(urlObj.pathname);
  const method = req.method.toUpperCase();

  try {
    // 1. Live SSE stream
    if (method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive'
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      sseClients.add(res);
      const ping = setInterval(() => {
        try {
          res.write(': keepalive\n\n');
        } catch {
          clearInterval(ping);
          sseClients.delete(res);
        }
      }, 25000);
      req.on('close', () => {
        clearInterval(ping);
        sseClients.delete(res);
      });
      return;
    }

    // 2. Bootstrap, Schema & Structured API Export
    if (method === 'GET' && pathname === '/api/bootstrap') {
      return sendJson(res, 200, getBootstrapPayload());
    }

    if (method === 'GET' && pathname === '/api/schema') {
      return sendJson(res, 200, readJson('schema.json', {}));
    }

    if (method === 'GET' && pathname === '/api/export/wardrobe-context') {
      const owner = urlObj.searchParams.get('owner') || 'male';
      return sendJson(res, 200, buildApiExportContext(owner));
    }

    // 2.5 External Image Generation API Settings & Unified Generation Endpoint
    if (method === 'GET' && pathname === '/api/settings/image-api') {
      return sendJson(res, 200, getPublicImageApiStatus());
    }

    if (method === 'PUT' && pathname === '/api/settings/image-api') {
      const body = await parseBody(req);
      const current = readImageApiConfig();
      const next = {
        provider: String(body.provider || current.provider || 'volcengine_ark').trim(),
        displayName: String(body.displayName || current.displayName || '火山方舟 Doubao Seedream').trim(),
        endpoint: String(body.endpoint || current.endpoint).trim(),
        apiKey: body.apiKey ? String(body.apiKey).trim() : current.apiKey,
        model: String(body.model || current.model).trim(),
        defaultSize: String(body.defaultSize || current.defaultSize || '2K').trim(),
        defaultOutputFormat: String(body.defaultOutputFormat || current.defaultOutputFormat || 'png').trim(),
        watermark: body.watermark !== undefined ? Boolean(body.watermark) : current.watermark,
        updatedAt: new Date().toISOString()
      };
      writeJson('image_api.json', next);
      return sendJson(res, 200, getPublicImageApiStatus());
    }

    if (method === 'POST' && pathname === '/api/images/generate') {
      const body = await parseBody(req);
      const prompt = String(body.prompt || '').trim();
      if (!prompt) {
        return sendJson(res, 400, { error: '请提供生图提示词 prompt' });
      }
      const targetSubdir = SUBDIRS.includes(body.targetSubdir) ? body.targetSubdir : 'outfits';
      const prefix = String(body.filenamePrefix || 'seedream').replace(/[^a-zA-Z0-9_-]/g, '_');
      const result = await generateWithExternalImageApi({
        prompt,
        referenceMediaPaths: Array.isArray(body.referenceMediaPaths) ? body.referenceMediaPaths : [],
        size: body.size,
        outputFormat: body.outputFormat,
        background: body.background,
        watermark: body.watermark
      });
      const filename = `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${result.ext}`;
      fs.writeFileSync(path.join(IMAGES_DIR, targetSubdir, filename), result.buffer);
      return sendJson(res, 200, {
        ok: true,
        mediaPath: `/media/${targetSubdir}/${filename}`,
        model: result.model,
        usage: result.usage
      });
    }

    // 3. Wardrobe APIs (v2 structured + dual-track intake workflow: brand research OR offline manual direct)
    if (method === 'POST' && pathname === '/api/wardrobe/upload') {
      const body = await parseBody(req);
      const category = VALID_CATEGORIES.includes(body.category) ? body.category : '上衣';
      const owner = normalizeOwner(body.owner);
      const intakeMode = body.intakeMode === 'manual_direct' ? 'manual_direct' : 'brand_research';
      const originalImage = saveDataUrlImage(body.imageDataUrl, 'originals', `garment_${owner}`);
      let flatlayImage = null;
      let status = 'pending_flatlay';
      let intakeStatus = 'pending_research';
      let imageSource = 'original_pending';
      let verifiedByUser = false;
      let verifiedAt = null;

      if (body.flatlayDataUrl) {
        flatlayImage = saveDataUrlImage(body.flatlayDataUrl, 'flatlays', `flatlay_${owner}`);
        status = 'ready';
        intakeStatus = intakeMode === 'manual_direct' ? 'confirmed' : 'awaiting_confirm';
        imageSource = 'official_product';
      }

      const db = readJson('wardrobe.json', { items: [] });
      const countInCat =
        (db.items || []).filter((i) => i.category === category && (i.owner || 'female') === owner).length + 1;

      const brandHint = String(body.brandHint || '').trim();
      const colorPrimary = String(body.color || '').trim();
      const thickness = ['轻薄', '适中', '偏厚', '加厚保暖'].includes(body.thickness) ? body.thickness : '适中';
      const inferred = inferTempByThickness(category, thickness);

      const specs = createEmptySpecs(
        category,
        colorPrimary,
        intakeMode === 'manual_direct' ? brandHint || '无品牌 / 线下自购' : brandHint
      );

      if (body.sizeHint) specs.fitAndLength.sizeTag = String(body.sizeHint).trim();
      if (body.fit) specs.fitAndLength.fit = String(body.fit).trim();
      if (body.lengthType) specs.fitAndLength.lengthType = String(body.lengthType).trim();
      if (body.lengthCm !== undefined && body.lengthCm !== '' && body.lengthCm !== null) {
        specs.fitAndLength.lengthCm = Number(body.lengthCm);
      }
      if (body.subCategory) specs.subCategory = String(body.subCategory).trim();
      if (body.layerRole) specs.layerRole = String(body.layerRole).trim();
      if (body.material) specs.fabricAndWarmth.material = String(body.material).trim();
      if (body.lining) specs.fabricAndWarmth.lining = String(body.lining).trim();
      if (body.thickness) specs.fabricAndWarmth.thickness = thickness;
      if (body.colorTone) specs.color.tone = String(body.colorTone).trim();
      if (body.windproof !== undefined) specs.fabricAndWarmth.windproof = Boolean(body.windproof);
      if (body.waterResistant !== undefined) specs.fabricAndWarmth.waterResistant = Boolean(body.waterResistant);
      if (body.pairingNotes || body.notes) {
        specs.styling.pairingNotes = String(body.pairingNotes || body.notes || '').trim();
      }
      if (category === '外套' && /黑/.test(colorPrimary)) {
        specs.styling.isBlackOuter = true;
      }
      if (['浅亮中性', '高饱和亮色'].includes(specs.color.tone)) {
        specs.styling.isBrightAccent = true;
      }

      if (intakeMode === 'manual_direct') {
        specs.fabricAndWarmth.tempRangeC = {
          min: body.tempMin !== undefined && body.tempMin !== '' ? Number(body.tempMin) : inferred.min,
          max: body.tempMax !== undefined && body.tempMax !== '' ? Number(body.tempMax) : inferred.max
        };
        specs.fabricAndWarmth.seasons =
          Array.isArray(body.seasons) && body.seasons.length ? body.seasons : inferred.seasons;
        intakeStatus = 'confirmed';
        verifiedByUser = true;
        verifiedAt = new Date().toISOString();
        status = 'ready';
        if (!flatlayImage) {
          imageSource = body.needAiFlatlay ? 'needs_ai_flatlay' : 'original_accepted';
        }
      }

      const defaultTitleParts = [
        intakeMode === 'manual_direct' ? colorPrimary : brandHint || colorPrimary,
        specs.subCategory || (body.material ? `${body.material.split(/[+/、 ]/)[0]}${category}` : category)
      ].filter(Boolean);

      const autoName =
        (body.name || '').trim() ||
        (defaultTitleParts.length > 1 ? defaultTitleParts.join(' ') : `${defaultTitleParts[0] || category} #${countInCat}`);

      const item = normalizeGarmentItem({
        id: makeId('item'),
        owner,
        name: autoName,
        category,
        color: colorPrimary,
        season:
          specs.fabricAndWarmth.seasons.length > 0
            ? specs.fabricAndWarmth.seasons.join('/')
            : (body.season || '').trim() || '当季',
        notes: (body.notes || '').trim(),
        originalImage,
        flatlayImage,
        intakeMode,
        imageSource,
        status,
        intakeStatus,
        specs,
        research:
          intakeMode === 'manual_direct'
            ? {
                searchedAt: null,
                confidence: '用户线下自购直录（参数已人工填写确认）',
                sources: ['用户录入时自填参数'],
                verifyChecklist: body.needAiFlatlay
                  ? ['用户标记希望补转纯白底平铺图（无品牌线下款，可随时 AI 补转）']
                  : []
              }
            : {
                searchedAt: null,
                confidence: '',
                sources: [],
                verifyChecklist: ['等待检索品牌款型、材质厚度衣长，并优先寻找官方标准白底商品图（找不到才 AI 生图）']
              },
        wearCount: 0,
        lastWornAt: null,
        verifiedByUser,
        verifiedAt,
        createdAt: new Date().toISOString()
      });

      db.items.unshift(item);
      writeJson('wardrobe.json', db);
      return sendJson(res, 201, { item });
    }

    if (method === 'POST' && pathname === '/api/wardrobe/confirm-all') {
      const body = await parseBody(req);
      const owner = normalizeOwner(body.owner);
      const db = readJson('wardrobe.json', { items: [] });
      const nowIso = new Date().toISOString();
      let confirmedCount = 0;

      db.items = (db.items || []).map((raw) => {
        const item = normalizeGarmentItem(raw);
        if (item.owner === owner && item.intakeStatus === 'awaiting_confirm') {
          item.intakeStatus = 'confirmed';
          item.verifiedByUser = true;
          item.verifiedAt = nowIso;
          item.llmSummary = buildLlmSummary(item);
          confirmedCount += 1;
        }
        return item;
      });
      writeJson('wardrobe.json', db);
      return sendJson(res, 200, { ok: true, confirmedCount });
    }

    const wardrobeFetchImgMatch = pathname.match(/^\/api\/wardrobe\/([^/]+)\/fetch-image$/);
    if (method === 'POST' && wardrobeFetchImgMatch) {
      const id = wardrobeFetchImgMatch[1];
      const body = await parseBody(req);
      const imageUrl = String(body.imageUrl || '').trim();
      if (!/^https?:\/\//i.test(imageUrl)) {
        return sendJson(res, 400, { error: '请输入有效的 http/https 官方商品图链接' });
      }
      const db = readJson('wardrobe.json', { items: [] });
      const idx = db.items.findIndex((i) => i.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该衣物' });

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      try {
        const resp = await fetch(imageUrl, {
          signal: controller.signal,
          headers: { 'User-Agent': 'Mozilla/5.0 WardrobeStudio/2.0' }
        });
        clearTimeout(timeout);
        if (!resp.ok) {
          return sendJson(res, 400, { error: `官图链接下载失败 (HTTP ${resp.status})` });
        }
        const ct = (resp.headers.get('content-type') || '').toLowerCase();
        if (!ct.startsWith('image/')) {
          return sendJson(res, 400, { error: '该链接返回的不是图片文件，请复制具体图片地址' });
        }
        const buf = Buffer.from(await resp.arrayBuffer());
        if (!buf.length || buf.length > 25 * 1024 * 1024) {
          return sendJson(res, 400, { error: '图片为空或体积超过 25MB' });
        }
        let ext = 'jpg';
        if (ct.includes('png')) ext = 'png';
        else if (ct.includes('webp')) ext = 'webp';

        const freshDb = readJson('wardrobe.json', { items: [] });
        const freshIdx = freshDb.items.findIndex((i) => i.id === id);
        if (freshIdx === -1) return sendJson(res, 404, { error: '找不到该衣物' });
        const current = normalizeGarmentItem(freshDb.items[freshIdx]);
        deleteMediaIfOwned(current.flatlayImage);
        const filename = `official_${current.owner}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${ext}`;
        fs.writeFileSync(path.join(IMAGES_DIR, 'flatlays', filename), buf);
        current.flatlayImage = `/media/flatlays/${filename}`;
        current.imageSource = 'official_product';
        current.productImageUrl = imageUrl;
        current.status = 'ready';
        freshDb.items[freshIdx] = current;
        writeJson('wardrobe.json', freshDb);
        return sendJson(res, 200, { item: current });
      } catch (fetchErr) {
        clearTimeout(timeout);
        return sendJson(res, 400, { error: `拉取官图失败：${fetchErr.message}` });
      }
    }

    const wardrobeGenFlatlayMatch = pathname.match(/^\/api\/wardrobe\/([^/]+)\/generate-flatlay$/);
    if (method === 'POST' && wardrobeGenFlatlayMatch) {
      const id = wardrobeGenFlatlayMatch[1];
      const body = await parseBody(req);
      const db = readJson('wardrobe.json', { items: [] });
      const idx = db.items.findIndex((i) => i.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该衣物' });

      const current = normalizeGarmentItem(db.items[idx]);
      if (!current.originalImage) {
        return sendJson(res, 400, { error: '该衣物缺少原始实拍图，无法参考生成白底平铺图' });
      }

      const prompt = String(body.prompt || '').trim() || buildGarmentFlatlayPrompt(current, body.extraInstruction || '');
      const result = await generateWithExternalImageApi({
        prompt,
        referenceMediaPaths: [current.originalImage],
        size: body.size || '2K',
        outputFormat: body.outputFormat || 'png',
        watermark: false
      });

      const freshDb = readJson('wardrobe.json', { items: [] });
      const freshIdx = freshDb.items.findIndex((i) => i.id === id);
      if (freshIdx === -1) return sendJson(res, 404, { error: '找不到该衣物' });
      const latest = normalizeGarmentItem(freshDb.items[freshIdx]);
      deleteMediaIfOwned(latest.flatlayImage);
      const filename = `seedream_${latest.owner}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}.${result.ext}`;
      fs.writeFileSync(path.join(IMAGES_DIR, 'flatlays', filename), result.buffer);
      latest.flatlayImage = `/media/flatlays/${filename}`;
      latest.imageSource = 'ai_flatlay';
      latest.status = 'ready';
      const srcNote = `外接生图 API 生成纯白底平铺图（${result.model}，无水印）`;
      if (!latest.research.sources.includes(srcNote)) {
        latest.research.sources.push(srcNote);
      }
      freshDb.items[freshIdx] = latest;
      writeJson('wardrobe.json', freshDb);
      return sendJson(res, 200, {
        item: latest,
        model: result.model,
        usage: result.usage,
        promptUsed: prompt
      });
    }

    const wardrobeConfirmMatch = pathname.match(/^\/api\/wardrobe\/([^/]+)\/confirm$/);
    if (method === 'POST' && wardrobeConfirmMatch) {
      const id = wardrobeConfirmMatch[1];
      const body = await parseBody(req);
      const db = readJson('wardrobe.json', { items: [] });
      const idx = db.items.findIndex((i) => i.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该衣物' });

      const current = normalizeGarmentItem(db.items[idx]);
      if (body.name !== undefined) current.name = String(body.name).trim() || current.name;
      if (body.category !== undefined && VALID_CATEGORIES.includes(body.category)) {
        current.category = body.category;
      }
      if (body.notes !== undefined) current.notes = String(body.notes).trim();
      if (body.specs) {
        current.specs = deepMergeSpecs(current.specs, body.specs);
      }
      if (body.flatlayDataUrl) {
        deleteMediaIfOwned(current.flatlayImage);
        current.flatlayImage = saveDataUrlImage(body.flatlayDataUrl, 'flatlays', `flatlay_${current.owner}`);
        current.status = 'ready';
      }
      current.color = current.specs.color?.primary || current.color;
      if (Array.isArray(current.specs.fabricAndWarmth?.seasons) && current.specs.fabricAndWarmth.seasons.length) {
        current.season = current.specs.fabricAndWarmth.seasons.join('/');
      }
      current.intakeStatus = 'confirmed';
      current.verifiedByUser = true;
      current.verifiedAt = new Date().toISOString();
      current.llmSummary = buildLlmSummary(current);

      db.items[idx] = current;
      writeJson('wardrobe.json', db);
      return sendJson(res, 200, { item: current });
    }

    const wardrobeWearMatch = pathname.match(/^\/api\/wardrobe\/([^/]+)\/wear$/);
    if (method === 'POST' && wardrobeWearMatch) {
      const id = wardrobeWearMatch[1];
      const db = readJson('wardrobe.json', { items: [] });
      const idx = db.items.findIndex((i) => i.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该衣物' });
      const item = normalizeGarmentItem(db.items[idx]);
      item.wearCount = (item.wearCount || 0) + 1;
      item.lastWornAt = new Date().toISOString();
      db.items[idx] = item;
      writeJson('wardrobe.json', db);
      return sendJson(res, 200, { item });
    }

    const wardrobeIdMatch = pathname.match(/^\/api\/wardrobe\/([^/]+)$/);
    if (wardrobeIdMatch) {
      const id = wardrobeIdMatch[1];
      const db = readJson('wardrobe.json', { items: [] });
      const idx = db.items.findIndex((i) => i.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该衣物' });

      if (method === 'PATCH') {
        const body = await parseBody(req);
        const item = normalizeGarmentItem(db.items[idx]);
        if (body.name !== undefined) item.name = String(body.name).trim() || item.name;
        if (body.owner !== undefined && VALID_PERSONS.includes(body.owner)) {
          item.owner = body.owner;
        }
        if (body.category !== undefined && VALID_CATEGORIES.includes(body.category)) {
          item.category = body.category;
        }
        if (body.color !== undefined) {
          item.color = String(body.color).trim();
          item.specs.color.primary = item.color;
        }
        if (body.season !== undefined) item.season = String(body.season).trim();
        if (body.notes !== undefined) item.notes = String(body.notes).trim();
        if (body.wearCount !== undefined && Number.isFinite(Number(body.wearCount))) {
          item.wearCount = Math.max(0, Number(body.wearCount));
        }
        if (body.specs) {
          item.specs = deepMergeSpecs(item.specs, body.specs);
          item.color = item.specs.color?.primary || item.color;
          if (Array.isArray(item.specs.fabricAndWarmth?.seasons) && item.specs.fabricAndWarmth.seasons.length) {
            item.season = item.specs.fabricAndWarmth.seasons.join('/');
          }
        }
        if (body.research) {
          item.research = { ...item.research, ...body.research };
        }
        if (body.flatlayDataUrl) {
          deleteMediaIfOwned(item.flatlayImage);
          item.flatlayImage = saveDataUrlImage(body.flatlayDataUrl, 'flatlays', `flatlay_${item.owner}`);
          item.imageSource = body.imageSource || 'official_product';
          item.status = 'ready';
        }
        if (body.imageSource && ['official_product', 'ai_flatlay', 'needs_ai_flatlay', 'original_accepted', 'original_pending'].includes(body.imageSource)) {
          item.imageSource = body.imageSource;
        }
        if (body.productImageUrl !== undefined) {
          item.productImageUrl = String(body.productImageUrl || '').trim();
        }
        if (body.status && ['pending_flatlay', 'ready'].includes(body.status)) {
          item.status = body.status;
        }
        if (body.intakeStatus && VALID_INTAKE_STATUSES.includes(body.intakeStatus)) {
          item.intakeStatus = body.intakeStatus;
          if (body.intakeStatus === 'confirmed') {
            item.verifiedByUser = true;
            item.verifiedAt = new Date().toISOString();
          }
        }
        item.llmSummary = buildLlmSummary(item);
        db.items[idx] = item;
        writeJson('wardrobe.json', db);
        return sendJson(res, 200, { item });
      }

      if (method === 'DELETE') {
        const [removed] = db.items.splice(idx, 1);
        deleteMediaIfOwned(removed.originalImage);
        deleteMediaIfOwned(removed.flatlayImage);
        writeJson('wardrobe.json', db);
        return sendJson(res, 200, { ok: true, id });
      }
    }

    // 4. Outfits / Lookbook APIs
    if (method === 'POST' && pathname === '/api/outfits') {
      const body = await parseBody(req);
      const owner = normalizeOwner(body.owner);
      const linenCoverImage = body.linenCoverDataUrl
        ? saveDataUrlImage(body.linenCoverDataUrl, 'outfits', `linen_${owner}`)
        : null;
      const modelTryonImage = body.modelTryonDataUrl
        ? saveDataUrlImage(body.modelTryonDataUrl, 'outfits', `tryon_${owner}`)
        : null;

      if (!linenCoverImage && !modelTryonImage) {
        return sendJson(res, 400, { error: '请至少上传一张麻布平铺图或模特上身图' });
      }

      const db = readJson('outfits.json', { outfits: [] });
      const missingItems = Array.isArray(body.missingItems)
        ? body.missingItems
            .map((m) => ({
              name: String(m.name || '').trim(),
              category: String(m.category || '其他配饰').trim()
            }))
            .filter((m) => m.name)
        : [];

      const outfit = {
        id: makeId('outfit'),
        owner,
        title: (body.title || '').trim() || `${body.temperature || '日常'} 穿搭方案`,
        temperature: (body.temperature || '').trim() || '未标温度',
        source: body.source === 'worn' ? 'worn' : 'ai',
        linenCoverImage,
        modelTryonImage,
        wardrobeItemIds: Array.isArray(body.wardrobeItemIds) ? body.wardrobeItemIds : [],
        itemLabels: Array.isArray(body.itemLabels)
          ? body.itemLabels.map((s) => String(s).trim()).filter(Boolean)
          : [],
        missingItems,
        stylingNotes: (body.stylingNotes || '').trim(),
        wornDates: body.source === 'worn' ? [new Date().toISOString().slice(0, 10)] : [],
        createdAt: new Date().toISOString()
      };

      db.outfits.unshift(outfit);
      writeJson('outfits.json', db);

      if (missingItems.length > 0 && body.syncGaps !== false) {
        const gapsDb = readJson('gaps.json', { gaps: [] });
        for (const m of missingItems) {
          const exists = gapsDb.gaps.some(
            (g) =>
              g.owner === owner &&
              g.name.toLowerCase() === m.name.toLowerCase() &&
              g.status === 'open'
          );
          if (!exists) {
            gapsDb.gaps.unshift({
              id: makeId('gap'),
              owner,
              name: m.name,
              category: m.category,
              reason: `搭配「${outfit.title}」(${outfit.temperature}) 中需要`,
              outfitId: outfit.id,
              status: 'open',
              createdAt: new Date().toISOString()
            });
          }
        }
        writeJson('gaps.json', gapsDb);
      }

      return sendJson(res, 201, { outfit });
    }

    const outfitWearMatch = pathname.match(/^\/api\/outfits\/([^/]+)\/wear$/);
    if (method === 'POST' && outfitWearMatch) {
      const id = outfitWearMatch[1];
      const db = readJson('outfits.json', { outfits: [] });
      const outfit = db.outfits.find((o) => o.id === id);
      if (!outfit) return sendJson(res, 404, { error: '找不到该穿搭卡片' });
      const today = new Date().toISOString().slice(0, 10);
      outfit.wornDates = outfit.wornDates || [];
      outfit.wornDates.unshift(today);
      writeJson('outfits.json', db);

      if (Array.isArray(outfit.wardrobeItemIds) && outfit.wardrobeItemIds.length > 0) {
        const wDb = readJson('wardrobe.json', { items: [] });
        const nowIso = new Date().toISOString();
        let changed = false;
        for (const wid of outfit.wardrobeItemIds) {
          const found = wDb.items.find((i) => i.id === wid);
          if (found) {
            found.wearCount = (found.wearCount || 0) + 1;
            found.lastWornAt = nowIso;
            changed = true;
          }
        }
        if (changed) writeJson('wardrobe.json', wDb);
      }
      return sendJson(res, 200, { outfit });
    }

    const outfitIdMatch = pathname.match(/^\/api\/outfits\/([^/]+)$/);
    if (outfitIdMatch) {
      const id = outfitIdMatch[1];
      const db = readJson('outfits.json', { outfits: [] });
      const idx = db.outfits.findIndex((o) => o.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该穿搭卡片' });

      if (method === 'DELETE') {
        const [removed] = db.outfits.splice(idx, 1);
        deleteMediaIfOwned(removed.linenCoverImage);
        deleteMediaIfOwned(removed.modelTryonImage);
        writeJson('outfits.json', db);
        return sendJson(res, 200, { ok: true, id });
      }
    }

    // 5. Inspirations APIs
    if (method === 'POST' && pathname === '/api/inspirations') {
      const body = await parseBody(req);
      const owner = normalizeOwner(body.owner);
      const image = saveDataUrlImage(body.imageDataUrl, 'inspirations', `insp_${owner}`);
      const db = readJson('inspirations.json', { inspirations: [] });
      const tags = Array.isArray(body.styleTags)
        ? body.styleTags.map((s) => String(s).trim()).filter(Boolean)
        : String(body.styleTags || '')
            .split(/[,，、\s]+/)
            .map((s) => s.trim())
            .filter(Boolean);

      const entry = {
        id: makeId('insp'),
        owner,
        image,
        note: (body.note || '').trim(),
        styleTags: tags,
        aiSummary: (body.aiSummary || '').trim(),
        learned: Boolean(body.aiSummary),
        createdAt: new Date().toISOString()
      };
      db.inspirations.unshift(entry);
      writeJson('inspirations.json', db);
      return sendJson(res, 201, { inspiration: entry });
    }

    const inspIdMatch = pathname.match(/^\/api\/inspirations\/([^/]+)$/);
    if (inspIdMatch) {
      const id = inspIdMatch[1];
      const db = readJson('inspirations.json', { inspirations: [] });
      const idx = db.inspirations.findIndex((i) => i.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该灵感截图' });

      if (method === 'PATCH') {
        const body = await parseBody(req);
        const entry = db.inspirations[idx];
        if (body.owner !== undefined && VALID_PERSONS.includes(body.owner)) {
          entry.owner = body.owner;
        }
        if (body.note !== undefined) entry.note = String(body.note).trim();
        if (body.styleTags !== undefined) {
          entry.styleTags = Array.isArray(body.styleTags)
            ? body.styleTags.map((s) => String(s).trim()).filter(Boolean)
            : String(body.styleTags)
                .split(/[,，、\s]+/)
                .map((s) => s.trim())
                .filter(Boolean);
        }
        if (body.aiSummary !== undefined) {
          entry.aiSummary = String(body.aiSummary).trim();
          entry.learned = Boolean(entry.aiSummary);
        }
        writeJson('inspirations.json', db);
        return sendJson(res, 200, { inspiration: entry });
      }

      if (method === 'DELETE') {
        const [removed] = db.inspirations.splice(idx, 1);
        deleteMediaIfOwned(removed.image);
        writeJson('inspirations.json', db);
        return sendJson(res, 200, { ok: true, id });
      }
    }

    // 6. Studio (Per-Person Model & Per-Person Background) APIs
    if (method === 'PATCH' && pathname === '/api/studio/active-person') {
      const body = await parseBody(req);
      if (!VALID_PERSONS.includes(body.person)) {
        return sendJson(res, 400, { error: '无效的人物标识' });
      }
      const studio = readJson('studio.json', {});
      studio.activePerson = body.person;
      writeJson('studio.json', studio);
      return sendJson(res, 200, { studio });
    }

    const studioModelMatch = pathname.match(/^\/api\/studio\/models\/(female|male)$/);
    if (method === 'PATCH' && studioModelMatch) {
      const person = studioModelMatch[1];
      const body = await parseBody(req);
      const studio = readJson('studio.json', {});
      const model = studio.models?.[person];
      if (!model) return sendJson(res, 404, { error: '找不到该模特档案' });

      if (body.mode && ['default', 'personal'].includes(body.mode)) {
        model.mode = body.mode;
      }
      if (body.heightCm !== undefined) {
        model.heightCm =
          body.heightCm === '' || body.heightCm === null ? null : Number(body.heightCm);
      }
      if (body.weightJin !== undefined) {
        const jin =
          body.weightJin === '' || body.weightJin === null ? null : Number(body.weightJin);
        model.weightJin = jin;
        model.weightKg = jin !== null && Number.isFinite(jin) ? Number((jin / 2).toFixed(1)) : null;
      } else if (body.weightKg !== undefined) {
        const kg =
          body.weightKg === '' || body.weightKg === null ? null : Number(body.weightKg);
        model.weightKg = kg;
        model.weightJin = kg !== null && Number.isFinite(kg) ? Number((kg * 2).toFixed(1)) : null;
      }
      if (body.bodyNotes !== undefined) {
        model.bodyNotes = String(body.bodyNotes).trim();
      }
      writeJson('studio.json', studio);
      return sendJson(res, 200, { studio });
    }

    const studioCardPostMatch = pathname.match(/^\/api\/studio\/models\/(female|male)\/card$/);
    if (method === 'POST' && studioCardPostMatch) {
      const person = studioCardPostMatch[1];
      const body = await parseBody(req);
      if (!VALID_MODEL_SLOTS.includes(body.slot)) {
        return sendJson(res, 400, { error: '无效的模特卡位置' });
      }
      const studio = readJson('studio.json', {});
      const model = studio.models?.[person];
      if (!model) return sendJson(res, 404, { error: '找不到该模特档案' });
      model.personalCards = model.personalCards || {};
      if (model.personalCards[body.slot]) {
        deleteMediaIfOwned(model.personalCards[body.slot]);
      }
      const savedUrl = saveDataUrlImage(body.imageDataUrl, 'models', `${person}_${body.slot}`);
      model.personalCards[body.slot] = savedUrl;
      if (model.personalCards.front && model.personalCards.face) {
        model.mode = 'personal';
      }
      writeJson('studio.json', studio);
      return sendJson(res, 200, { studio });
    }

    const studioCardDelMatch = pathname.match(/^\/api\/studio\/models\/(female|male)\/card\/([^/]+)$/);
    if (method === 'DELETE' && studioCardDelMatch) {
      const person = studioCardDelMatch[1];
      const slot = studioCardDelMatch[2];
      if (!VALID_MODEL_SLOTS.includes(slot)) {
        return sendJson(res, 400, { error: '无效的模特卡位置' });
      }
      const studio = readJson('studio.json', {});
      const model = studio.models?.[person];
      if (model?.personalCards?.[slot]) {
        deleteMediaIfOwned(model.personalCards[slot]);
        model.personalCards[slot] = null;
        const hasAny = VALID_MODEL_SLOTS.some((s) => model.personalCards[s]);
        if (!hasAny) model.mode = 'default';
        writeJson('studio.json', studio);
      }
      return sendJson(res, 200, { studio });
    }

    const bgPostMatch = pathname.match(/^\/api\/studio\/models\/(female|male)\/backgrounds$/);
    if (method === 'POST' && bgPostMatch) {
      const person = bgPostMatch[1];
      const body = await parseBody(req);
      const image = saveDataUrlImage(body.imageDataUrl, 'backgrounds', `bg_${person}`);
      const studio = readJson('studio.json', {});
      const model = studio.models?.[person];
      if (!model) return sendJson(res, 404, { error: '找不到该空间' });
      model.background = model.background || { activeId: null, items: [] };
      const bg = {
        id: makeId(`bg_${person}`),
        name: (body.name || '').trim() || `自家背景 ${model.background.items.length}`,
        image,
        isDefault: false,
        createdAt: new Date().toISOString()
      };
      model.background.items.push(bg);
      if (body.setActive !== false) {
        model.background.activeId = bg.id;
      }
      writeJson('studio.json', studio);
      return sendJson(res, 201, { studio, background: bg });
    }

    const bgActiveMatch = pathname.match(/^\/api\/studio\/models\/(female|male)\/backgrounds\/active$/);
    if (method === 'PATCH' && bgActiveMatch) {
      const person = bgActiveMatch[1];
      const body = await parseBody(req);
      const studio = readJson('studio.json', {});
      const model = studio.models?.[person];
      if (!model) return sendJson(res, 404, { error: '找不到该空间' });
      const exists = (model.background?.items || []).some((b) => b.id === body.activeId);
      if (!exists) return sendJson(res, 404, { error: '找不到指定背景' });
      model.background.activeId = body.activeId;
      writeJson('studio.json', studio);
      return sendJson(res, 200, { studio });
    }

    const bgDelMatch = pathname.match(/^\/api\/studio\/models\/(female|male)\/backgrounds\/([^/]+)$/);
    if (method === 'DELETE' && bgDelMatch) {
      const person = bgDelMatch[1];
      const id = bgDelMatch[2];
      const studio = readJson('studio.json', {});
      const model = studio.models?.[person];
      const items = model?.background?.items || [];
      const idx = items.findIndex((b) => b.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该背景' });
      if (items[idx].isDefault) {
        return sendJson(res, 400, { error: '默认家居玻璃门背景不可删除' });
      }
      const [removed] = items.splice(idx, 1);
      deleteMediaIfOwned(removed.image);
      if (model.background.activeId === id) {
        const def = items.find((b) => b.isDefault) || items[0];
        model.background.activeId = def ? def.id : null;
      }
      writeJson('studio.json', studio);
      return sendJson(res, 200, { studio });
    }

    // 7. Rules APIs
    if (method === 'POST' && pathname === '/api/rules') {
      const body = await parseBody(req);
      const content = String(body.content || '').trim();
      if (!content) return sendJson(res, 400, { error: '规则内容不能为空' });
      const owner = normalizeOwner(body.owner);
      const db = readJson('rules.json', { rules: [] });
      const rule = {
        id: makeId('rule'),
        owner,
        title: String(body.title || '').trim() || content.slice(0, 18),
        content,
        source: String(body.source || '').trim() || '手动新增',
        enabled: true,
        createdAt: new Date().toISOString()
      };
      db.rules.push(rule);
      writeJson('rules.json', db);
      return sendJson(res, 201, { rule });
    }

    const ruleIdMatch = pathname.match(/^\/api\/rules\/([^/]+)$/);
    if (ruleIdMatch) {
      const id = ruleIdMatch[1];
      const db = readJson('rules.json', { rules: [] });
      const idx = db.rules.findIndex((r) => r.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该规则' });

      if (method === 'PATCH') {
        const body = await parseBody(req);
        const rule = db.rules[idx];
        if (body.title !== undefined) rule.title = String(body.title).trim() || rule.title;
        if (body.content !== undefined) rule.content = String(body.content).trim() || rule.content;
        if (body.enabled !== undefined) rule.enabled = Boolean(body.enabled);
        writeJson('rules.json', db);
        return sendJson(res, 200, { rule });
      }

      if (method === 'DELETE') {
        db.rules.splice(idx, 1);
        writeJson('rules.json', db);
        return sendJson(res, 200, { ok: true, id });
      }
    }

    // 8. Gap List APIs
    if (method === 'POST' && pathname === '/api/gaps') {
      const body = await parseBody(req);
      const name = String(body.name || '').trim();
      if (!name) return sendJson(res, 400, { error: '请填写缺少的单品名称' });
      const owner = normalizeOwner(body.owner);
      const db = readJson('gaps.json', { gaps: [] });
      const gap = {
        id: makeId('gap'),
        owner,
        name,
        category: String(body.category || '其他配饰').trim(),
        reason: String(body.reason || '').trim(),
        outfitId: body.outfitId || null,
        status: 'open',
        createdAt: new Date().toISOString()
      };
      db.gaps.unshift(gap);
      writeJson('gaps.json', db);
      return sendJson(res, 201, { gap });
    }

    const gapIdMatch = pathname.match(/^\/api\/gaps\/([^/]+)$/);
    if (gapIdMatch) {
      const id = gapIdMatch[1];
      const db = readJson('gaps.json', { gaps: [] });
      const idx = db.gaps.findIndex((g) => g.id === id);
      if (idx === -1) return sendJson(res, 404, { error: '找不到该缺口记录' });

      if (method === 'PATCH') {
        const body = await parseBody(req);
        const gap = db.gaps[idx];
        if (body.status && ['open', 'acquired'].includes(body.status)) gap.status = body.status;
        if (body.name !== undefined) gap.name = String(body.name).trim() || gap.name;
        if (body.category !== undefined) gap.category = String(body.category).trim();
        if (body.reason !== undefined) gap.reason = String(body.reason).trim();
        writeJson('gaps.json', db);
        return sendJson(res, 200, { gap });
      }

      if (method === 'DELETE') {
        db.gaps.splice(idx, 1);
        writeJson('gaps.json', db);
        return sendJson(res, 200, { ok: true, id });
      }
    }

    // 9. Local Media files
    if (method === 'GET' && pathname.startsWith('/media/')) {
      const rel = pathname.slice('/media/'.length);
      const parts = rel.split('/');
      if (parts.length !== 2 || !SUBDIRS.includes(parts[0])) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const filename = parts[1];
      if (filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
        res.writeHead(400);
        res.end('Bad Request');
        return;
      }
      const target = path.join(IMAGES_DIR, parts[0], filename);
      return sendFile(res, target, 'public, max-age=3600');
    }

    // 10. Static Frontend
    if (method === 'GET') {
      const cleanPath = pathname === '/' ? '/index.html' : pathname;
      const target = path.normalize(path.join(PUBLIC_DIR, cleanPath));
      if (!target.startsWith(PUBLIC_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      return sendFile(res, target, 'no-cache');
    }

    sendJson(res, 404, { error: '接口不存在' });
  } catch (err) {
    console.error('[wardrobe-studio]', err);
    sendJson(res, err.statusCode || 500, { error: err.message || '本地服务异常' });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`私人衣橱后台已启动（仅本机可访问）: http://${HOST}:${PORT}`);
  console.log(`本地数据目录: ${DATA_DIR}`);
});
