'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const OUT_DIR = path.join(ROOT_DIR, 'ai-context');

const CATEGORY_ORDER = ['外套', '上衣', '下装', '鞋子'];
const DEFAULT_REPO = 'heerbuton/wardrobe-studio';
const DEFAULT_BRANCH = 'main';

function readJson(filename, fallback) {
  const filePath = path.join(DATA_DIR, filename);
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function detectRepoSlug() {
  if (process.env.GITHUB_REPO && process.env.GITHUB_REPO.includes('/')) {
    return process.env.GITHUB_REPO.trim();
  }
  try {
    const remote = execSync('git remote get-url origin', {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8'
    }).trim();
    const sshMatch = remote.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/i);
    if (sshMatch) return sshMatch[1];
  } catch {
    // Fallback when git remote is not initialized yet.
  }
  return DEFAULT_REPO;
}

function detectBranch() {
  if (process.env.GITHUB_BRANCH) return process.env.GITHUB_BRANCH.trim();
  try {
    const branch = execSync('git rev-parse --abbrev-ref HEAD', {
      cwd: ROOT_DIR,
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8'
    }).trim();
    if (branch && branch !== 'HEAD') return branch;
  } catch {
    // Ignore when no commits exist yet.
  }
  return DEFAULT_BRANCH;
}

function toRawUrl(repo, branch, repoRelPath) {
  if (!repoRelPath) return null;
  const cleanRel = repoRelPath.replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/');
  return `https://raw.githubusercontent.com/${repo}/${branch}/${cleanRel}`;
}

function mediaPathToPublicRepoPath(mediaPath) {
  if (!mediaPath || typeof mediaPath !== 'string') return null;
  const normalized = mediaPath.trim();
  if (normalized.startsWith('/media/flatlays/')) {
    const filename = path.basename(normalized);
    const rel = `data/images/flatlays/${filename}`;
    return fs.existsSync(path.join(ROOT_DIR, rel)) ? rel : null;
  }
  if (normalized === '/media/models/default-male.jpg' || normalized === '/media/models/default-female.jpg') {
    const rel = `data/images/models/${path.basename(normalized)}`;
    return fs.existsSync(path.join(ROOT_DIR, rel)) ? rel : null;
  }
  if (normalized === '/media/backgrounds/default-glass-door.jpg') {
    const rel = 'data/images/backgrounds/default-glass-door.jpg';
    return fs.existsSync(path.join(ROOT_DIR, rel)) ? rel : null;
  }
  return null;
}

function formatTempRange(range) {
  if (!range || (range.min == null && range.max == null)) return '未标定';
  const min = range.min != null ? `${range.min}` : '?';
  const max = range.max != null ? `${range.max}` : '?';
  return `${min}–${max}°C`;
}

function escapeTableCell(value) {
  return String(value ?? '—')
    .replace(/\|/g, '｜')
    .replace(/\r?\n/g, ' ')
    .trim() || '—';
}

function boolLabel(val) {
  return val ? '是' : '否';
}

function extractLatestTimestamp(records) {
  let latestMs = 0;
  let latestStr = null;
  for (const rec of records) {
    if (!rec || typeof rec !== 'object') continue;
    for (const key of ['verifiedAt', 'updatedAt', 'createdAt', 'lastWornAt']) {
      const val = rec[key];
      if (!val || typeof val !== 'string') continue;
      const ms = Date.parse(val);
      if (!Number.isNaN(ms) && ms > latestMs) {
        latestMs = ms;
        latestStr = val;
      }
    }
  }
  return latestStr || '未记录';
}

