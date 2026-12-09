# ClipDen 开场局部修改

用户确认修改范围为开场全部 158 帧（0–2.633333 秒）。其后接回原版的已编码画面；整条 AAC 音轨直接复制原版。

开场使用同一组路径完成：Logo 整体缩小 → 三种 Logo 轮廓分散为 15 个图片拼片 → 图片在不规则多边形内部显现 → 中心清空后出现原文案。没有规则矩形图片和黑色遮罩面板。文案内容、字号、位置及出现时刻沿用原版。

`qa/scope-verification.json` 对完整视频解码逐帧比对：158–1484 帧全部与原版像素一致，整条音轨的解码 PCM 哈希相同，帧时间戳相同。

## 修改和导出

编辑 `intro-replacement.js` 后运行：

```powershell
python -m pip install -r requirements.txt
python rebuild.py
```

需要 Windows、Microsoft Edge、Python、FFmpeg/FFprobe。输出为 `output/ClipDen-v3-intro-refined-1080p60.mp4`。

`apply_intro.py` 将开场函数应用到基准源码；`render_intro.py` 只渲染前 158 帧，再按原片已有关键帧无损接回后段；`verify_scope.py` 核对后续帧及完整声音是否未变。

快速看关键帧：`python apply_intro.py` 后运行 `python render_intro.py --preview`。浏览器预览：运行 `python -m http.server 8000`，打开 `http://localhost:8000/preview.html`。

工程包包含不可变的基准成片与基准源码，因此可以独立重建，无需额外查找上一版工程。声音来自已合成的基准成片，包中不包含独立库存音频或字体。

完整听感审查没有新增；本次音轨与上一版完全相同。此次验证针对修改范围、视觉衔接和媒体完整性。
