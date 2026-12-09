"""Generate 6 cinematic 30-frame 16:9 B-roll clip sequences for ClipDen's promo film."""
import os
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CLIPS_DIR = os.path.join(ROOT, "assets", "clips")
W, H = 640, 360
N_FRAMES = 30


def save_seq(name, fn):
    out = os.path.join(CLIPS_DIR, name)
    os.makedirs(out, exist_ok=True)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    u = xx / W
    v = yy / H
    rng = np.random.default_rng(hash(name) & 0xFFFFFFFF)
    grain_base = rng.normal(0, 1, (H, W, 1)).astype(np.float32)
    for f in range(N_FRAMES):
        p = f / N_FRAMES
        rgb = fn(u, v, p)
        # Subtle temporal film grain + soft vignette
        g = np.roll(grain_base, (f * 37, f * 53), axis=(0, 1)) * 0.018
        vig = 1.0 - 0.28 * (((u - 0.5) * 1.15) ** 2 + ((v - 0.5) * 1.15) ** 2)
        rgb = np.clip((rgb + g) * vig[..., None], 0.0, 1.0)
        img = Image.fromarray((rgb * 255).astype(np.uint8), "RGB")
        img.save(os.path.join(out, f"{f + 1:04d}.jpg"), quality=93)
    print(f"generated {name} ({N_FRAMES} frames)")


def clip_sunset(u, v, p):
    # Warm sunset sky over layered alpine silhouettes with slow drone pan
    sun_x = 0.62 + 0.03 * np.sin(p * np.tau if hasattr(np, "tau") else p * 2 * np.pi)
    sun_y = 0.36 - 0.015 * p
    d = np.hypot((u - sun_x) * 1.77, v - sun_y)

    sky_top = np.array([0.07, 0.11, 0.24], dtype=np.float32)
    sky_mid = np.array([0.55, 0.26, 0.36], dtype=np.float32)
    sky_hor = np.array([0.98, 0.62, 0.32], dtype=np.float32)
    t1 = np.clip(v / 0.55, 0, 1)[..., None]
    sky = sky_top * (1 - t1) + sky_mid * t1
    t2 = np.clip((v - 0.25) / 0.45, 0, 1)[..., None]
    sky = sky * (1 - t2) + sky_hor * t2

    # Sun disc + atmospheric bloom
    glow = np.exp(-d * 4.5)[..., None] * np.array([1.15, 0.78, 0.45], dtype=np.float32)
    core = np.exp(-(d / 0.06) ** 2)[..., None] * np.array([1.0, 0.95, 0.85], dtype=np.float32)
    col = sky + glow * 0.65 + core

    # Layered misty mountain ridges panning gently
    layers = [
        (0.56, 0.07, 1.6, 0.06, [0.16, 0.11, 0.20]),
        (0.66, 0.08, 2.3, 0.11, [0.10, 0.08, 0.15]),
        (0.77, 0.09, 3.1, 0.18, [0.05, 0.05, 0.09]),
    ]
    for base_y, amp, freq, spd, mcol in layers:
        x_s = u + p * spd
        ridge = base_y - amp * (
            0.6 * np.sin(x_s * freq * 6.28 + 0.5)
            + 0.3 * np.sin(x_s * freq * 13.7 + 1.8)
            + 0.12 * np.cos(x_s * freq * 27.0)
        )
        mask = np.clip((v - ridge) * 140.0, 0.0, 1.0)[..., None]
        mist = np.exp(-np.maximum(v - ridge, 0) * 14.0)[..., None] * 0.16
        mc = np.array(mcol, dtype=np.float32) + mist * np.array([0.9, 0.55, 0.4], dtype=np.float32)
        col = col * (1 - mask) + mc * mask
    return col