function sanitizeItem(item, repo, branch) {
  const flatlayRepoPath = mediaPathToPublicRepoPath(item.flatlayImage);
  const flatlayRawUrl = flatlayRepoPath ? toRawUrl(repo, branch, flatlayRepoPath) : null;
  const specs = item.specs || {};
  const color = specs.color || {};
  const fit = specs.fitAndLength || {};
  const fabric = specs.fabricAndWarmth || {};
  const details = specs.details || {};
  const styling = specs.styling || {};

  return {
    id: item.id,
    owner: item.owner,
    name: item.name,
    category: item.category,
    color: item.color || color.primary || '',
    season: item.season || (Array.isArray(fabric.seasons) ? fabric.seasons.join('/') : ''),
    intakeStatus: item.intakeStatus || 'confirmed',
    verifiedByUser: Boolean(item.verifiedByUser),
    wearCount: Number(item.wearCount || 0),
    lastWornAt: item.lastWornAt || null,
    imageSource: item.imageSource || null,
    flatlayRepoPath,
    flatlayRawUrl,
    productImageUrl: item.productImageUrl || null,
    llmSummary: item.llmSummary || '',
    specs: {
      brand: specs.brand || '',
      modelName: specs.modelName || '',
      sku: specs.sku || '',
      subCategory: specs.subCategory || '',
      layerRole: specs.layerRole || '',
      color: {
        primary: color.primary || '',
        secondary: color.secondary || '',
        hex: color.hex || '',
        tone: color.tone || '',
        pattern: color.pattern || ''
      },
      fitAndLength: {
        fit: fit.fit || '',
        lengthType: fit.lengthType || '',
        lengthCm: fit.lengthCm ?? null,
        sizeTag: fit.sizeTag || '',
        silhouetteNotes: fit.silhouetteNotes || ''
      },
      fabricAndWarmth: {
        material: fabric.material || '',
        texture: fabric.texture || '',
        thickness: fabric.thickness || '',
        lining: fabric.lining || '',
        weightOrFill: fabric.weightOrFill || '',
        tempRangeC: fabric.tempRangeC || null,
        layeredTempRangeC: fabric.layeredTempRangeC || null,
        seasons: Array.isArray(fabric.seasons) ? fabric.seasons : [],
        windproof: Boolean(fabric.windproof),
        waterResistant: Boolean(fabric.waterResistant)
      },
      details: {
        collar: details.collar || '',
        closure: details.closure || '',
        pockets: details.pockets || '',
        highlights: Array.isArray(details.highlights) ? details.highlights : []
      },
      styling: {
        styleTags: Array.isArray(styling.styleTags) ? styling.styleTags : [],
        formality: styling.formality || '',
        isBlackOuter: Boolean(styling.isBlackOuter),
        isBrightAccent: Boolean(styling.isBrightAccent),
        pairingNotes: styling.pairingNotes || ''
      }
    }
  };
}

