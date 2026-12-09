"""Synthesize the original 128 BPM score and timed effects for the film."""

import json
from pathlib import Path
import sys
import wave

import numpy as np

RATE = 48_000
ROOT = Path(__file__).resolve().parents[1]
FILM = json.loads((ROOT / "film.json").read_text(encoding="utf-8"))
BEAT = 60 / FILM["bpm"]
SHOT = BEAT * FILM["beatsPerShot"]
DURATION = SHOT * len(FILM["shots"])
RNG = np.random.default_rng(318)
SCORE = np.zeros((round(RATE * DURATION), 2), np.float64)
FOLEY = np.zeros_like(SCORE)


def time(seconds):
    return np.arange(round(RATE * seconds)) / RATE


def hz(midi_note):
    return 440 * 2 ** ((midi_note - 69) / 12)


def put(bus, start, sound, level, pan=0):
    start_sample = round(start * RATE)
    sound = sound[:len(bus) - start_sample] * level
    pan = (pan + 1) * np.pi / 4
    bus[start_sample:start_sample + len(sound)] += sound[:, None] * [np.cos(pan), np.sin(pan)]


def tone(note, seconds, duration_constant):
    t = time(seconds)
    phase = 2 * np.pi * hz(note) * t
    body = np.sin(phase + np.sin(phase * 1.999) * 0.42 * np.exp(-t * 9))
    overtones = 0.18 * np.sin(phase * 2.01) * np.exp(-t * 5)
    return (body + overtones) * (1 - np.exp(-t * 470)) * np.exp(-t / duration_constant)


def air(seconds, lower, upper):
    t = time(seconds)
    samples = RNG.standard_normal(len(t))
    spectrum = np.fft.rfft(samples)
    frequency = np.fft.rfftfreq(len(samples), 1 / RATE)
    spectrum *= (1 - np.exp(-(frequency / lower) ** 4)) * np.exp(-(frequency / upper) ** 2)
    return np.fft.irfft(spectrum, n=len(t))


def drum(start, level):
    t = time(0.29)
    phase = 2 * np.pi * (47 * t + 34 * (1 - np.exp(-t * 33)) / 33)
    body = np.sin(phase) * np.exp(-t * 17) * (1 - np.exp(-t * 380))
    put(SCORE, start, body, level)


def whoosh(start, length, level, pan):
    t = time(length)
    curve = np.sin(np.pi * t / length) ** 2
    put(FOLEY, start, air(length, 380, 3700) * curve, level, pan)


def knock(start, note, level, pan=0):
    t = time(0.096)
    touch = air(0.096, 490, 3300) * np.exp(-t * 72) * (1 - np.exp(-t * 650))
    put(FOLEY, start, touch, level * 0.8, pan)
    put(FOLEY, start, tone(note, 0.32, 0.079), level * 0.52, pan)


CHORDS = [
    (40, [52, 55, 59, 66], [71, 67, 66, 62]),
    (36, [48, 55, 59, 64], [67, 71, 76, 74]),
    (43, [50, 55, 59, 69], [74, 71, 69, 67]),
    (38, [50, 57, 62, 64], [69, 73, 76, 74]),
    (40, [52, 55, 59, 66], [76, 79, 83, 78]),
]

for index, (bass, chord, motif) in enumerate(CHORDS):
    start = index * SHOT
    t = time(SHOT + 0.44)
    envelope = np.minimum(t / (0.32 if index else 0.75), 1) * np.clip((SHOT + 0.42 - t) / 0.62, 0, 1)
    for voice, note in enumerate(chord):
        f = hz(note)
        pad = 0.65 * np.sin(2 * np.pi * f * 0.998 * t) + 0.35 * np.sin(2 * np.pi * f * 1.002 * t + voice)
        put(SCORE, start, pad * envelope, 0.049 if index == 4 else 0.037, (voice - 1.5) / 2.6)
    for beat in ([0, 3, 5.5] if index == 0 else [0, 1.5, 3, 4, 6, 7] if index < 4 else [0, 2]):
        when = start + beat * BEAT
        drum(when, 0.205 if index in (2, 3) else 0.14)
        put(SCORE, when, tone(bass, 0.55, 0.26), 0.13)
    for i, (beat, note) in enumerate(zip([0.5, 2.25, 4.5, 6] if index < 4 else [0, 1, 2, 3], motif)):
        when = start + beat * BEAT
        pan = (-0.28, 0.24, -0.12, 0.35)[i]
        put(SCORE, when, tone(note, 0.8, 0.25), 0.112, pan)
        put(SCORE, when + 0.25, tone(note, 0.75, 0.19), 0.030, -pan)
    if index in (1, 2, 3):
        for beat in (1.25, 2.5, 3.5, 5.25, 6.5, 7.5):
            t = time(0.084)
            put(SCORE, start + beat * BEAT, air(0.084, 3100, 9200) * np.exp(-t * 58), 0.080, 0.30)

def transport(start, stop):
    # The pullback begins with individual sprocket clicks and accelerates into a roll.
    tick=start
    while tick<stop:
        p=(tick-start)/(stop-start)
        t=time(.075)
        contact=(air(.075,730,4700)*.42+np.sin(2*np.pi*900*t)*.18)*np.exp(-t*110)
        put(FOLEY,tick,contact,.25*np.sin(np.pi*p)**.6,-.35+.7*p)
        tick+=.10-.058*p

def impact(start,level):
    t=time(1.12)
    wave=np.sin(2*np.pi*(40*t+.89*(1-np.exp(-9*t))))*(1-np.exp(-80*t))*np.exp(-4*t)
    put(FOLEY,start,wave,level)

transport(.25,3.68)
whoosh(1.20,.70,.23,-.38)
impact(110/60,.30)
whoosh(3.04,.78,.25,.16)
impact(SHOT,.43)
whoosh(346/60,.75,.19,-.25)
for offset, note in zip((2.40, 2.53, 2.66), (82, 85, 89)):
    knock(SHOT + offset, note, 0.18, 0.42)
knock(2 * SHOT + 0.94, 81, 0.18, 0.27)
knock(2 * SHOT + 1.21, 85, 0.18, 0.27)
knock(2 * SHOT + 1.45, 90, 0.22, 0.33)
knock(3 * SHOT + 1.43, 72, 0.20, 0.42)
whoosh(3 * SHOT + 1.45, 1.06, 0.25, 0.28)
knock(3 * SHOT + 2.52, 52, 0.31, -0.24)
for i, note in enumerate([64, 71, 76]):
    put(FOLEY, 4 * SHOT + i * 0.085, tone(note, 1.7, 0.55), 0.12, (i - 1) * 0.23)

mix = SCORE + FOLEY
fade = np.minimum(time(DURATION) / 0.12, 1) * np.clip((DURATION - time(DURATION)) / 1.11, 0, 1) ** 1.6
mix *= fade[:, None]
mix *= 0.80 / np.max(np.abs(mix))
output = Path(sys.argv[1])
output.parent.mkdir(parents=True, exist_ok=True)
with wave.open(str(output), "wb") as wav:
    wav.setnchannels(2)
    wav.setsampwidth(2)
    wav.setframerate(RATE)
    wav.writeframes(np.round(mix * 32767).astype("<i2").tobytes())
