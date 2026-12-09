from pathlib import Path
import shutil
p=Path(__file__).resolve().parent
s=(p.parent/'clipden-v2/preview.html').read_text(encoding='utf8').replace('29.983333','24.733333').replace('30.00','24.75').replace('>=30','>=24.75').replace('29.518','24.75').replace('assets/user-audio.mp3','audio/mix.wav').replace('原音轨','混音')
(p/'preview.html').write_text(s,encoding='utf8')
(p/'native').mkdir(exist_ok=True)
for name in ['tag-mosaic.js','drop.js']:shutil.copy2(p.parent.parent/'ui'/name,p/'native'/name)
s=(p/'geometry.py').read_text(encoding='utf8').replace("ROOT.parent.parent/'desktop/ui/tag-mosaic.js'","ROOT/'native/tag-mosaic.js'");(p/'geometry.py').write_text(s,encoding='utf8')