def clip_neon(u, v, p):
    # Moody rainy cyberpunk alley with drifting cyan & coral bokeh and wet street reflections
    col = np.zeros((H, W, 3), dtype=np.float32)
    col[..., 0] = 0.03 + 0.04 * (1 - v)
    col[..., 1] = 0.05 + 0.08 * np.sin(v * 3.14)
    col[..., 2] = 0.10 + 0.10 * (1 - v)

    # Vertical neon sign bars
    signs = [
        (0.20, 0.32, 0.025, 0.24, [0.02, 0.88, 0.95]),
        (0.48, 0.28, 0.018, 0.20, [1.0, 0.36, 0.25]),
        (0.76, 0.35, 0.030, 0.26, [0.15, 0.72, 1.0]),
        (0.84, 0.24, 0.015, 0.16, [0.35, 0.85, 0.42]),
    ]
    for sx, sy, sw, sh, sc in signs:
        sx_m = sx + 0.015 * np.sin(p * 2 * np.pi + sx * 10)
        dx = np.maximum(np.abs(u - sx_m) - sw, 0)
        dy = np.maximum(np.abs(v - sy) - sh, 0)
        dist = np.hypot(dx * 1.77, dy)
        col += np.exp(-dist * 16.0)[..., None] * np.array(sc, dtype=np.float32) * 0.85
        col += np.exp(-dist * 65.0)[..., None] * np.array([1.0, 0.98, 0.96], dtype=np.float32) * 0.55

    # Wet asphalt reflection (v > 0.58)
    wet = np.clip((v - 0.56) * 18.0, 0, 1)[..., None]
    ripple = 0.015 * np.sin(v * 90 + p * 2 * np.pi) + 0.008 * np.cos(u * 60 - p * 4 * np.pi)
    ref = np.zeros_like(col)
    for sx, sy, sw, sh, sc in signs:
        dx = np.abs(u - sx + ripple)
        ref += np.exp(-dx * 14.0)[..., None] * np.array(sc, dtype=np.float32) * (0.45 + 0.35 * np.sin(v * 70 + p * 6.28)[..., None])
    col = col * (1 - wet * 0.6) + ref * wet * 0.75

    # Drifting out-of-focus bokeh circles
    rng = np.random.default_rng(42)
    for _ in range(14):
        bx = (rng.random() + p * 0.12 * (0.5 + rng.random())) % 1.2 - 0.1
        by = rng.random() * 0.65
        br = 0.025 + rng.random() * 0.035
        bc = np.array([0.05, 0.9, 1.0] if rng.random() > 0.45 else [1.0, 0.45, 0.35], dtype=np.float32)
        bd = np.hypot((u - bx) * 1.77, v - by)
        bok = np.clip(1.0 - np.abs(bd - br * 0.8) / (br * 0.35), 0, 1) * 0.18 + (bd < br).astype(np.float32) * 0.08
        col += bok[..., None] * bc

    # Diagonal rain streaks
    rain_coord = (u * 28 + v * 6 - p * 8.0) % 1.0
    rain = np.exp(-((rain_coord - 0.5) * 32) ** 2) * np.clip(np.sin(v * 40 + u * 20 - p * 12.56), 0, 1)
    col += rain[..., None] * np.array([0.45, 0.75, 0.9], dtype=np.float32) * 0.18
    return col


def clip_ocean(u, v, p):
    # Deep rolling ocean swell with moonlit specular highlights
    tau = 2 * np.pi
    col = np.zeros((H, W, 3), dtype=np.float32)
    # Night marine sky
    sky = np.array([0.03, 0.08, 0.14], dtype=np.float32) * (1 - v[..., None]) + np.array([0.08, 0.25, 0.36], dtype=np.float32) * v[..., None]
    moon = np.exp(-np.hypot((u - 0.52) * 1.77, v - 0.22) * 7.0)[..., None] * np.array([0.55, 0.88, 0.98], dtype=np.float32)
    col += sky + moon * 0.7

    # Animated wave crests
    for k in range(8):
        yk = 0.38 + k * 0.085
        amp = 0.012 + k * 0.003
        phase = p * tau + k * 1.1
        crest = yk + amp * np.sin(u * 9.0 + phase) + amp * 0.45 * np.cos(u * 19.0 - phase * 1.3)
        below = np.clip((v - crest) * 120.0, 0, 1)[..., None]
        depth = np.clip((v - crest) * 6.0, 0, 1)[..., None]
        wave_col = np.array([0.04, 0.36, 0.48], dtype=np.float32) * (1 - depth) + np.array([0.01, 0.09, 0.16], dtype=np.float32) * depth
        # Specular shimmer near center path
        spec = np.exp(-((u - 0.52) * 4.5) ** 2) * np.exp(-np.abs(v - crest) * 55.0)
        wave_col += spec[..., None] * np.array([0.65, 0.96, 1.0], dtype=np.float32) * 0.85
        col = col * (1 - below) + wave_col * below
    return col


