# ClipDen — 让灵感，有迹可循。

20 秒 · 1920 × 1080 · 60 fps · H.264 / AAC · 48 kHz 立体声。

这是基于 ClipDen 官网真实内容、原始品牌图标和官网交互演示制作的动效宣传片审阅版。它讲述「我存过 → 拖入收纳 → AI 中文标签与摘要 → 日出标签拼片 → 搜索找回 → 就在这 → ClipDen」。搜索与 AI 结果使用官网已有示例，不代表用户真实素材、实时 AI 推理速度或操作录屏。

## 交付与工程

- `output/ClipDen-20s-1080p60-review.mp4`：可播放审阅版。
- `render.py`：可编辑、逐帧可定位的视觉工程；共享照片、标签与摄影机坐标。
- `shot-map.json`：7 段实际分镜、文案、连续对象关系。
- `timeline/music-analysis.json`、`timeline/motion-events.json`、`timeline/cue-sheet.json`：音乐测量、最终动作表与声音时间表。
- `timeline/visual-events.json`：渲染器实际执行的 13 个动作与坐标证据。
- `qa/audio-qa.json`：编码 MP4 的响度与 9 个声音事件的波形匹配结果。
- `qa/visual-qa.json`、`qa/continuous-*.jpg`：实际成片解码、连续帧和视觉复核。
- `analysis/`：产品叙事、三首选曲比较、参考声音分析、参考使用边界。
- `audio/`：工作区内的独立 BGM / SFX / texture、母带与音源库。库存音乐与音效不装入可分享源工程 ZIP。

## 配乐与参考

配乐：**Close Up — Michael Ramir C. / Mixkit #1167**，连续使用源 73.6–93.6 秒，无拼接与循环。选择依据为产品气质、算法测得的相对稀疏度、中文阅读空间，以及结尾 91.5 秒后实测的衰减区间。BPM 105.469 为算法候选，未称为已确认速度或乐句。声音落点由实际动作决定，不将参考片的瞬态当成独立音效。

主视觉参考 R05 的「界面 → 控件 → 图形 → 界面」因果链；辅助参考 R08 的大字与胶囊快慢对比、R07 的主加速峰值。R05 实测静音，未据此推断声音。R07、R08 有效声音只作信号分析，不复用到成片，也没有声称持有其独立分轨。

原始标识直接来自 `website/dist/assets/clipden.svg`，没有改动路径。示例摄影来自官网已有 Unsplash 图片，署名与原链接见 `assets/credits.json`。界面截图取自本地官网的真实交互演示；在广告中采用分层合成和摄影机推进。

## 当前验收边界

文件、信号、明确事件同步分别记录于 QA 文件。响度目标 −16 LUFS，真峰值目标不高于 −1 dBTP；母带预留 −1.5 dBTP 给 AAC。检查最终编码音轨，不仅检查 WAV。

**实际听感审阅：`not_performed`。** 当前执行环境只能接收图像与信号测量，无法真实听到音频。音乐开头的切入感、结尾和声收束、音色、耳机 / 扬声器 / 单声道、掩蔽和整片听感仍需有听觉的审阅者完整播放确认。不能把响度和同步通过理解为“已听审通过”。成片因此保留 `review` 名称。

## 编辑与重建

环境：Windows、Python 3.10+、Pillow、NumPy、SciPy、FFmpeg / FFprobe。字体使用系统 Microsoft YaHei 与 Segoe UI；源包不另行分发字体。无浏览器运行时依赖。

重新采集官网素材时，`prepare.py` 和 `capture_product.py` 默认读取与桌面版同级的 `clipden-website/dist`。如官网放在其他位置，设置 `CLIPDEN_WEBSITE_DIST` 指向其 `dist` 目录。

```powershell
python -m pip install -r requirements.txt
python render.py --preview
python rebuild.py
```

音画时间必须一起改：先修改 `direct.py` / `input-motion.json` 与视觉实现，再执行 `direct.py`、`tools/plan_audio.py`、混音、渲染和编码检查。渲染器消费最终 `timeline/motion-events.json`；不能只手改一张时间表。

可分享 ZIP 不包含库存音频原件与分轨。当前工作区保留完整声音工程；在源包中可用下面的命令绑定工作区已有、哈希匹配的声音文件：

```powershell
python rebuild.py --library '.\audio\library'
```

只重建静音画面可运行 `python rebuild.py --picture-only`。源包中的 `timeline` 已保存本次最终动作表，可直接渲染。

## 来源与使用渠道

本次核验的 Mixkit 音乐许可适用于线上广告、社交视频等同步成品；本项目目标为线上产品视频。音乐许可不覆盖电视、广播、游戏、CD / DVD。裸音源、参考原片与库存分轨未装入可分享源包。具体来源、当前许可 URL、日期和 SHA-256 见 `audio/registry.json` 与 `licenses/source-evidence.md`。

按用户调用的 `product-motion-rhythm` skill 制作。源代码是可编辑渲染工程，不是 After Effects 或 Premiere 工程文件。
