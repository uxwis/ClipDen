"""Scene-by-scene temporal quality check & contact-sheet generator (ported from flowith-agents-film/scripts/selfcheck.sh)."""
import os
import re
import statistics
import subprocess
import sys

def run(video_path, out_dir):
    os.makedirs(out_dir, exist_ok=True)
    diff_txt = os.path.join(out_dir, "diff.txt")
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-i", video_path,
        "-vf", f"scale=320:-1,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file={diff_txt.replace(chr(92), '/')}",
        "-f", "null", "-"
    ], check=True)

    with open(diff_txt, "r", encoding="utf-8") as fh:
        v = [float(x) for x in re.findall(r"YAVG=([\d.]+)", fh.read())]

    fps = 60
    T0 = 3.75
    BAR = 4 * 60 / 128.0
    B = lambda b: T0 + b * BAR
    dur = float(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video_path
    ]).decode().strip().strip(","))

    edges = [0.0, T0] + [B(b) for b in (2, 5, 8, 11, 14, 17, 20)] + [dur]
    names = ["00_hook", "01_open", "02_shift", "03_dive", "04_library", "05_drawer", "06_relink", "07_out", "08_end"]

    report_lines = []
    for k in range(len(edges) - 1):
        a = int(edges[k] * fps) + 2
        b = int(edges[k + 1] * fps) - 2
        s = v[a:b]
        if len(s) < 4:
            continue
        med = statistics.median(s)
        still = sum(1 for x in s if x < 0.04)
        jumps = [(round((a + i + 1) / fps, 2), round(x, 1)) for i, x in enumerate(s)
                 if x > max(4 * med, 3.0) and (i == 0 or x > 2.5 * s[i - 1]) and (i + 1 >= len(s) or x > 2.5 * s[i + 1])]
        zz = sum(1 for i in range(1, len(s) - 1) if med > 1 and ((s[i] > 2 * s[i - 1] and s[i] > 2 * s[i + 1]) or (s[i] < s[i - 1] / 2 and s[i] < s[i + 1] / 2)))
        line = f"{names[k]:<14} {edges[k]:5.2f}-{edges[k+1]:5.2f}s  med={med:5.2f}  still={still:3d}/{len(s)}  zz={zz:3d}  jumps={jumps[:5]}"
        print(line)
        report_lines.append(line)

        sheet = os.path.join(out_dir, f"sheet-{names[k]}.jpg")
        span = max(0.5, edges[k + 1] - edges[k])
        subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-y",
            "-ss", f"{edges[k]:.3f}", "-t", f"{span:.3f}", "-i", video_path,
            "-vf", f"fps=8/{span:.3f},scale=480:-1,tile=4x2", "-frames:v", "1", sheet
        ], check=True)

    with open(os.path.join(out_dir, "report.txt"), "w", encoding="utf-8") as w:
        w.write("\n".join(report_lines) + "\n")

if __name__ == "__main__":
    run(sys.argv[1], sys.argv[2])
