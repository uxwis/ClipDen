"""Validate the encoded output and report motion continuity inside each shot."""

import json
import os
from pathlib import Path
import subprocess
import sys

import numpy as np

root = Path(__file__).resolve().parents[1]
config = json.loads((root / "film.json").read_text(encoding="utf-8"))
fps = config["fps"]
shots = config["shots"]
frames_per_shot = round(60 / config["bpm"] * config["beatsPerShot"] * fps)
expected_frames = len(shots) * frames_per_shot
target = Path(sys.argv[1])
ffmpeg = os.environ.get("FFMPEG_PATH", "ffmpeg")
ffprobe = os.environ.get("FFPROBE_PATH", "ffprobe")
metadata = json.loads(subprocess.check_output(
    [ffprobe, "-v", "error", "-show_streams", "-show_format", "-of", "json", str(target)]
))
video = next(s for s in metadata["streams"] if s["codec_type"] == "video")
audio = next(s for s in metadata["streams"] if s["codec_type"] == "audio")
if (video["width"], video["height"], video["avg_frame_rate"], int(video["nb_frames"])) != (
    1920, 1080, f"{fps}/1", expected_frames
):
    raise ValueError(f"Unexpected video format: {video}")
if (audio["sample_rate"], audio["channels"]) != ("48000", 2):
    raise ValueError(f"Unexpected audio format: {audio}")
duration = expected_frames / fps
for stream in (video, audio):
    if abs(float(stream["duration"]) - duration) > 1 / fps + 0.002:
        raise ValueError(f"Unexpected duration for {stream['codec_type']}")

pixels = subprocess.check_output([ffmpeg, "-v", "error", "-xerror", "-filter_threads", "2", "-i", str(target),
                                  "-an", "-vf", "scale=160:90,format=gray", "-f", "rawvideo", "-"])
images = np.frombuffer(pixels, np.uint8).reshape(-1, 90, 160)
if len(images) != expected_frames:
    raise ValueError(f"Decoded {len(images)} video frames, expected {expected_frames}")
subprocess.run([ffmpeg, "-v", "error", "-xerror", "-i", str(target), "-vn", "-f", "null", "-"], check=True)

report = {"duration_s": duration, "frames": len(images), "fps": fps, "resolution": "1920x1080", "shots": {}}
for index, shot in enumerate(shots):
    start = index * frames_per_shot
    sampled = images[start:start + frames_per_shot].astype(np.int16)
    changes = np.abs(np.diff(sampled, axis=0)).mean(axis=(1, 2))
    report["shots"][shot] = {
        "adjacent_difference_median": round(float(np.median(changes)), 3),
        "adjacent_difference_p95": round(float(np.percentile(changes, 95)), 3),
        "identical_proxy_frames": int(np.count_nonzero(changes == 0)),
    }
print(json.dumps(report, indent=2))
