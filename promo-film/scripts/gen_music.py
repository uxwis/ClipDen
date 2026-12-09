"""Synthesize a 128 BPM electronic launch film score + frame-synced SFX for ClipDen."""
import os
import wave
import numpy as np
from scipy import signal

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_WAV = os.path.join(ROOT, "music", "clipden-score.wav")

SR = 48000
BPM = 128.0
BEAT = 60.0 / BPM       # 0.46875 s
BAR = 4.0 * BEAT        # 1.875 s
T0 = 3.75               # Bar 0 downbeat
DURATION = 45.6
N = int(DURATION * SR)


def midi_to_hz(m):
    return 440.0 * (2.0 ** ((m - 69) / 12.0))


def add_stereo(buf, start_s, sig_l, sig_r=None, gain=1.0):
    if sig_r is None:
        sig_r = sig_l
    idx = int(round(start_s * SR))
    if idx >= N:
        return
    if idx < 0:
        cut = -idx
        sig_l = sig_l[cut:]
        sig_r = sig_r[cut:]
        idx = 0
    end = min(N, idx + len(sig_l))
    ln = end - idx
    if ln > 0:
        buf[idx:end, 0] += sig_l[:ln] * gain
        buf[idx:end, 1] += sig_r[:ln] * gain


def lp_filter(x, cutoff_hz, order=4):
    nyq = SR * 0.5
    wn = np.clip(cutoff_hz / nyq, 0.001, 0.99)
    sos = signal.butter(order, wn, btype="low", output="sos")
    return signal.sosfilt(sos, x)


def bp_filter(x, lo_hz, hi_hz, order=3):
    nyq = SR * 0.5
    sos = signal.butter(order, [np.clip(lo_hz / nyq, 0.001, 0.95), np.clip(hi_hz / nyq, 0.002, 0.99)], btype="band", output="sos")
    return signal.sosfilt(sos, x)


def make_kick():
    dur = 0.28
    t = np.arange(int(dur * SR)) / SR
    f = 46.0 + 130.0 * np.exp(-t / 0.024)
    phase = 2.0 * np.pi * np.cumsum(f) / SR
    body = np.sin(phase) * np.exp(-t / 0.11)
    click = lp_filter(np.random.default_rng(1).normal(0, 1, len(t)), 2400) * np.exp(-t / 0.006) * 0.25
    env = np.minimum(1.0, t / 0.002)
    return np.tanh((body + click) * 1.45) * env


def make_snare(seed=2):
    dur = 0.26
    t = np.arange(int(dur * SR)) / SR
    rng = np.random.default_rng(seed)
    n1 = bp_filter(rng.normal(0, 1, len(t)), 900, 7500) * np.exp(-t / 0.065)
    n2 = bp_filter(rng.normal(0, 1, len(t)), 1800, 11000) * np.exp(-t / 0.11) * 0.6
    tone = np.sin(2 * np.pi * 195 * t) * np.exp(-t / 0.032) * 0.45
    return (n1 + n2 + tone) * np.minimum(1.0, t / 0.002)


def make_hat(open_hat=False, seed=3):
    dur = 0.19 if open_hat else 0.055
    t = np.arange(int(dur * SR)) / SR
    rng = np.random.default_rng(seed)
    noise = bp_filter(rng.normal(0, 1, len(t)), 6200, 15500, order=2)
    decay = 0.075 if open_hat else 0.016
    return noise * np.exp(-t / decay) * np.minimum(1.0, t / 0.001)


def make_rhodes(midi, dur=1.8):
    t = np.arange(int(dur * SR)) / SR
    f = midi_to_hz(midi)
    # Warm FM bell + fundamental
    mod = np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t / 0.14) * 1.3
    bell = np.sin(2 * np.pi * f * 3.0 * t) * np.exp(-t / 0.05) * 0.18
    sig = np.sin(2 * np.pi * f * t + mod) * np.exp(-t / 0.85) + bell
    sig += 0.35 * np.sin(2 * np.pi * f * t) * np.exp(-t / 1.4)
    return sig * np.minimum(1.0, t / 0.006)


