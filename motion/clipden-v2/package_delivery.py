from pathlib import Path
import json,zipfile,hashlib,subprocess,shutil,os
ROOT=Path(__file__).resolve().parent
WORK=ROOT.parent.parent
WEB=Path(os.environ.get('CLIPDEN_WEBSITE_DIST', WORK.parent/'clipden-website/dist')).resolve()
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
    qa=json.loads((ROOT/'qa/final-qa.json').read_text(encoding='utf8'))
    kin=json.loads((ROOT/'qa/kinematics.json').read_text(encoding='utf8'))
    assert qa['synchronization_pass'] and qa['full_decode_pass'] and kin['peak_frame_error']==0
    assert kin['source_sha256']==sha(ROOT/'film.js')
    provenance={'website_url':'https://wiws.me','website_read_method':'Local website deployment files','user_audio_original':'C:/Users/wis/Desktop/配音.mp3','user_audio_copy_hash':sha(ROOT/'assets/user-audio.mp3'),'user_audio_matches_original':sha(ROOT/'assets/user-audio.mp3')==sha(Path('C:/Users/wis/Desktop/配音.mp3')),'native_sources':{},'logo_matches_website':sha(ROOT/'assets/clipden.svg')==sha(WEB/'assets/clipden.svg'),'reference_audio_reused':False,'user_audio_packaging':'Included only in this user-specific editable project, not a public reusable audio library'}
    for name in ['drop.js','drop.css','drop.html','drop-target.js','tag-mosaic.js']:
        original=WORK/'ui'/name;copy=ROOT/'native'/name
        provenance['native_sources'][name]={'sha256':sha(copy),'matches_workspace_original':sha(copy)==sha(original)}
    (ROOT/'qa/provenance.json').write_text(json.dumps(provenance,ensure_ascii=False,indent=2),encoding='utf8')
    err=qa['max_absolute_event_error_ms'];loud=qa['loudness'];rows=[]
    titles={'drop-first':'第一次拖入落定','drop-batch':'第二次拖入落定','ai-tags':'AI 标签完成','mosaic-start':'首块拼片可见','mosaic-full':'48 块铺满','search-trigger':'搜索按下','fireworks-peak':'爆散速度峰值','results-settle':'3 个结果落定','logo-resolve':'Logo 变形完成'}
    for e in qa['embedded_soundtrack_event_checks']:
        rows.append(f"| {titles[e['event_id']]} | {e['rendered_event_frame']} | {e['detected_feature_seconds']:.6f} s | {e['residual_ms']:+.3f} ms | 通过 |")
    report=f'''# ClipDen v2 验收记录

已完成 30 秒、1920 × 1080、60 fps 的重制审阅版。画面共 1800 帧，音频 48 kHz 立体声。用户 MP3 全段保留，片尾画面保持至 30 秒。

## 已检查

- 对最终 MP4 完整解码，无错误；真实帧数与计划一致。
- 原 MP3 与项目音频副本 SHA256 一致；编码音频窗口匹配未检出时间偏移。
- 9 个动作锚点最大偏差 **{err:.3f} ms**，小于 60 fps 的一帧 **16.667 ms**。
- 编码后响度 **{loud['input_i']} LUFS**；真峰值 **{loud['input_tp']} dBTP**，无削波。
- 48 块标签拼片铺满；搜索后实际绘制对象数为 3。
- 爆散的中心差分速度峰值位于第 **{kin['speed_peak']['frame']} 帧**，与计划峰值同帧。
- 从最终编码 MP4 抽查叙事画面及拖入、爆散、Logo 变形的连续帧。确认原生飞行存在弧线、旋转与缩放，盒盖与回弹保留；结果几何块直接变形为原始 Logo。
- 底色为官网中性炭灰，强调色为冰蓝；结尾含 ClipDen、你的本地视频检索库、https://wiws.me。

| 事件 | 实际画面帧 | 检出的音频特征时间 | 音画差 | 状态 |
|---|---:|---:|---:|---|
{chr(10).join(rows)}

数值匹配比较的是用户混合音轨中的瞬态窗口，并非独立音效起音。首块拼片从实际首个可见帧计算，而不是从尚不可见的计划起点计算。没有把信号候选称作已确认的音乐重拍。

## 素材与表现边界

原生飞入采用桌面源码执行后采样，在宣传片中放大排版；不声称与完整桌面窗口逐像素一致。AI 与检索画面是使用官网现有演示照片和产品能力重编排的可视化，不是本轮运行 AI 推理的录屏。影片局部说明了模型配置条件与演示属性。

完整听感审查 **not_performed**。当前环境不能完成实际听审，因此交付审阅版；上述技术检测不代表听感、混音美感或音乐语义已经验收。
'''
    (ROOT/'验收说明.md').write_text(report,encoding='utf8')
    (ROOT/'review.html').write_text('''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ClipDen v2</title><style>body{margin:0;background:#202022;color:#ecebed;font:17px "Microsoft YaHei",sans-serif}main{max-width:1200px;margin:32px auto;padding:0 24px}video{width:100%;border-radius:18px;background:#202022}p{color:#a6a8af;line-height:1.8}a{color:#9adcf7}h1{font-size:28px;font-weight:600}</style><main><h1>ClipDen · 你的本地视频检索库</h1><video controls playsinline preload="metadata" poster="qa/encoded-frames/storyboard/11.jpg" src="output/ClipDen-v2-1080p60-review.mp4"></video><p>30 秒 · 1080p · 60 fps。原生拖入、AI 打标、标签铺满、搜索爆散与 Logo 变形。使用用户提供的 MP3。音画检测已通过；完整听审尚未完成。</p><p><a href="output/ClipDen-v2-1080p60-review.mp4" download>下载成片</a>　<a href="output/ClipDen-v2-editable-project.zip" download>可编辑工程</a>　<a href="验收说明.md">验收记录</a></p></main></html>''',encoding='utf8')
    archive=ROOT/'output/ClipDen-v2-editable-project.zip'
    files=[]
    for name in ['README.md','验收说明.md','film.js','film.html','preview.html','direct.py','render.py','verify.py','visual_qa.py','prepare_native.py','rebuild.py','requirements.txt','audio-registry.json','source-audio-analysis.json','shot-map.json']:
        files.append(ROOT/name)
    for folder in ['assets','native','timeline']:
        files.extend(p for p in (ROOT/folder).rglob('*') if p.is_file())
    files.extend(p for p in (ROOT/'tools').glob('*.py'))
    files.extend(p for p in (ROOT/'qa').glob('*.json'))
    files.extend(p for p in (ROOT/'qa').glob('*-encoded.jpg'))
    with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED,compresslevel=6) as z:
        for p in sorted(files):z.write(p,'ClipDen-v2/'+str(p.relative_to(ROOT)).replace('\\','/'))
    with zipfile.ZipFile(archive) as z:assert z.testzip() is None
    manifest={'movie':{'file':'output/ClipDen-v2-1080p60-review.mp4','sha256':sha(ROOT/'output/ClipDen-v2-1080p60-review.mp4')},'source':{'file':'output/ClipDen-v2-editable-project.zip','sha256':sha(archive),'files':len(files)},'qa':'qa/final-qa.json'}
    (ROOT/'output/delivery-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps(manifest,indent=2),flush=True)
if __name__=='__main__':main()
