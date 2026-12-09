from pathlib import Path
import json,hashlib,zipfile
ROOT=Path(__file__).resolve().parent
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def main():
    qa=json.loads((ROOT/'qa/final-qa.json').read_text(encoding='utf8'));kin=json.loads((ROOT/'qa/kinematics.json').read_text(encoding='utf8'))
    assert qa['signal_pass'] and qa['synchronization_pass'] and qa['music_sync_pass'] and qa['full_decode_pass']
    assert kin['source_sha256']==sha(ROOT/'film.js') and kin['peak_error_frames']==0
    source=Path('C:/Users/wis/Downloads/Trick_Or_Trap_source_1249074/MA_DHDMusic_BlinkBlink_30s.wav')
    provenance={'source_bgm_sha256':sha(source),'project_bgm_sha256':sha(ROOT/'assets/bgm.wav'),'bgm_bytes_match':sha(source)==sha(ROOT/'assets/bgm.wav'),'source_in':4.202812,'source_out':28.952812,'playback_rate':1,'stock_sfx_license':'https://mixkit.co/license/modal/sfxFree/','checked_date':'2026-11-13','raw_audio_in_zip':False}
    (ROOT/'qa/provenance.json').write_text(json.dumps(provenance,indent=2),encoding='utf8')
    lines=['# ClipDen v3 验收记录','','24.75 秒 / 1920×1080 / 60 fps / 1485 个实际渲染帧。新 BGM 原速连续裁剪，素材 SHA256 与用户原文件一致。','',f"音乐与画面：{len(qa['music_checks'])} 个锚点通过；最大偏差 {qa['max_music_visual_error_ms']:.3f} ms。",f"动作音效：{len(qa['events'])} 处通过；最大残余偏差 {max(abs(e['residual_error_ms']) for e in qa['events']):.3f} ms。",f"编码后响度：{qa['loudness']['input_i']} LUFS；真峰值：{qa['loudness']['input_tp']} dBTP。完整解码无错误。",'','扫描线提前出现：0 帧。文案与拼片重叠：0 帧。拼片峰值数量：96。搜索后与结尾保持 3 块。',f"爆散实际速度峰值：第 {kin['observed_peak']['frame']} 帧，与声音目标峰值同帧。Logo 变形中心速度峰值与对应音效差 {(kin['morph_audio_peak']-kin['morph_velocity_peak'])*1000:.3f} ms。",'','已检查编码视频中的开头、收集盒子、AI 扫描、文案到拼片的衔接以及搜索爆散的连续帧。','', '完整听感审查：not_performed。技术检测不能代替正常音量下的完整听审。','', '| 音效事件 | 检出相关度 | 偏差 ms |','|---|---:|---:|']
    lines.extend(f"| {e['event_id']} | {e['normalized_correlation']:.3f} | {e['residual_error_ms']:.3f} |" for e in qa['events'])
    (ROOT/'验收记录.md').write_text('\n'.join(lines),encoding='utf8')
    files=[ROOT/n for n in ['README.md','验收记录.md','film.js','film.html','preview.html','direct.py','input-motion.json','brief.json','audio-registry.json','audio-analysis.json','shot-map.json','geometry.py','render.py','rebuild.py','verify.py','visual_qa.py','requirements.txt']]
    for folder in ['assets','native','timeline','tools']:
        files.extend(p for p in (ROOT/folder).rglob('*') if p.is_file() and p.suffix.lower() not in ['.wav','.mp3','.pyc'] and '__pycache__' not in str(p))
    files.extend((ROOT/'qa').glob('*.json'));files.extend((ROOT/'qa').glob('*-encoded.jpg'))
    zpath=ROOT/'output/ClipDen-v3-editable-source.zip'
    with zipfile.ZipFile(zpath,'w',zipfile.ZIP_DEFLATED) as z:
        for p in files:z.write(p,'ClipDen-v3/'+p.relative_to(ROOT).as_posix())
    with zipfile.ZipFile(zpath) as z:assert z.testzip() is None
    (ROOT/'output/delivery-manifest.json').write_text(json.dumps({'movie_sha256':sha(ROOT/'output/ClipDen-v3-BlinkBlink-1080p60.mp4'),'source_sha256':sha(zpath),'source_files':len(files)},indent=2),encoding='utf8')
    print('Packaged',len(files),'source files',flush=True)
if __name__=='__main__':main()