function buildOwnerPayload(owner, sources, repo, branch) {
  const studioModel = (sources.studio.models && sources.studio.models[owner]) || {};
  const rawItems = (sources.wardrobe.items || []).filter((it) => it.owner === owner);
  const rawRules = (sources.rules.rules || []).filter((r) => r.owner === owner && r.enabled !== false);
  const rawGaps = (sources.gaps.gaps || []).filter((g) => g.owner === owner);
  const rawOutfits = (sources.outfits.outfits || []).filter((o) => o.owner === owner);
  const rawInspirations = (sources.inspirations.inspirations || []).filter((i) => i.owner === owner);

  const items = rawItems
    .map((it) => sanitizeItem(it, repo, branch))
    .sort((a, b) => {
      const catDiff = CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category);
      if (catDiff !== 0) return catDiff;
      return String(a.id).localeCompare(String(b.id));
    });

  const byCategory = {};
  for (const cat of CATEGORY_ORDER) {
    byCategory[cat] = items.filter((it) => it.category === cat).length;
  }

  const rules = rawRules.map((r) => ({
    id: r.id,
    title: r.title,
    content: r.content,
    source: r.source || '规则库'
  }));

  const gaps = rawGaps.map((g) => ({
    id: g.id,
    name: g.name || g.item || '',
    category: g.category || '',
    reason: g.reason || g.notes || '',
    status: g.status || 'open'
  }));

  const outfits = rawOutfits.map((o) => ({
    id: o.id,
    title: o.title || o.name || '',
    temperatureC: o.temperatureC ?? o.tempC ?? null,
    itemIds: Array.isArray(o.itemIds) ? o.itemIds : [],
    missingItems: Array.isArray(o.missingItems) ? o.missingItems : [],
    notes: o.notes || '',
    createdAt: o.createdAt || null
  }));

  const inspirations = rawInspirations.map((ins) => ({
    id: ins.id,
    title: ins.title || '',
    styleTags: Array.isArray(ins.styleTags) ? ins.styleTags : [],
    notes: ins.notes || ins.summary || '',
    createdAt: ins.createdAt || null
  }));

  const defaultModelRepoPath = mediaPathToPublicRepoPath(studioModel.defaultModelImage);
  const defaultBgRepoPath = mediaPathToPublicRepoPath('/media/backgrounds/default-glass-door.jpg');

  const profile = {
    label: studioModel.label || (owner === 'male' ? '男生' : '女生'),
    spaceName: studioModel.spaceName || (owner === 'male' ? '男生衣橱' : '女生衣橱'),
    gender: studioModel.gender || (owner === 'male' ? '男' : '女'),
    heightCm: studioModel.heightCm ?? null,
    weightJin: studioModel.weightJin ?? null,
    weightKg: studioModel.weightKg ?? null,
    bodyNotes: studioModel.bodyNotes || '',
    defaultModelRawUrl: defaultModelRepoPath ? toRawUrl(repo, branch, defaultModelRepoPath) : null,
    defaultBackgroundRawUrl: defaultBgRepoPath ? toRawUrl(repo, branch, defaultBgRepoPath) : null
  };

  const lastUpdated = extractLatestTimestamp([
    ...rawItems,
    ...rawRules,
    ...rawGaps,
    ...rawOutfits,
    ...rawInspirations
  ]);

  const hashInput = JSON.stringify({ profile, rules, gaps, outfits, inspirations, items });
  const dataHash = crypto.createHash('sha256').update(hashInput).digest('hex').slice(0, 12);

  return {
    schemaVersion: '2.0',
    exportType: 'wardrobe_ai_context',
    owner,
    repo,
    branch,
    dataHash,
    lastUpdated,
    profile,
    stats: {
      total: items.length,
      confirmed: items.filter((it) => it.intakeStatus === 'confirmed').length,
      awaitingConfirm: items.filter((it) => it.intakeStatus !== 'confirmed').length,
      byCategory
    },
    rules,
    gaps,
    outfits,
    inspirations,
    items
  };
}