def make_pluck(midi, dur=0.38):
    t = np.arange(int(dur * SR)) / SR
    f = midi_to_hz(midi)
    saw = 2.0 * ((f * t) % 1.0) - 1.0
    tri = 2.0 * np.abs(2.0 * ((f * t) % 1.0) - 1.0) - 1.0
    raw = 0.6 * saw + 0.4 * tri
    bright = lp_filter(raw, 4200) * np.exp(-t / 0.08)
    warm = lp_filter(raw, 900) * np.exp(-t / 0.22)
    return (bright * 0.65 + warm * 0.45) * np.minimum(1.0, t / 0.003)


def make_pad_chord(midis, dur, cutoff=1800):
    t = np.arange(int(dur * SR)) / SR
    left = np.zeros(len(t))
    right = np.zeros(len(t))
    for i, m in enumerate(midis):
        f = midi_to_hz(m)
        for det, pan in ((-0.006, 0.25), (0.0, 0.5), (0.006, 0.75)):
            ph = 2.0 * np.pi * f * (1.0 + det) * t + i * 0.7
            v = 0.5 * np.sin(ph) + 0.3 * np.sin(2 * ph) + 0.15 * np.sin(3 * ph)
            left += v * (1.0 - pan)
            right += v * pan
    env = np.minimum(1.0, t / 0.25) * np.minimum(1.0, (dur - t) / 0.35)
    left = lp_filter(left / len(midis), cutoff) * env
    right = lp_filter(right / len(midis), cutoff) * env
    return left, right


def make_bass(midi, dur):
    t = np.arange(int(dur * SR)) / SR
    f = midi_to_hz(midi)
    sub = np.sin(2 * np.pi * f * t)
    harm = lp_filter(2.0 * ((f * t) % 1.0) - 1.0, 420) * 0.42
    env = np.minimum(1.0, t / 0.008) * np.minimum(1.0, (dur - t) / 0.03)
    return (sub + harm) * env


def make_chime(midi, dur=1.4):
    t = np.arange(int(dur * SR)) / SR
    f = midi_to_hz(midi)
    s = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.55)
    s += 0.35 * np.sin(2 * np.pi * f * 2.0 * t) * np.exp(-t / 0.3)
    s += 0.15 * np.sin(2 * np.pi * f * 3.01 * t) * np.exp(-t / 0.15)
    return s * np.minimum(1.0, t / 0.004)


def make_whoosh(dur=0.65, lo=180, hi=2600, seed=9):
    t = np.arange(int(dur * SR)) / SR
    rng = np.random.default_rng(seed)
    n = bp_filter(rng.normal(0, 1, len(t)), lo, hi, order=2)
    env = np.sin(np.pi * (t / dur)) ** 1.6
    return n * env


def stereo_delay_reverb(bus):
    out = bus.copy()
    # Multi-tap stereo delay + diffusion for lush space
    taps = [
        (int(0.1875 * SR), 0.22, True),
        (int(0.2812 * SR), 0.16, False),
        (int(0.3750 * SR), 0.12, True),
        (int(0.5625 * SR), 0.08, False),
    ]
    wet = lp_filter(bus[:, 0], 4800), lp_filter(bus[:, 1], 4800)
    for d, g, swap in taps:
        l_src, r_src = (wet[1], wet[0]) if swap else (wet[0], wet[1])
        out[d:, 0] += l_src[:-d] * g
        out[d:, 1] += r_src[:-d] * g
    return out


