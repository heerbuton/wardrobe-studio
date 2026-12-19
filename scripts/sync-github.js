'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { buildAiContext } = require('./build-ai-context');

const ROOT_DIR = path.resolve(__dirname, '..');

const FORBIDDEN_PATH_RULES = [
  { name: '本地生图 API 密钥文件', regex: /^data\/image_api\.json$/i },
  { name: '环境变量敏感文件', regex: /(^|\/)\.env(\.|$)/i },
  { name: '私钥或凭证文件', regex: /\.(key|pem|p12|secret)$/i },
  { name: '用户随手拍原图目录（可能含卧室与个人证件）', regex: /^data\/images\/originals\//i },
  { name: '个人模特卡照片（仅允许 default-male/female.jpg）', regex: /^data\/images\/models\/(?!default-(male|female)\.jpg$).+/i },
  { name: '个人实拍背景照（仅允许 default-glass-door.jpg）', regex: /^data\/images\/backgrounds\/(?!default-glass-door\.jpg$).+/i },
  { name: '个人试穿图（默认本地隔离）', regex: /^data\/images\/outfits\/(?!\.gitkeep$).+/i },
  { name: '个人灵感图（默认本地隔离）', regex: /^data\/images\/inspirations\/(?!\.gitkeep$).+/i }
];

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.json', '.md', '.txt', '.html', '.css',
  '.svg', '.bat', '.cmd', '.ps1', '.sh', '.yml', '.yaml', '.xml', '.csv', ''
]);

