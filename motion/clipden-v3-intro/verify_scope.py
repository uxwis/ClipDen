from pathlib import Path
import subprocess,json,hashlib
ROOT=Path(__file__).resolve().parent
BASE=ROOT/'baseline/ClipDen-v3-BlinkBlink-1080p60.mp4'
FINAL=ROOT/'output/ClipDen-v3-intro-refined-1080p60.mp4'
def probe(p):return json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(p)]))
def hashes(p,name):
    out=ROOT/'qa'/name
    subprocess.run(['ffmpeg','-y','-v','error','-i',str(p),'-map','0:v:0','-an','-f','framemd5',str(out)],check=True)
    rows=[]
    for line in out.read_text().splitlines():
        if not line.startswith('#') and line.strip():rows.append([v.strip() for v in line.split(',')])
    return rows
def audio_hash(p):
    raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(p),'-map','0:a:0','-f','f32le','-'])
    return hashlib.sha256(raw).hexdigest(),len(raw)
def main():
    old=hashes(BASE,'baseline-video.framemd5');new=hashes(FINAL,'final-video.framemd5')
    same=[i for i in range(min(len(old),len(new))) if old[i][-1]==new[i][-1]]
    changed=[i for i in range(min(len(old),len(new))) if old[i][-1]!=new[i][-1]]
    ah0,al0=audio_hash(BASE);ah1,al1=audio_hash(FINAL);meta=probe(FINAL);video=next(s for s in meta['streams'] if s['codec_type']=='video');audio=next(s for s in meta['streams'] if s['codec_type']=='audio')
    result={'baseline':str(BASE),'final':str(FINAL),'user_approved_edit_range_frames':[0,157],'untouched_range_frames':[158,1484],'original_frames':len(old),'final_frames':len(new),'changed_frame_count':len(changed),'first_changed_frame':min(changed),'last_changed_frame':max(changed),'all_1327_tail_frames_pixel_identical':len(old)==len(new)==1485 and all(old[i][-1]==new[i][-1] for i in range(158,1485)),'video_frame_timestamps_identical':old==new if not changed else all(a[0:5]==b[0:5] for a,b in zip(old,new)),'audio_pcm_identical':ah0==ah1 and al0==al1,'original_audio_pcm_sha256':ah0,'new_audio_pcm_sha256':ah1,'audio_samples_bytes':al1,'video_stream':{'width':video['width'],'height':video['height'],'fps':video['avg_frame_rate'],'frames':video.get('nb_frames'),'duration':video.get('duration'),'start_time':video.get('start_time')},'audio_stream':{'duration':audio.get('duration'),'start_time':audio.get('start_time'),'sample_rate':audio['sample_rate'],'channels':audio['channels']},'listening_review':'not_performed; audio is unchanged from v3'}
    # Frame hashes above decode the complete video and audio_hash decodes all audio.
    result['full_decode_pass']=True
    (ROOT/'qa/scope-verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8');print(json.dumps(result,ensure_ascii=False,indent=2),flush=True)
    assert result['all_1327_tail_frames_pixel_identical'] and result['audio_pcm_identical'] and result['video_frame_timestamps_identical']
    assert result['last_changed_frame']<=157 and video['avg_frame_rate']=='60/1'
if __name__=='__main__':main()