function renderOwnerMarkdown(payload) {
  const { profile, stats, rules, gaps, outfits, inspirations, items } = payload;
  const lines = [];

  lines.push(`# ${profile.spaceName} · 外部 AI 完整上下文`);
  lines.push('');
  lines.push(`> 本文件由本地衣橱后台自动脱敏导出，**单文件包含该空间的全部衣物、参数、平铺图直链、身材比例与搭配规则**。外部 AI 只需读取本文件即可直接完成按温度/场景/风格的精准穿搭搭配，无需理解后台代码。`);
  lines.push('');
  lines.push(`- **仓库**: \`${payload.repo}\`（分支 \`${payload.branch}\`）`);
  lines.push(`- **数据指纹**: \`${payload.dataHash}\` | **最近数据更新时间**: \`${payload.lastUpdated}\``);
  lines.push(`- **全量库存统计**: 共 **${stats.total}** 件（已核对确认 ${stats.confirmed} 件）—— 外套 **${stats.byCategory['外套']}** 件 / 上衣 **${stats.byCategory['上衣']}** 件 / 下装 **${stats.byCategory['下装']}** 件 / 鞋子 **${stats.byCategory['鞋子']}** 双`);
  lines.push('');

  // 1. Profile
  lines.push('## 1. 穿着者身材画像');
  lines.push('');
  lines.push(`- **空间**: ${profile.spaceName}（${profile.gender}）`);
  lines.push(`- **身高体重**: ${profile.heightCm || '未知'}cm / ${profile.weightJin || '未知'}斤（${profile.weightKg || '未知'}kg）`);
  lines.push(`- **身形比例备注**: ${profile.bodyNotes || '无'}`);
  if (profile.defaultModelRawUrl) {
    lines.push(`- **默认虚拟模特图（非本人隐私照）**: ${profile.defaultModelRawUrl}`);
  }
  if (profile.defaultBackgroundRawUrl) {
    lines.push(`- **默认搭配背景图**: ${profile.defaultBackgroundRawUrl}`);
  }
  lines.push('');

  // 2. Rules
  lines.push('## 2. 必须严格遵守的搭配规则');
  lines.push('');
  lines.push('### 外部 AI 硬性约束（每次搭配必守）');
  lines.push('1. **零幻觉库存原则**：只能从下方「衣橱单品清单」中挑选已有衣物；如需建议补充衣柜里没有的配饰（如帽子、围巾、包、袜子等），必须单独标注为「【缺口建议】」，绝不能把未拥有的单品说成已拥有。');
  lines.push('2. **直接成套交付**：当用户问「今天 X 度穿什么」或指定场景时，直接给出一整套完整方案（外套 / 内搭中层 / 下装 / 鞋子 + 穿法细节 + 温区与色彩理由），不要反问让用户自己选。');
  lines.push('3. **精准对标结构化参数**：服装看单穿和叠穿温区，鞋履看适穿温度和跨季温区。逐件核对厚度、防风防水、黑外套标记、亮色提亮标记和平铺图，不凭品牌印象猜测。');
  lines.push('4. **输出规范**：每件推荐单品请写明「单品名称 + ID」，方便用户快速定位衣柜实物；如支持显示图片，可引用单品对应的标准白底商品图直链。');
  lines.push('');
  lines.push('### 本空间已启用的个人规则');
  if (rules.length === 0) {
    lines.push('- 暂无自定义规则。');
  } else {
    rules.forEach((rule, idx) => {
      lines.push(`${idx + 1}. **${rule.title}**（${rule.source}）：${rule.content}`);
    });
  }
  lines.push('');

  // 3. Quick-scan tables
  lines.push('## 3. 全量衣橱速览表');
  lines.push('');
  if (items.length === 0) {
    lines.push(`> 当前「${profile.spaceName}」尚未录入衣物。`);
    lines.push('');
  } else {
    for (const cat of CATEGORY_ORDER) {
      const group = items.filter((it) => it.category === cat);
      lines.push(`### ${cat}（${group.length} ${cat === '鞋子' ? '双' : '件'}）`);
      lines.push('');
      if (group.length === 0) {
        lines.push(`- 暂无${cat}记录。`);
        lines.push('');
        continue;
      }
      const tempHeading = cat === '鞋子' ? '适穿温度 / 跨季温区' : '单穿 / 叠穿温区';
      lines.push(`| # | ID | 单品名称 | 品牌 / 货号 | 主色 / 色调 | 厚度 / 尺码 | ${tempHeading} | 关键属性 |`);
      lines.push('|---|---|---|---|---|---|---|---|');
      group.forEach((it, idx) => {
        const sp = it.specs;
        const brandSku = [sp.brand, sp.sku].filter(Boolean).join(' · ') || '无品牌/自购';
        const colorInfo = [sp.color.primary || it.color, sp.color.tone].filter(Boolean).join(' / ');
        const thickSize = [sp.fabricAndWarmth.thickness, sp.fitAndLength.sizeTag].filter(Boolean).join(' / ') || '—';
        const tempInfo = `${formatTempRange(sp.fabricAndWarmth.tempRangeC)} / ${formatTempRange(sp.fabricAndWarmth.layeredTempRangeC)}`;
        const flags = [];
        if (sp.styling.isBlackOuter) flags.push('黑外套');
        if (sp.styling.isBrightAccent) flags.push('亮色提亮');
        if (sp.fabricAndWarmth.windproof) flags.push('防风');
        if (sp.fabricAndWarmth.waterResistant) flags.push('防水');
        if (sp.layerRole) flags.push(sp.layerRole);
        lines.push(
          `| ${idx + 1} | \`${it.id}\` | ${escapeTableCell(it.name)} | ${escapeTableCell(brandSku)} | ${escapeTableCell(colorInfo)} | ${escapeTableCell(thickSize)} | ${escapeTableCell(tempInfo)} | ${escapeTableCell(flags.join('、'))} |`
        );
      });
      lines.push('');
    }
  }

  // 4. Full structured cards
  lines.push('## 4. 全量单品结构化档案');
  lines.push('');
  if (items.length === 0) {
    lines.push(`当前无单品数据。`);
    lines.push('');
  } else {
    for (const cat of CATEGORY_ORDER) {
      const group = items.filter((it) => it.category === cat);
      if (group.length === 0) continue;
      const shoes = cat === '鞋子';
      lines.push(`### ${cat}档案（${group.length} ${shoes ? '双' : '件'}）`);
      lines.push('');
      group.forEach((it, idx) => {
        const sp = it.specs;
        const fw = sp.fabricAndWarmth;
        const fl = sp.fitAndLength;
        const dt = sp.details;
        const st = sp.styling;
        lines.push(`#### ${cat}-${idx + 1}. ${it.name}`);
        lines.push(`- **ID**: \`${it.id}\` | **一级分类**: ${it.category} | **细分品类**: ${sp.subCategory || '—'} | **穿着层级**: ${sp.layerRole || '—'} | **核对状态**: ${it.intakeStatus === 'confirmed' ? '已核对确认' : it.intakeStatus}`);
        lines.push(`- **品牌与款号**: 品牌=${sp.brand || '无品牌/线下自购'}；款名=${sp.modelName || '—'}；货号=${sp.sku || '无'}`);
        lines.push(`- **色彩**: 主色=${sp.color.primary || it.color || '—'}${sp.color.hex ? ` (${sp.color.hex})` : ''}；辅色/细节=${sp.color.secondary || '无'}；色调=${sp.color.tone || '—'}；图案=${sp.color.pattern || '纯色'}`);
        lines.push(`- **版型与尺码**: 版型=${fl.fit || '—'}；衣长/裤长=${fl.lengthType || '—'}${fl.lengthCm != null ? `（约 ${fl.lengthCm} cm）` : ''}；尺码=${fl.sizeTag || '未填'}`);
        if (fl.silhouetteNotes) {
          lines.push(`- **上身廓形**: ${fl.silhouetteNotes}`);
        }
        lines.push(`- **材质与保暖**: 厚度=${fw.thickness || '—'}；材质=${fw.material || '—'}；质感=${fw.texture || '—'}；内衬=${fw.lining || '—'}；克重/填充=${fw.weightOrFill || '—'}`);
        lines.push(`- **温区与功能**: ${shoes ? '适穿温度' : '单穿'} ${formatTempRange(fw.tempRangeC)} | ${shoes ? '跨季温区' : '叠穿'} ${formatTempRange(fw.layeredTempRangeC)} | 季节=${(fw.seasons && fw.seasons.length ? fw.seasons.join('/') : it.season) || '—'} | 防风=${boolLabel(fw.windproof)} | 防水/防泼水=${boolLabel(fw.waterResistant)}`);
        const detailParts = [
          dt.collar ? `领型/鞋口：${dt.collar}` : '',
          dt.closure ? `门襟/开合：${dt.closure}` : '',
          dt.pockets ? `口袋/结构：${dt.pockets}` : ''
        ].filter(Boolean);
        if (detailParts.length) {
          lines.push(`- **结构细节**: ${detailParts.join('；')}`);
        }
        if (dt.highlights && dt.highlights.length) {
          lines.push(`- **实物亮点**: ${dt.highlights.join('；')}`);
        }
        lines.push(`- **搭配标签**: 风格=${st.styleTags.join('、') || '—'} | 正式度=${st.formality || '—'} | 黑外套标记=${boolLabel(st.isBlackOuter)} | 亮色提亮=${boolLabel(st.isBrightAccent)} | 已穿次数=${it.wearCount}${it.lastWornAt ? `（最近 ${it.lastWornAt}）` : ''}`);
        if (st.pairingNotes) {
          lines.push(`- **搭配建议**: ${st.pairingNotes}`);
        }
        if (it.flatlayRawUrl) {
          lines.push(`- **标准白底商品图（GitHub Raw）**: ${it.flatlayRawUrl}`);
        }
        lines.push('');
      });
    }
  }

  // 5. Outfits
  lines.push('## 5. 历史穿搭记录（轮换参考）');
  lines.push('');
  if (outfits.length === 0) {
    lines.push('- 暂无已保存的穿搭记录。');
  } else {
    outfits.forEach((o, idx) => {
      lines.push(`${idx + 1}. **${o.title || o.id}**（温度：${o.temperatureC != null ? `${o.temperatureC}°C` : '未标'}）— 单品 IDs: ${o.itemIds.join(', ') || '无'}${o.notes ? `；备注：${o.notes}` : ''}`);
    });
  }
  lines.push('');

  // 6. Inspirations
  lines.push('## 6. 穿搭灵感与风格偏好');
  lines.push('');
  if (inspirations.length === 0) {
    lines.push('- 暂无已保存的穿搭灵感。');
  } else {
    inspirations.forEach((ins, idx) => {
      lines.push(`${idx + 1}. **${ins.title || ins.id}**（标签：${ins.styleTags.join('、') || '无'}）— ${ins.notes || '无说明'}`);
    });
  }
  lines.push('');

  // 7. Gaps
  lines.push('## 7. 缺口清单（衣柜尚未拥有）');
  lines.push('');
  if (gaps.length === 0) {
    lines.push('- 暂无缺口记录。');
  } else {
    gaps.forEach((g, idx) => {
      lines.push(`${idx + 1}. **${g.name}**（${g.category || '配饰/单品'}，状态：${g.status}）— ${g.reason || '无说明'}`);
    });
  }
  lines.push('');

  return lines.join('\n');
}

