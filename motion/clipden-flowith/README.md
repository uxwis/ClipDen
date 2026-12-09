# ClipDen · 找回那段日出

18.75 秒中文宣传片。用同一张日出徒步画面贯穿素材架、AI 打标、关键词检索和拖出原视频。搜索和剪辑时间线是功能演示画面。

| 时间 | 镜头 |
| --- | --- |
| 00.00–03.75 | 运镜掠过素材档案架，日出藏在一排视频里 |
| 03.75–07.50 | 扫描器读过日出画面，生成山川、日出、徒步标签和摘要 |
| 07.50–11.25 | 输入「日出」，筛掉其他素材 |
| 11.25–15.00 | 将命中素材从抽屉拖入剪辑时间线 |
| 15.00–18.75 | 回到素材台，出现 ClipDen 和官网 |

## 修改与导出

[Flowith Agents Film](https://github.com/realDerekNee/flowith-agents-film/tree/e823c2b6ba0de36c6a7bee84cb8dc69e72c07e36) 的工作流由 3D 底片、网页合成和编码三个阶段构成。本工程改编了其 Puppeteer 渲染入口与快门采样方法。源代码许可见 [LICENSE-Flowith](LICENSE-Flowith)。

- [blender/clipden.py](blender/clipden.py) 生成五组原创 Blender Cycles 镜头，输出以 60 fps 采样的 JPEG 底片。预览默认 960×540、6 样本。每个镜头可独立重渲，已完成的帧会跳过。
- [src/clipden.html](src/clipden.html)、[src/clipden.css](src/clipden.css) 和 [src/clipden.js](src/clipden.js) 负责产品界面、字幕和镜头内动作。按输出帧时间锁定底片，在该帧的 180° 快门内对网页动画采样四次。
- [film.json](film.json) 定义分镜顺序、节拍和帧率。[scripts/score.py](scripts/score.py) 生成 128 BPM 的原创合成音乐与操作音效。片源图片来自 ClipDen 现有品牌素材，摄影来源见 [assets/credits.json](assets/credits.json)。

本机重建需要 Node.js 20+、Chrome 或 Chromium、Blender 5.2、FFmpeg、Python 3 和 NumPy。在项目目录运行：

```powershell
python -m pip install numpy
npm.cmd ci --ignore-scripts
npm.cmd run plates
npm.cmd run stills -- out/stills 2.25 6.25 9.75 14.1 17.25
npm.cmd run export
python scripts/check.py out/ClipDen-archive-1080p60.mp4
```

成片输出到 `out/ClipDen-archive-1080p60.mp4`。可用 `BLENDER_PATH`、`CHROME_PATH` 和 `FFMPEG_PATH` 指定工具。将 `PLATE_SIZE` 设为 `1920x1080`、`SAMPLES` 设为 `32` 可以生成高质量底片。更换质量参数或修改某个 3D 镜头后，先移走该镜头在 `assets/frames` 下的缓存，再运行 `npm.cmd run plates -- <镜头名>`。

渲染底片后，可以在工程目录运行 `python -m http.server 8000`，打开 `http://localhost:8000/src/clipden.html?preview` 查看无声网页预览。
