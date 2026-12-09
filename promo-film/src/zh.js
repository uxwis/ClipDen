// Bilingual copy dictionary (default: zh-CN; pass ?lang=en for English).
window.LANG = new URLSearchParams(location.search).get("lang") || "zh";
window.EN = {
  // Supers
  "素材散落各处？": "Clips scattered everywhere?",
  "<g>让灵感，有个家。</g>": "<g>Give every clip a home.</g>",
  "<g>Windows 视频素材库与悬浮收纳盒。</g>": "<g>Video library and floating drop box for Windows.</g>",
  "按住 Shift，随手一拖。": "Hold Shift, drag anywhere.",
  "<g>松手，即刻收纳。</g>": "<g>Release to collect instantly.</g>",
  "自动抽帧，看懂画面。": "Samples frames. Understands every shot.",
  "<g>离线本地模型，或云端 API。</g>": "<g>Local offline models, or cloud APIs.</g>",
  "瀑布流与标签镶嵌图。": "Waterfall library and tag mosaic.",
  "<g>画面、标签、AI 摘要，一眼即得。</g>": "<g>Frames, tags, and AI summaries at a glance.</g>",
  "秒级检索，悬停预览。": "Instant search. Hover to preview.",
  "<g>从素材抽屉，直接拖进剪辑时间线。</g>": "<g>Drag originals straight from the drawer to your timeline.</g>",
  "原文件移动了？": "Moved your source files?",
  "<g>一键重新关联，标签和封面都在。</g>": "<g>One-click relink keeps every tag and cover.</g>",
  "从收进第一段素材，到剪进最后一条时间线。": "From your first drop to your final timeline.",
  "<g>轻巧、离线、顺手。</g>": "<g>Fast, offline-first, effortless.</g>",
  "你的 Windows 视频素材库与悬浮收纳盒": "Your Windows video library & floating drop box",
  "<g>本地优先 · AI 智能打标 · 即拖即用</g>": "<g>Local-first · AI vision tagging · Drag-ready workflow</g>",

  // UI labels
  "快捷收纳": "Quick Drop",
  "按住 Shift": "Hold Shift",
  "就绪": "Ready",
  "已收纳 3 个视频": "3 clips collected",
  "已入库 3 个素材": "3 clips imported",
  "正在抽帧与打标": "Sampling & tagging",
  "本地开源模型 · qwen3-vl:2b": "Local model · qwen3-vl:2b",
  "正在分析 6 个采样帧": "Analyzing 6 sampled frames",
  "生成标签与 AI 摘要": "Generating tags & summary",
  "离线完成 · 8 个标签": "Done offline · 8 tags",
  "视频库": "Videos",
  "标签镶嵌图": "Tag Mosaic",
  "素材抽屉": "Asset Drawer",
  "搜索文件名、标签或摘要…": "Search filenames, tags, or summaries…",
  "海边 日落": "ocean sunset",
  "原路径记录 · 零冗余拷贝": "Path-linked · Zero duplicate copies",
  "仅索引本地 SQLite，不占双倍空间": "Indexed in local SQLite without duplicating files",
  "一键重新关联": "One-click Relink",
  "支持 Everything 与 Windows Search": "Powered by Everything & Windows Search",
  "打标详细度与双语": "Tag Detail & Bilingual",
  "简略 / 丰富 / 最详细 · 中英自动适配": "Brief / Expanded / Detailed · EN & ZH",
  "剪辑时间线": "Edit Timeline",
  "拖出即本地原片": "Drags native source file",
};

window.tr = s => (window.LANG === "en" && window.EN[s]) || s;