const SECRET_PATTERNS = [
  { name: 'Volcengine Ark API Key', regex: /\bark-[a-zA-Z0-9_-]{12,}\b/ },
  { name: 'OpenAI / Generic sk- Key', regex: /\bsk-[a-zA-Z0-9_-]{16,}\b/ },
  { name: 'GitHub Personal Access Token', regex: /\bgh[pousr]_[a-zA-Z0-9]{20,}\b/ },
  { name: 'Private Key Block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'Hardcoded Bearer Token', regex: /Authorization:\s*Bearer\s+(?!<|YOUR_|EXAMPLE|\$\{)[A-Za-z0-9._-]{12,}/i },
  { name: 'Non-empty JSON apiKey', regex: /"apiKey"\s*:\s*"[^"]{6,}"/ }
];

const MAX_FILE_BYTES = 95 * 1024 * 1024;
const WARN_FILE_BYTES = 20 * 1024 * 1024;

function runGit(args, options = {}) {
  return execFileSync('git', args, {
    cwd: ROOT_DIR,
    encoding: 'utf8',
    stdio: options.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe']
  });
}

function parseCliArgs(argv) {
  const opts = { dryRun: false, noPush: false, message: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--no-push') opts.noPush = true;
    else if ((arg === '--message' || arg === '-m') && argv[i + 1]) {
      opts.message = argv[i + 1];
      i += 1;
    }
  }
  return opts;
}

function getStagedAndTrackedFiles() {
  const raw = runGit(['ls-files', '--cached', '-z']);
  return raw.split('\0').filter(Boolean);
}

function runSecurityAudit(files) {
  const errors = [];
  const warnings = [];

  for (const relPath of files) {
    const norm = relPath.replace(/\\/g, '/');

    for (const rule of FORBIDDEN_PATH_RULES) {
      if (rule.regex.test(norm)) {
        errors.push(`[禁止路径] ${norm} — 命中规则：${rule.name}`);
      }
    }

    const absPath = path.join(ROOT_DIR, norm);
    if (!fs.existsSync(absPath)) continue;

    const stat = fs.statSync(absPath);
    if (stat.size > MAX_FILE_BYTES) {
      errors.push(`[超大文件] ${norm} (${(stat.size / 1024 / 1024).toFixed(1)} MB) 超过 GitHub 单文件安全上限`);
      continue;
    }
    if (stat.size > WARN_FILE_BYTES) {
      warnings.push(`[大文件提醒] ${norm} (${(stat.size / 1024 / 1024).toFixed(1)} MB)`);
    }

    const ext = path.extname(norm).toLowerCase();
    const isText = TEXT_EXTENSIONS.has(ext) || norm.endsWith('.gitignore') || norm.endsWith('.gitkeep');
    if (!isText) continue;

    const content = fs.readFileSync(absPath, 'utf8');
    for (const pat of SECRET_PATTERNS) {
      if (pat.regex.test(content)) {
        errors.push(`[疑似密钥] ${norm} — 命中规则：${pat.name}`);
      }
    }
  }

  return { errors, warnings };
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));

  console.log('1/4 正在根据本地最新衣橱数据生成外部 AI 上下文...');
  const buildResult = buildAiContext();
  console.log(`    已更新 ai-context/（男生 ${buildResult.maleCount} 件 / 女生 ${buildResult.femaleCount} 件）`);

  if (!fs.existsSync(path.join(ROOT_DIR, '.git'))) {
    throw new Error('当前目录尚未初始化 Git 仓库，请先执行 git init -b main 并配置 origin 远程地址。');
  }

  console.log('2/4 正在暂存可公开文件并执行安全与隐私强校验...');
  runGit(['add', '-A']);

  const indexedFiles = getStagedAndTrackedFiles();
  const audit = runSecurityAudit(indexedFiles);

  if (audit.warnings.length) {
    for (const w of audit.warnings) console.warn(`    [警告] ${w}`);
  }

  if (audit.errors.length) {
    try {
      runGit(['reset']);
    } catch {
      // Ignore reset failure if initial commit does not exist yet.
    }
    console.error('\n❌ 安全检查未通过，已中止提交并撤销暂存！发现以下风险：');
    for (const err of audit.errors) console.error(`   - ${err}`);
    process.exit(1);
  }
  console.log(`    ✅ 安全检查通过：已扫描 ${indexedFiles.length} 个跟踪文件，0 密钥、0 原始隐私照、0 禁止路径。`);

  const statusText = runGit(['status', '--porcelain']).trim();

  if (opts.dryRun) {
    console.log('\n3/4 [Dry-Run] 仅预检，不提交也不推送。待变更项：');
    console.log(statusText || '    （无变更）');
    return;
  }

  let committed = false;
  if (!statusText) {
    console.log('3/4 衣橱数据与 AI 上下文已是最新，无需新增提交。');
  } else {
    const commitMsg = opts.message || `sync: 更新衣橱与AI上下文（男 ${buildResult.maleCount} 件 / 女 ${buildResult.femaleCount} 件）`;
    console.log(`3/4 正在提交变更：${commitMsg}`);
    runGit(['commit', '-m', commitMsg], { inherit: true });
    committed = true;
  }

  if (opts.noPush) {
    console.log('4/4 已跳过推送（--no-push）。');
    return;
  }

  let remoteUrl = '';
  try {
    remoteUrl = runGit(['remote', 'get-url', 'origin']).trim();
  } catch {
    throw new Error('尚未配置 GitHub 远程仓库 origin，请先执行 git remote add origin <repo-url>。');
  }

  console.log(`4/4 正在推送到 GitHub（${remoteUrl} -> ${buildResult.branch}）...`);
  runGit(['push', '-u', 'origin', buildResult.branch], { inherit: true });

  const baseRaw = `https://raw.githubusercontent.com/${buildResult.repo}/${buildResult.branch}/ai-context`;
  console.log('\n==================================================');
  console.log(`🎉 同步成功${committed ? '（已提交并推送最新衣橱）' : '（已确认远程与本地一致）'}！`);
  console.log(`仓库主页:         https://github.com/${buildResult.repo}`);
  console.log(`外部 AI 总入口:   ${baseRaw}/INDEX.md`);
  console.log(`男生衣橱直链(MD): ${baseRaw}/male-wardrobe.md`);
  console.log(`男生衣橱(JSON):   ${baseRaw}/male-wardrobe.json`);
  console.log(`女生衣橱直链(MD): ${baseRaw}/female-wardrobe.md`);
  console.log('==================================================');
}

try {
  main();
} catch (err) {
  console.error(`\n❌ 同步失败：${err.message}`);
  process.exit(1);
}
