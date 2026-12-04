"""Cover background: a flowing landscape of glowing points (a 3D point cloud) on a deep night-blue sky.

Output: fig/cover_bg.jpg, a full A4 page at 200 dpi.
"""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

import sys

W, H = 1654, 2339
SS = 2
OUT = os.path.join(os.path.dirname(__file__), "fig", "cover_bg.jpg")
if len(sys.argv) == 4:                     # e.g. 1920 1080 fig/video_bg.jpg (title card of the demo video)
    W, H, OUT = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]


def lerp(a, b, t):
    return a + (b - a) * t


def main():
    rng = np.random.default_rng(4)
    w, h = W * SS, H * SS

    # sky: vertical gradient + soft glows
    yy, xx = np.mgrid[0:H, 0:W] / np.array([H, W])[:, None, None]
    top, bottom = np.array([22, 24, 32.0]), np.array([44, 48, 62.0])
    sky = lerp(top, bottom, yy[..., None] ** 1.3)
    for cx, cy, r, col, k in [(0.75, 0.55, 0.55, (45, 212, 191), 0.12),
                              (0.15, 0.70, 0.50, (167, 139, 250), 0.10),
                              (0.85, 0.12, 0.35, (251, 191, 36), 0.06)]:
        d = np.hypot(xx - cx, (yy - cy) * H / W) / r
        sky += np.clip(1 - d, 0, 1)[..., None] ** 2 * np.array(col) * k
    img = Image.fromarray(np.clip(sky, 0, 255).astype(np.uint8)).resize((w, h), Image.BICUBIC).convert("RGBA")

    # wave surface of points, seen in perspective
    gx, gz = np.meshgrid(np.linspace(-4.2, 4.2, 330), np.geomspace(0.9, 14, 170))
    gx = gx + rng.normal(0, 0.006, gx.shape)
    y = (0.42 * np.sin(1.1 * gx + 0.45 * gz) + 0.28 * np.cos(0.7 * gz - 0.8 * gx)
         + 0.12 * np.sin(2.3 * gx - 0.3 * gz))
    cam_h, f = 1.55, 0.95 * w
    horizon = 0.50 * h
    tilt = 0.18                                   # camera looks slightly down
    u = w / 2 + f * gx / gz
    v = horizon + f * ((cam_h - y) / gz - tilt)

    cyan, blue, violet, amber = map(np.array, [(153, 246, 228), (203, 213, 225), (196, 181, 253), (253, 224, 71)])
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    order = np.argsort(-gz.ravel())                # far first
    U, V, Z, Y, X = u.ravel(), v.ravel(), gz.ravel(), y.ravel(), gx.ravel()
    for i in order:
        if not (-20 < U[i] < w + 20 and -20 < V[i] < h + 20):
            continue
        near = np.clip(1.4 / Z[i], 0, 1)
        t = np.clip((X[i] + 4.2) / 8.4, 0, 1)
        col = lerp(cyan, violet, t) if t < 0.5 else lerp(blue, violet, (t - 0.5) * 2)
        col = lerp(col, amber, np.clip((Y[i] - 0.55) * 2.2, 0, 1) * 0.8)   # warm crests
        r = (0.7 + 4.2 * near) * SS
        a = int(255 * 0.7 * np.clip(0.12 + 0.9 * near, 0, 1))
        d.ellipse([U[i] - r, V[i] - r, U[i] + r, V[i] + r], fill=tuple(col.astype(int)) + (a,))

    halo = layer.filter(ImageFilter.GaussianBlur(7 * SS))
    img = Image.alpha_composite(img, halo)
    img = Image.alpha_composite(img, layer)

    # a few faint stars in the sky
    d = ImageDraw.Draw(img)
    for _ in range(180):
        x, yv = rng.random() * w, rng.random() * horizon * 0.95
        r = rng.random() * 1.6 * SS + 0.5
        d.ellipse([x - r, yv - r, x + r, yv + r], fill=(200, 230, 255, int(40 + 120 * rng.random())))

    img.convert("RGB").resize((W, H), Image.LANCZOS).save(OUT, quality=92)
    print("écrit :", OUT)


if __name__ == "__main__":
    main()
