# Wardrobe AI Context · 外部 AI 穿搭索引

> **给外部 AI 的说明**：你**不需要**读取本仓库的 `server.js`、`public/` 或任何后台代码。只需读取下方对应人物的**单文件全量档案**（Markdown 或 JSON 二选一），即可完整掌握其身材比例、全部在库单品、材质温区、平铺图链接及个人搭配规则。

## 一、空间与直链入口（Raw URLs）

| 空间 | 身材基准 | 在库总数 | 品类分布 | 推荐阅读（单文件 Markdown） | 结构化接口（JSON v2.0） |
|---|---|---|---|---|---|
| 男生衣橱 | 183cm / 143斤 | **29** 件 | 外套 7 / 上衣 9 / 下装 6 / 鞋子 7 | [male-wardrobe.md](https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/male-wardrobe.md) | [male-wardrobe.json](https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/male-wardrobe.json) |
| 女生衣橱 | 170cm / 100斤 | **0** 件 | 外套 0 / 上衣 0 / 下装 0 / 鞋子 0 | [female-wardrobe.md](https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/female-wardrobe.md) | [female-wardrobe.json](https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/female-wardrobe.json) |

### 纯文本直链（方便复制给联网 AI / Agent / Skill）
```text
男生全量档案 (Markdown): https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/male-wardrobe.md
男生全量档案 (JSON):     https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/male-wardrobe.json
女生全量档案 (Markdown): https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/female-wardrobe.md
女生全量档案 (JSON):     https://raw.githubusercontent.com/heerbuton/wardrobe-studio/main/ai-context/female-wardrobe.json
```

## 二、外部 AI 执行规范

1. **按人物严格隔离**：男生与女生衣橱完全独立，切勿混搭两个空间的衣物。
2. **禁止虚构衣物**：所有推荐单品必须来自对应档案中列出的 `id` 与名称；若需建议添置配饰或缺失品类，务必在结尾单独列为「缺口建议」。
3. **按温度与天气一步到位**：用户问「今天 X 度穿什么」时，直接给出完整成套方案（外层 + 内搭/中层 + 下装 + 鞋子 + 穿法与配色理由），不要让用户自己二选一。
4. **遵循个人规则**：严格执行档案第 2 节中的每一条个人规则（如两天一换周期轮换、绝不双帽叠穿、不一身死黑且控制视觉焦点唯一、雨雪避开麂皮与浅色宽裤等）。
5. **白底商品图参考**：每件衣物均附带纯白底标准商品图直链（`flatlayRawUrl`），支持多模态识图或效果图合成的 AI 可直接拉取核对版型和真色。

## 三、隐私边界说明

- 本目录仅包含脱敏后的衣物结构化参数与纯白底商品平铺图链接。
- 本地 API 密钥（`data/image_api.json`）、随手拍原始照片（`data/images/originals/`）、个人模特卡与自家环境照均已被 `.gitignore` 与自动同步脚本彻底拦截，不会上传至 GitHub。
