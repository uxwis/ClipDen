# ClipDen《底片库》

18.75 秒中文横版，1920×1080，60 fps。以一段日出素材串起入库、自动标注、检索和剪辑。开头从带有 ClipDen 彩色镶嵌标志的卷盘拉远，露出整片银色卷盘。环形片库的三圈卷盘沿用开场的六孔盘面，采用反光较柔和的缎面铝。画面里的软件操作按产品能力重绘。

## 制作

参考用户提供的 84.1 秒 Flowith 成片，取其银色物体的掠射反光、从近物到阵列的尺度变化、深色空间中的玻璃界面和居中短字幕。[原工程](https://github.com/realDerekNee/flowith-agents-film/tree/e823c2b6ba0de36c6a7bee84cb8dc69e72c07e36)

- Blender Python 构建每个镜头。铝制卷盘包含贯穿孔、孔内绕片纹、车削环、螺钉槽和矢量标志镶嵌。胶片带沿螺线建模，两边的齿孔可以透出背后的场景。
- Cycles 在 2400×1350 下按多个摄影机位置渲染 PNG 光照视图，自适应采样上限为 96。系统导出求值后的真实三角网格、参考相机和 1125 个输出相机矩阵。
- 环形片库镜头从中央卷盘放出片头，按胶片弧长逐帧展开，再沿螺旋升起。该镜头的片库和胶片分别投影，露出的片库由无胶片的 Cycles 底片补足，胶片成形时逐渐带入反射。
- ModernGL 将相邻 Cycles 视图投射回同一网格，通过深度测试处理遮挡，按 60 fps 重新绘制透视，生成原生 1920×1080 底片。视点之间的镜面反射通过混合近邻视图近似。转场和片尾停留由网页时间线控制。
- Chromium 在每个输出帧的半帧快门窗口内对网页层采样四次。每帧的 3D 底片锁定在中心时间。FFmpeg 合成 H.264 CRF 13 与 48 kHz 立体声 AAC。Puppeteer 入口改编自上游 MIT 代码，许可见 LICENSE-Flowith。
- 搜索与时间线镜头带有短暂的焦点切换。卷盘所在的 3D 底片渐入虚化，界面和字幕由独立的前景层绘制。
- 搜索与抽屉界面使用 ClipDen 的素材、图标和示例文件名。摄影来源见 assets/credits.json。声音由 scripts/score.py 生成。

## 重建

需要 Blender 5.2、Python 3 和支持 OpenGL 3.3 的显卡、Node.js 20+、Chrome 或 Chromium、FFmpeg 和 FFprobe。在本目录执行以下命令。

~~~powershell
python -m pip install -r requirements.txt
npm.cmd ci --ignore-scripts
npm.cmd run plates
npm.cmd run export
python scripts/check.py out/ClipDen-Silver-Helix-1080p60.mp4
~~~

BLENDER_PATH 和 CHROME_PATH 可以指定工具路径。编辑 blender/silver.py 调整模型、灯光和相机。修改 3D 镜头后，先移走 out/views/production 下对应的缓存目录，再运行 python scripts/plates.py 镜头名。编辑 src/clipden.html、clipden.css 和 clipden.js 调整界面、排版和时序，随后单独执行导出。工程包保留生成底片所需的源码和素材。
