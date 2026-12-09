from pathlib import Path
import json,csv,hashlib,html
from PIL import Image,ImageDraw,ImageFont
ROOT=Path(__file__).resolve().parent
def read(p):return json.loads(p.read_text(encoding='utf-8'))
def main():
    audio=read(ROOT/'qa/audio-qa.json');visual=read(ROOT/'qa/visual-qa.json');cue=read(ROOT/'timeline/cue-sheet.json');events=read(ROOT/'timeline/motion-events.json')
    with (ROOT/'timeline/sound-timeline.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.writer(f);w.writerow(['event_id','frame','visual_seconds','bus','asset_id','source_in','source_out','output_start','feature','feature_offset','detected_feature_seconds','error_ms','correlation','status'])
        for c in cue['effects']:
            q=next(e for e in audio['events'] if e['event_id']==c['event_id'])
            w.writerow([c['event_id'],c['visual_anchor_frame'],c['visual_anchor_frame']/60,c['bus'],c['asset_id'],c['source_in'],c['source_out'],c['output_start'],c['feature'],c['feature_offset_seconds'],q['detected_feature_time'],q['residual_error_ms'],q['normalized_correlation'],q['status']])
    maxerr=max(abs(x['residual_error_ms']) for x in audio['events'])
    loud=audio['loudness'];movie=ROOT/'output/ClipDen-20s-1080p60-review.mp4'
    summary={'file_pass':visual['full_decode_pass'],'signal_pass':audio['signal_pass'],'synchronization_pass':audio['synchronization_pass'],
      'events_verified':sum(e['status']=='pass' for e in audio['events']),'events_total':len(audio['events']),'max_error_ms':maxerr,'one_frame_ms':1000/60,
      'integrated_lufs':float(loud['input_i']),'true_peak_dbtp':float(loud['input_tp']),'picture_review':visual['picture_review'],
      'auditory_review':{'status':'not_performed','reason':'Execution environment has image and signal inspection but no auditory perception.'},
      'delivery_status':'review_version_pending_auditory_review','file_sha256':hashlib.sha256(movie.read_bytes()).hexdigest()}
    (ROOT/'qa/delivery-summary.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2),encoding='utf-8')
    lines=['# ClipDen 宣传片审阅与验收','','20 秒 · 1920×1080 · 60fps · 1200 个实际计算帧 · 48kHz 立体声。',
      '',f'- 文件与完整解码：{"通过" if summary["file_pass"] else "未通过"}。',
      f'- 编码后响度：{summary["integrated_lufs"]:.2f} LUFS，真峰值 {summary["true_peak_dbtp"]:.2f} dBTP。',
      f'- 明确声音事件：{summary["events_verified"]}/{summary["events_total"]} 波形匹配通过；最大偏差 {maxerr:.3f}ms，一帧容限 16.667ms。',
      '- 图像复核：检查接触、标签形变、结果推近和品牌交接的连续帧；检查中文、真实示例界面、原始标识和阅读停留。',
      '- 实际听感：**未完成，not_performed**。信号与同步结果不能替代音乐段落、音色、掩蔽、自然尾音或耳机 / 扬声器 / 单声道听审。',
      '', '## 音画联合编排','','| 时刻 | 镜头与动作 | 声音 |','|---|---|---|',
      '| 0–2.8s | 我存过：短句与周围素材形成尺度对比 | 连续配乐，留出文字空间 |',
      '| 2.8–5s | 同一张日出照片落入 ClipDen | 一次掠过峰值；4.2s 接触 click |',
      '| 5–8.2s | 画面扫描，中文标签与摘要出现 | 6.5s 扫描完成提示音；正文减层 |',
      '| 8.2–10.8s | 日出标签进入拼片，再展开为搜索框 | 8.8s 速度包络质感；10.4s 主形变掠过 |',
      '| 10.8–14.7s | 官网真实演示，搜索并推近同一结果 | 11.6s 点击；12.3s 确认；14.2s 速度质感峰值 |',
      '| 14.7–17.2s | 就在这：画面铺满，停留阅读 | 配乐延续，避免额外切镜 whoosh |',
      '| 17.2–20s | 图像表面变成原始标识，品牌与下载入口 | 17.6s 品牌提示；17.9s 后进入源音乐实测衰减区 |',
      '', '配乐采用 Close Up 的连续源 73.6–93.6s；未拼接、未循环。音乐候选速度和尾音的听觉语义尚未复核。',
      '', '第一轮检测有两处提示音被配乐遮蔽，相关度不足，未判定通过。调整扫描完成与品牌提示的增益后重新混音、渲染、AAC 编码和测量；没有降低波形相关阈值。第一轮结果与视频保存在工作区 revisions 目录。',
      '', '可分享源工程 ZIP 排除库存音频原件、分轨、参考原片和字体。完整分轨与素材库保存在本地项目 audio 目录；来源、许可和哈希随工程提供。']
    (ROOT/'验收说明.md').write_text('\n'.join(lines)+'\n',encoding='utf-8')
    data=json.dumps({'audio':audio,'motion':events,'shots':read(ROOT/'shot-map.json')['shots']},ensure_ascii=False).replace('</','<\\/')
    review='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ClipDen · 宣传片审阅</title><style>body{margin:0;background:#11181c;color:#edf4f6;font:16px "Segoe UI","Microsoft YaHei",sans-serif}main{max-width:1160px;margin:auto;padding:32px}h1{font-size:27px;margin:0 0 8px}p{color:#9cb0bc;line-height:1.8}video{width:100%;display:block;border-radius:12px;background:black;margin-top:20px}#line{height:54px;position:relative;margin:8px 0 20px;background:#22313a;border-radius:8px}button{cursor:pointer;border:0;color:#d8eaf1;background:#2a3e48;padding:9px 12px;border-radius:7px}#line button{position:absolute;top:8px;width:8px;height:38px;padding:0;background:#acdbe9}#playhead{position:absolute;width:2px;height:54px;background:white;pointer-events:none}#readout{font-variant-numeric:tabular-nums}table{border-collapse:collapse;width:100%;font-size:14px}td,th{text-align:left;padding:11px 9px;border-bottom:1px solid #2b3941}th{color:#9cb0bc}#state{display:flex;gap:10px;flex-wrap:wrap}.pill{border:1px solid #38515f;border-radius:20px;padding:5px 12px;color:#b9dfec;font-size:13px}a{color:#bae3f2}</style><main><h1>ClipDen · 让灵感，有迹可循。</h1><p>20 秒 / 1080p / 60fps。下方标点对应最终编码音轨中的明确声音事件，可跳转检查。</p><div id="state"></div><video id="movie" src="output/ClipDen-20s-1080p60-review.mp4" poster="assets/poster.jpg" controls preload="metadata"></video><div id="line"><i id="playhead"></i></div><div id="readout">0.000s · f0</div><p><button id="back">← 前一帧</button> <button id="next">后一帧 →</button> <button id="mono">切换单声道试听</button></p><p>实际听感审阅尚未完成。请完整播放，再检查音乐切入、动作材质、掩蔽、尾音，以及耳机、扬声器和单声道。这里的同步通过只代表信号测量。</p><table><thead><tr><th>动作</th><th>画面</th><th>声音偏差</th><th>相关度</th><th>结果</th></tr></thead><tbody id="events"></tbody></table><p><a href="README.md">工程说明</a> · <a href="qa/audio-qa.json">实际编码声音检测</a> · <a href="timeline/sound-timeline.csv">声音时间表 CSV</a></p></main><script>const D=__DATA__;const v=document.querySelector('#movie'),line=document.querySelector('#line');document.querySelector('#state').innerHTML=`<span class="pill">${D.audio.events.filter(e=>e.status==='pass').length}/${D.audio.events.length} 声音事件通过</span><span class="pill">${D.audio.loudness.input_i} LUFS</span><span class="pill">${D.audio.loudness.input_tp} dBTP</span><span class="pill">听感：待人工审阅</span>`;for(const e of D.audio.events){const b=document.createElement('button');b.style.left=(e.visual_anchor_time/20*100)+'%';b.title=e.event_id+' / '+e.visual_anchor_time+'s';b.onclick=()=>{v.currentTime=Math.max(0,e.visual_anchor_time-.5);v.play()};line.append(b);const tr=document.createElement('tr');tr.innerHTML=`<td>${e.event_id}</td><td>${e.visual_anchor_time.toFixed(3)}s / f${Math.round(e.visual_anchor_time*60)}</td><td>${e.residual_error_ms.toFixed(3)}ms</td><td>${e.normalized_correlation.toFixed(3)}</td><td>${e.status}</td>`;document.querySelector('#events').append(tr)}function tick(){document.querySelector('#playhead').style.left=(v.currentTime/20*100)+'%';document.querySelector('#readout').textContent=v.currentTime.toFixed(3)+'s · f'+Math.floor(v.currentTime*60);requestAnimationFrame(tick)}tick();document.querySelector('#back').onclick=()=>{v.pause();v.currentTime=Math.max(0,v.currentTime-1/60)};document.querySelector('#next').onclick=()=>{v.pause();v.currentTime=Math.min(20,v.currentTime+1/60)};let ac,source,split,merge,mono=false;document.querySelector('#mono').onclick=()=>{if(!ac){ac=new AudioContext();source=ac.createMediaElementSource(v)}ac.resume();source.disconnect();mono=!mono;if(mono){split=ac.createChannelSplitter(2);merge=ac.createChannelMerger(2);let g0=ac.createGain(),g1=ac.createGain();g0.gain.value=.5;g1.gain.value=.5;source.connect(split);split.connect(g0,0);split.connect(g1,1);g0.connect(merge,0,0);g0.connect(merge,0,1);g1.connect(merge,0,0);g1.connect(merge,0,1);merge.connect(ac.destination)}else source.connect(ac.destination);document.querySelector('#mono').textContent=mono?'当前单声道 · 切回立体声':'切换单声道试听'};</script></html>'''.replace('__DATA__',data)
    (ROOT/'review.html').write_text(review,encoding='utf-8')
    # Use an actual frame as the poster.
    Image.open(ROOT/'qa/preview-1119.jpg').save(ROOT/'assets/poster.jpg',quality=94)
    print(json.dumps(summary,ensure_ascii=False))

if __name__=='__main__':main()
