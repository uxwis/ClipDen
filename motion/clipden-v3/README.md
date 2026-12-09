# ClipDen v3 · Blink Blink

24.75 秒，1920×1080，60 fps。使用用户提供的 `MA_DHDMusic_BlinkBlink_30s.wav`，保留原速，连续使用源音频 4.202812–28.952812 秒。没有循环、变速或为凑时长拉长动作。

## 本次重编

1. 巨型 Logo 与视频碎片快速拉开，大字分拍落位；明暗场景切换加强层次。
2. 收集飞行保留 500 ms 弧线、旋转与缩小，盒子使用投影几何、转轴盒盖、玻璃渐变、倒角边缘和落入回弹。
3. AI 图片约 6.58 秒落定，6.85 秒才开始扫描。扫描线始终在图片裁切区域内，移动后消失，标签依次弹出。
4. 文案独占 10.0–11.6 秒，退出后 96 块真实加权分割拼片才分组铺满画面。
5. 搜索蓄力后径向爆散，非匹配拼片离场，三个结果直接变形成原始 Logo。
6. 18 处独立音效，包含点击、确认音、空气掠过和爆散；BGM、SFX 分轨混合，主要速度峰值与声音峰值对应。

官网品牌内容与配色来自本工作区 `website/dist`；演示照片来源见 `assets/credits.json`。AI 和检索画面为产品能力演示，不是本轮现场模型推理录屏。盒子为本片重绘的投影几何造型，不声称完整桌面界面像素复刻。

## 修改与复建

修改文案、颜色、位置和动作：`film.js`。修改动作时间：`direct.py` 的 `specs`。段落边界也在 `direct.py`，重建时会写入 `shot-map.json`。渲染器读取分镜和 `timeline/motion-events.json`，声音通过同一动作表生成。

```powershell
python -m pip install -r requirements.txt
python rebuild.py
```

需要本机 Python、FFmpeg/FFprobe、Microsoft Edge，以及微软雅黑。生成的文件为 `output/ClipDen-v3-BlinkBlink-1080p60.mp4`。

浏览器预览：在本目录运行 `python -m http.server 8000`，打开 `http://localhost:8000/preview.html`。预览播放当前 `audio/mix.wav`，修改后先重新混音或重建。只检查画面可运行 `python render.py --preview`。

`assets/geometry.json` 保存预生成的 96 块路径；`geometry.py` 可利用随工程保存的桌面分割算法重新生成。

## 音频来源与工程包

用户指定的新 BGM 仅在本项目使用；Mixkit 的四个音效素材已核对 [SFX 许可](https://mixkit.co/license/modal/sfxFree/)，允许嵌入视频，禁止随源文件分发独立素材。因此 ZIP 不包含音频字节、音频分轨或字体。本机完整工程保留全部声音文件，可直接重建。

解压到其他位置后，将当前工程的 `assets/bgm.wav`、`assets/sfx` 绑定至自己的本地素材库，或从 `audio-registry.json` 中的来源重新取得已获授权的文件。复制为同名路径后运行 `rebuild.py`。BGM 的原始文件仍在用户指定的 Downloads 目录。

## 检查范围

`qa/final-qa.json` 检查实际编码 MP4：完整解码、1485 帧、48 kHz 立体声、响度、音效定位和音乐定位。SFX 直接在原始 AAC 解码结果中匹配。音乐检查单独拟合已知 SFX 分轨的母带增益并扣除，以避免音效掩盖 BGM 窗口；没有将这一数值处理冒充真实分轨或听审。

`qa/kinematics.json` 记录实际渲染路径的速度峰值。`qa/*-encoded.jpg` 来自最终 MP4 的关键帧和连续帧。

完整听感审查尚未完成，保留 `listening_review: not_performed`。技术同步检测不等于音乐听感与风格验收。