def build():
    # Chords: Fm9, Dbmaj7, Bbm9, C7sus4 (each 1 bar)
    CHORDS = [
        ([53, 60, 63, 67, 68], 41, [60, 63, 67, 68, 72, 75]),  # Fm9
        ([49, 56, 60, 63, 65], 37, [60, 63, 65, 68, 72, 77]),  # Dbmaj7
        ([46, 53, 58, 60, 61], 34, [58, 60, 61, 65, 68, 73]),  # Bbm9
        ([48, 55, 58, 62, 65], 36, [58, 60, 65, 67, 72, 74]),  # C9sus4
    ]

    drums = np.zeros((N, 2), dtype=np.float64)
    music = np.zeros((N, 2), dtype=np.float64)
    sfx = np.zeros((N, 2), dtype=np.float64)
    sidechain = np.ones(N, dtype=np.float64)

    kick = make_kick()
    snare = make_snare()

    # ── Intro (0 to 3.75s): rising warm pad + reverse swell into T0
    intro_t = np.arange(int(T0 * SR)) / SR
    l_in, r_in = make_pad_chord([53, 60, 63, 68], T0 + 0.4, cutoff=1200)
    fade_in = np.clip(intro_t / 1.8, 0, 1)
    l_in[:len(intro_t)] *= fade_in
    r_in[:len(intro_t)] *= fade_in
    add_stereo(music, 0.0, l_in, r_in, 0.34)
    # Riser sweep last 1.8s before T0
    sw_dur = 1.875
    sw_t = np.arange(int(sw_dur * SR)) / SR
    sw_n = bp_filter(np.random.default_rng(11).normal(0, 1, len(sw_t)), 400, 6000)
    sw_env = (sw_t / sw_dur) ** 2.6
    add_stereo(sfx, T0 - sw_dur, sw_n * sw_env, sw_n * sw_env, 0.18)

    # ── Bars 0..21 (T0 = 3.75s to 45.0s)
    for bar in range(22):
        bt = T0 + bar * BAR
        chord_notes, bass_note, arp_pool = CHORDS[bar % 4]

        # Section dynamics
        is_break = (bar == 14)   # Musical breath at 30.0s (Relink scene!)
        is_end = (bar >= 20)     # Finale resolution at 41.25s
        is_chorus = (8 <= bar <= 13) or (17 <= bar <= 19)
        has_kick = not is_break and not is_end
        has_snare = (1 <= bar <= 19) and not is_break

        # Pad on bar 0, 4, 8, 12, 14, 17, 20
        if bar in (0, 2, 4, 6, 8, 10, 12, 14, 15, 17, 19, 20):
            dur_p = BAR * (2.2 if bar < 20 else 2.6)
            cut = 2400 if is_chorus else 1400
            pl, pr_ = make_pad_chord(chord_notes, dur_p, cutoff=cut)
            gain = 0.28 if is_chorus else 0.20
            if bar == 20:
                gain = 0.26
            add_stereo(music, bt, pl, pr_, gain)

        # Rhodes chord hits
        if not is_end or bar == 20:
            for step, g in ((0.0, 0.20), (1.5, 0.11), (3.0, 0.13)):
                if bar == 20 and step > 0:
                    continue
                for i, mn in enumerate(chord_notes):
                    sig = make_rhodes(mn, 1.5 if bar < 20 else 3.2)
                    pan = 0.35 + 0.3 * (i / max(1, len(chord_notes) - 1))
                    add_stereo(music, bt + step * BEAT + i * 0.012, sig * (1 - pan), sig * pan, g)

        # Sub / Octave Bass
        if not is_break and not is_end:
            pattern = [0, 1, 2, 3] if not is_chorus else [0, 0.75, 1.5, 2.0, 2.75, 3.5]
            for j, st in enumerate(pattern):
                dur_b = BEAT * (0.85 if not is_chorus else 0.65)
                note = bass_note + (12 if is_chorus and j % 2 == 1 else 0)
                bs = make_bass(note, dur_b)
                add_stereo(music, bt + st * BEAT, bs, bs, 0.28 if is_chorus else 0.23)

        # Sparkling 16th-note Pluck Arp
        if (2 <= bar < 20) and not (bar == 14):
            arp_gain = 0.13 if is_chorus else 0.09
            for s16 in range(16):
                if s16 % 4 == 0 or s16 % 3 == 1 or is_chorus:
                    mn = arp_pool[(s16 + bar * 2) % len(arp_pool)]
                    plk = make_pluck(mn, 0.32)
                    pan = 0.25 + 0.5 * ((s16 % 4) / 3.0)
                    add_stereo(music, bt + s16 * BEAT * 0.25, plk * (1 - pan), plk * pan, arp_gain)

        # Drums + sidechain envelope
        for b_i in range(4):
            t_b = bt + b_i * BEAT
            if has_kick:
                add_stereo(drums, t_b, kick, kick, 0.52)
                idx = int(round(t_b * SR))
                sc_len = min(int(0.22 * SR), N - idx)
                if sc_len > 0:
                    t_sc = np.arange(sc_len) / SR
                    duck = 1.0 - 0.58 * np.exp(-t_sc / 0.085)
                    sidechain[idx:idx + sc_len] = np.minimum(sidechain[idx:idx + sc_len], duck)
            if has_snare and b_i in (1, 3):
                add_stereo(drums, t_b, snare * 0.9, snare * 1.05, 0.26 if is_chorus else 0.20)
            if (bar >= 1 and not is_break and not is_end):
                for sub in range(4):
                    if sub == 0:
                        continue
                    oh = (b_i == 3 and sub == 2 and is_chorus)
                    hat = make_hat(oh, seed=10 + bar * 16 + b_i * 4 + sub)
                    vel = 0.11 if sub == 2 else 0.06
                    if is_chorus:
                        vel *= 1.35
                    pan = 0.42 if sub % 2 == 0 else 0.58
                    add_stereo(drums, t_b + sub * BEAT * 0.25, hat * (1 - pan), hat * pan, vel)

        # Snare fill before Chorus (bar 7) & Climax (bar 16)
        if bar in (7, 16):
            for k in range(4):
                add_stereo(drums, bt + (3.0 + k * 0.25) * BEAT, snare, snare, 0.10 + k * 0.04)

    # ── Synced Tactile SFX
    # 1. Box opens at T0 (3.75s)
    for j, mn in enumerate((65, 72, 77, 84)):
        ch = make_chime(mn, 1.8)
        add_stereo(sfx, T0 + j * 0.045, ch * 0.6, ch * 0.8, 0.14)
    add_stereo(sfx, T0 - 0.08, make_whoosh(0.45, 300, 3200, 12), None, 0.14)

    # 2. Shift drop clips flying in (Scene 2: Bar 2..4 -> 7.5s..11.25s)
    for j, (ts, mn) in enumerate(((8.45, 77), (8.92, 80), (9.39, 84))):
        ch = make_chime(mn, 0.7)
        add_stereo(sfx, ts, ch * (0.8 - j * 0.15), ch * (0.4 + j * 0.2), 0.16)
    add_stereo(sfx, 10.10, make_chime(89, 1.1), None, 0.18)

    # 3. Dive through glass (Bar 5 -> 13.125s)
    add_stereo(sfx, 13.05, make_whoosh(0.6, 140, 2200, 21), None, 0.22)

    # 4. Library Chorus Impact (Bar 8 -> 18.75s)
    add_stereo(sfx, 18.75, make_chime(77, 1.5), None, 0.16)

    # 5. Asset Drawer Slide & Snap (Bar 11.5 -> 25.3s & 28.1s)
    add_stereo(sfx, 25.30, make_whoosh(0.35, 500, 4200, 31), None, 0.12)
    add_stereo(sfx, 28.12, make_chime(84, 0.8), None, 0.14)

    # 6. Finale Resolution Chime (Bar 20 -> 41.25s)
    for j, mn in enumerate((65, 72, 79, 84)):
        ch = make_chime(mn, 2.8)
        add_stereo(sfx, 41.25 + j * 0.06, ch, ch, 0.12)

    # Apply sidechain to music + wet reverb
    music[:, 0] *= sidechain
    music[:, 1] *= sidechain
    music_wet = stereo_delay_reverb(music)
    sfx_wet = stereo_delay_reverb(sfx)

    mix = drums + music_wet + sfx_wet

    # Gentle fade out from 44.0 to 45.5s
    t_all = np.arange(N) / SR
    fade_out = np.clip((45.4 - t_all) / 1.4, 0.0, 1.0)
    mix[:, 0] *= fade_out
    mix[:, 1] *= fade_out

    # Mastering soft saturation + normalization to -1.0 dBFS peak
    mix = np.tanh(mix * 1.15)
    peak = np.max(np.abs(mix))
    if peak > 0:
        mix = mix / peak * 0.89

    pcm = (np.clip(mix, -1.0, 1.0) * 32767.0).astype(np.int16)
    os.makedirs(os.path.dirname(OUT_WAV), exist_ok=True)
    with wave.open(OUT_WAV, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    print(f"wrote {OUT_WAV} ({DURATION:.2f}s, peak={peak:.3f})")


if __name__ == "__main__":
    build()
