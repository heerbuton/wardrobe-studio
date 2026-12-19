# Wardrobe Studio · 私人衣橱与外部 AI 穿搭知识库

本地私人衣橱管理后台 + 面向外部 AI 的脱敏结构化衣橱仓库。  
外部 AI **不需要**了解或运行后台代码，只需直接读取 `ai-context/` 下的单文件全量档案，即可完整掌握全量库存、材质温区、平铺商品图与个人搭配规则并直接给出成套穿搭方案。

---

## 一、外部 AI 快速接入（推荐直链）

将以下任一直链直接发给支持联网的外部 AI（或写入你的 Agent / Skill / Custom GPT / Knowledge）：

| 用途 | GitHub Raw 直链 |
|---|---|
| 总索引与搭配协议 | `https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/INDEX.md` |
| **男生全量衣橱（单文件 Markdown，首选）** | `https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/male-wardrobe.md` |
| 男生全量衣橱（Schema v2.0 JSON） | `https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/male-wardrobe.json` |
| 女生全量衣橱（单文件 Markdown） | `https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/female-wardrobe.md` |
| 女生全量衣橱（Schema v2.0 JSON） | `https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/female-wardrobe.json` |

### 外部 AI 提问示例

```text
请先完整读取 https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/male-wardrobe.md
严格遵守里面的全部规则，只使用我在库单品，告诉我今天杭州 12°C 阴天通勤穿什么。
```

---

## 二、仓库目录说明

```text
wardrobe-studio/
├── ai-context/                 # 【给外部 AI 读】自动生成的脱敏单文件衣橱上下文（MD + JSON）
│   ├── INDEX.md
│   ├── male-wardrobe.md
│   ├── male-wardrobe.json
│   ├── female-wardrobe.md
│   └── female-wardrobe.json
├── data/                       # 本地后台结构化数据（不含密钥、不含原始私照）
│   ├── wardrobe.json           # 全量衣橱 Schema v2.0 数据
│   ├── rules.json              # 男生/女生独立搭配规则库
│   ├── studio.json             # 身材比例与默认模特/背景配置
│   ├── gaps.json               # 缺口清单
│   ├── outfits.json            # 穿搭图鉴记录
│   ├── inspirations.json       # 穿搭灵感记录
│   ├── schema.json             # 数据字段规范
│   ├── image_api.example.json  # 生图 API 配置模板（空密钥）
│   └── images/
│       ├── flatlays/           # 纯白底标准商品图 / 平铺图
│       ├── models/             # 仅含默认虚拟模特图
│       └── backgrounds/        # 仅含默认家居玻璃门背景图
├── public/                     # 本地衣橱后台前端页面
├── scripts/
│   ├── build-ai-context.js     # 从 data/*.json 自动构建脱敏 ai-context/
│   └── sync-github.js          # 构建 + 安全强校验 + 一键提交推送
├── server.js                   # 本地 Node.js 服务（仅监听 127.0.0.1:4180）
├── 启动衣橱后台.bat            # Windows 双击启动本地后台
└── 同步衣橱到GitHub.bat        # Windows 双击脱敏同步到 GitHub
```

---

## 三、本地使用与日常一键同步

1. **配置本地生图密钥（可选，仅本地使用）**  
   复制 `data/image_api.example.json` 为 `data/image_api.json`，填入自己的火山方舟 API Key（或通过环境变量 `ARK_API_KEY` 注入）。`data/image_api.json` 已被 `.gitignore` 与同步脚本双重拦截，永远不会被上传。
2. **启动本地后台**  
   双击 `启动衣橱后台.bat` 或运行 `node server.js`，浏览器访问 `http://127.0.0.1:4180`。
3. **新增/修改衣服后一键同步到 GitHub**  
   双击 `同步衣橱到GitHub.bat`（或运行 `node scripts/sync-github.js`）：
   - 自动重新生成最新的 `ai-context/` 单文件档案；
   - 自动扫描全部待跟踪文件，确认 **0 密钥、0 随手拍原图、0 个人隐私照**；
   - 自动提交并推送到 GitHub `main` 分支，外部 AI 随即读取最新衣柜。

---

## 四、安全与隐私隔离机制

本仓库为公开仓库，采用 **`.gitignore` + 提交前自动安全门禁（`scripts/sync-github.js`）** 双重防线：

- **绝不上传 API 密钥**：`data/image_api.json`、`.env*`、`*.key`、`*.pem` 全面忽略；同步脚本还会正则扫描所有文本文件，一旦发现疑似密钥立即中止并撤销暂存。
- **绝不上传随手拍原图**：`data/images/originals/` 永久忽略，避免暴露卧室背景或桌面纸张信息。
- **绝不上传个人照片**：个人模特卡、自家环境背景照、个人试穿效果图默认仅本地保存，仓库仅包含默认 AI 虚拟模特、默认背景与纯白底衣物商品图。