function renderIndexMarkdown(malePayload, femalePayload, repo, branch) {
  const baseRaw = `https://raw.githubusercontent.com/${repo}/${branch}/ai-context`;
  const lines = [
    '# Wardrobe AI Context · 外部 AI 穿搭索引',
    '',
    '> **给外部 AI 的说明**：你**不需要**读取本仓库的 `server.js`、`public/` 或任何后台代码。只需读取下方对应人物的**单文件全量档案**（Markdown 或 JSON 二选一），即可完整掌握其身材比例、全部在库单品、材质温区、平铺图链接及个人搭配规则。',
    '',
    '## 一、空间与直链入口（Raw URLs）',
    '',
    '| 空间 | 身材基准 | 在库总数 | 品类分布 | 推荐阅读（单文件 Markdown） | 结构化接口（JSON v2.0） |',
    '|---|---|---|---|---|---|',
    `| 男生衣橱 | ${malePayload.profile.heightCm}cm / ${malePayload.profile.weightJin}斤 | **${malePayload.stats.total}** 件 | 外套 ${malePayload.stats.byCategory['外套']} / 上衣 ${malePayload.stats.byCategory['上衣']} / 下装 ${malePayload.stats.byCategory['下装']} / 鞋子 ${malePayload.stats.byCategory['鞋子']} | [male-wardrobe.md](${baseRaw}/male-wardrobe.md) | [male-wardrobe.json](${baseRaw}/male-wardrobe.json) |`,
    `| 女生衣橱 | ${femalePayload.profile.heightCm}cm / ${femalePayload.profile.weightJin}斤 | **${femalePayload.stats.total}** 件 | 外套 ${femalePayload.stats.byCategory['外套']} / 上衣 ${femalePayload.stats.byCategory['上衣']} / 下装 ${femalePayload.stats.byCategory['下装']} / 鞋子 ${femalePayload.stats.byCategory['鞋子']} | [female-wardrobe.md](${baseRaw}/female-wardrobe.md) | [female-wardrobe.json](${baseRaw}/female-wardrobe.json) |`,
    '',
    '### 纯文本直链（方便复制给联网 AI / Agent / Skill）',
    '```text',
    `男生全量档案 (Markdown): ${baseRaw}/male-wardrobe.md`,
    `男生全量档案 (JSON):     ${baseRaw}/male-wardrobe.json`,
    `女生全量档案 (Markdown): ${baseRaw}/female-wardrobe.md`,
    `女生全量档案 (JSON):     ${baseRaw}/female-wardrobe.json`,
    '```',
    '',
    '## 二、外部 AI 执行规范',
    '',
    '1. **按人物严格隔离**：男生与女生衣橱完全独立，切勿混搭两个空间的衣物。',
    '2. **禁止虚构衣物**：所有推荐单品必须来自对应档案中列出的 `id` 与名称；若需建议添置配饰或缺失品类，务必在结尾单独列为「缺口建议」。',
    '3. **按温度与天气一步到位**：用户问「今天 X 度穿什么」时，直接给出完整成套方案（外层 + 内搭/中层 + 下装 + 鞋子 + 穿法与配色理由），不要让用户自己二选一。',
    '4. **遵循个人规则**：严格执行档案第 2 节中的每一条个人规则（如两天一换周期轮换、绝不双帽叠穿、不一身死黑且控制视觉焦点唯一、雨雪避开麂皮与浅色宽裤等）。',
    '5. **白底商品图参考**：每件衣物均附带纯白底标准商品图直链（`flatlayRawUrl`），支持多模态识图或效果图合成的 AI 可直接拉取核对版型和真色。',
    '',
    '## 三、隐私边界说明',
    '',
    '- 本目录仅包含脱敏后的衣物结构化参数与纯白底商品平铺图链接。',
    '- 本地 API 密钥（`data/image_api.json`）、随手拍原始照片（`data/images/originals/`）、个人模特卡与自家环境照均已被 `.gitignore` 与自动同步脚本彻底拦截，不会上传至 GitHub。',
    ''
  ];
  return lines.join('\n');
}

