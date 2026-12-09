from pathlib import Path
p=Path(__file__).resolve().parent/'film.js'
s=p.read_text(encoding='utf8').replace("let fast=blur&&((t<.6)||", "let fast=blur&&((t<.6)||(t>=E.ai&&t<E.ai+.26)||(t>=SC.claim.end-.15&&t<SC.claim.end)||")
p.write_text(s,encoding='utf8')