def clip_studio(u, v, p):
    # Minimal architectural concrete & warm sunbeams sweeping across louvers
    tau = 2 * np.pi
    base = np.array([0.11, 0.12, 0.13], dtype=np.float32)
    grad = (0.65 + 0.35 * (1 - u))[..., None] * (0.7 + 0.3 * (1 - v))[..., None]
    col = base * grad

    # Diagonal sunbeam slats drifting across wall
    shift = p * 0.35
    beam_pos = (u * 0.85 + v * 0.55 - shift)
    slats = 0.5 + 0.5 * np.sin(beam_pos * 22.0)
    slats = np.clip((slats - 0.28) * 3.2, 0, 1)
    envelope = np.exp(-((u - 0.52 + 0.08 * np.sin(p * tau)) * 2.1) ** 2) * np.exp(-((v - 0.45) * 1.8) ** 2)
    warm = np.array([0.98, 0.84, 0.68], dtype=np.float32)
    col += (slats * envelope)[..., None] * warm * 0.72
    # Crisp architectural shadow divider line
    arch = np.clip((u * 0.3 + v - 0.92) * 60, 0, 1)[..., None]
    col = col * (1 - 0.45 * arch)
    return col


def clip_aurora(u, v, p):
    # Emerald (#5AD363) & Cyan (#03DFEF) aurora borealis curtains over dark mountain ridge
    tau = 2 * np.pi
    col = np.array([0.02, 0.04, 0.08], dtype=np.float32) * (1 - v[..., None]) + np.array([0.04, 0.12, 0.18], dtype=np.float32) * v[..., None]

    # Stars
    rng = np.random.default_rng(7)
    for _ in range(45):
        sx, sy = rng.random(), rng.random() * 0.65
        d = np.hypot((u - sx) * 1.77, v - sy)
        col += np.exp(-d * 320.0)[..., None] * 0.8

    # Sweeping aurora ribbons
    wave1 = 0.34 + 0.09 * np.sin(u * 5.2 + p * tau) + 0.04 * np.cos(u * 11.0 - p * tau)
    band1 = np.exp(-np.maximum(wave1 - v, 0) * 6.5) * np.exp(-np.maximum(v - wave1, 0) * 28.0)
    shimmer = 0.65 + 0.35 * np.sin(u * 38 + p * tau * 2)
    col += (band1 * shimmer)[..., None] * np.array([0.28, 0.85, 0.45], dtype=np.float32) * 0.95

    wave2 = 0.44 + 0.08 * np.cos(u * 4.5 - p * tau)
    band2 = np.exp(-np.maximum(wave2 - v, 0) * 8.0) * np.exp(-np.maximum(v - wave2, 0) * 32.0)
    col += (band2 * shimmer)[..., None] * np.array([0.02, 0.86, 0.95], dtype=np.float32) * 0.75

    # Silhouette ridge
    ridge = 0.76 - 0.07 * np.sin(u * 7.5 + 1.2) - 0.03 * np.cos(u * 19.0)
    mask = np.clip((v - ridge) * 160.0, 0, 1)[..., None]
    col = col * (1 - mask) + np.array([0.015, 0.025, 0.035], dtype=np.float32) * mask
    return col


def clip_macro(u, v, p):
    # Liquid glass & turquoise-sapphire refracting caustics
    tau = 2 * np.pi
    t = p * tau
    a = np.sin(u * 7.0 + t + np.cos(v * 5.0 - t))
    b = np.cos(v * 8.0 - t + np.sin(u * 6.0 + t))
    caustic = np.exp(-np.abs(a + b) * 3.8)
    caustic2 = np.exp(-np.abs(np.sin(u * 11 - t) - np.cos(v * 9 + t)) * 4.5)
    bg = np.array([0.03, 0.11, 0.18], dtype=np.float32) + v[..., None] * np.array([0.02, 0.06, 0.12], dtype=np.float32)
    col = bg + caustic[..., None] * np.array([0.04, 0.85, 0.94], dtype=np.float32) * 0.85
    col += caustic2[..., None] * np.array([0.32, 0.83, 0.45], dtype=np.float32) * 0.5
    return col


if __name__ == "__main__":
    save_seq("c-sunset", clip_sunset)
    save_seq("c-neon", clip_neon)
    save_seq("c-ocean", clip_ocean)
    save_seq("c-studio", clip_studio)
    save_seq("c-aurora", clip_aurora)
    save_seq("c-macro", clip_macro)