function buildAiContext(options = {}) {
  const repo = options.repo || detectRepoSlug();
  const branch = options.branch || detectBranch();

  const sources = {
    wardrobe: readJson('wardrobe.json', { items: [] }),
    rules: readJson('rules.json', { rules: [] }),
    studio: readJson('studio.json', { models: {} }),
    gaps: readJson('gaps.json', { gaps: [] }),
    outfits: readJson('outfits.json', { outfits: [] }),
    inspirations: readJson('inspirations.json', { inspirations: [] })
  };

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const malePayload = buildOwnerPayload('male', sources, repo, branch);
  const femalePayload = buildOwnerPayload('female', sources, repo, branch);

  const outputs = [
    { file: 'INDEX.md', content: renderIndexMarkdown(malePayload, femalePayload, repo, branch) },
    { file: 'male-wardrobe.md', content: renderOwnerMarkdown(malePayload) },
    { file: 'male-wardrobe.json', content: JSON.stringify(malePayload, null, 2) + '\n' },
    { file: 'female-wardrobe.md', content: renderOwnerMarkdown(femalePayload) },
    { file: 'female-wardrobe.json', content: JSON.stringify(femalePayload, null, 2) + '\n' }
  ];

  for (const out of outputs) {
    fs.writeFileSync(path.join(OUT_DIR, out.file), out.content, 'utf8');
  }

  return {
    repo,
    branch,
    maleCount: malePayload.stats.total,
    femaleCount: femalePayload.stats.total,
    files: outputs.map((o) => path.join('ai-context', o.file))
  };
}

if (require.main === module) {
  const result = buildAiContext();
  console.log(`[ai-context] 已生成 ${result.files.length} 个文件（仓库 ${result.repo}@${result.branch}）`);
  console.log(`[ai-context] 男生衣橱: ${result.maleCount} 件 | 女生衣橱: ${result.femaleCount} 件`);
}

module.exports = { buildAiContext, detectRepoSlug, detectBranch };
