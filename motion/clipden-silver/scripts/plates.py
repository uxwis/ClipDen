"""Build the original Cycles views and the final parallax-correct 1080p plates."""
import os
from pathlib import Path
import shutil
import subprocess
import sys

root=Path(__file__).resolve().parents[1]
names=["macro","array","vault","reader","search","edit","outro"]
windows=Path("C:/Program Files/Blender Foundation/Blender 5.2/blender.exe")
exe=os.environ.get("BLENDER_PATH") or shutil.which("blender") or str(windows)
for shot in sys.argv[1:] or names:
    if shot not in names:
        raise ValueError(shot)
    subprocess.run([exe,"-b","--factory-startup","--python-exit-code","1","-P",
                    str(root/"blender"/"silver.py"),"--",shot],check=True)
    subprocess.run([sys.executable,str(root/"scripts"/"project.py"),shot],check=True)
