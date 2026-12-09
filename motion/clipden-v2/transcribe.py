from pathlib import Path
import sys,os,json
ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT/'deps'))
os.environ['HF_HOME']=str(ROOT/'models')
os.environ['HF_HUB_DISABLE_SYMLINKS_WARNING']='1'
from faster_whisper import WhisperModel
m=WhisperModel('base',device='cpu',compute_type='int8',download_root=str(ROOT/'models'))
import subprocess,numpy as np
pcm=subprocess.check_output(['ffmpeg','-v','error','-i',str(ROOT/'assets/user-audio.mp3'),'-ar','16000','-ac','1','-f','f32le','pipe:1'])
segments,info=m.transcribe(np.frombuffer(pcm,dtype=np.float32),beam_size=3,vad_filter=True,word_timestamps=True)
out=[]
for s in segments:
    out.append({'start':s.start,'end':s.end,'text':s.text,'avg_logprob':s.avg_logprob,'no_speech_prob':s.no_speech_prob,'words':[{'start':w.start,'end':w.end,'word':w.word,'probability':w.probability} for w in s.words or []]})
    print(out[-1],flush=True)
(ROOT/'transcript.json').write_text(json.dumps({'language':info.language,'language_probability':info.language_probability,'segments':out,'method':'local faster-whisper base; unreviewed machine transcript, not a listening review'},ensure_ascii=False,indent=2),encoding='utf-8')
