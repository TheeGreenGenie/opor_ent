"""Trace the nine dancers from african_dancers.webp into jointed, animated SVGs.

    pip install pillow numpy scipy vtracer
    python scripts/trace-dancers.py

Each figure gets a hand-placed skeleton (bones in source-pixel coordinates). Every pixel of
the figure is assigned to its nearest bone, so the art splits into pieces (torso, head,
upper arm, forearm, thigh, shin, plus skirt/drum by colour). Each piece is upscaled and
traced to vector paths, then nested into groups whose transform-origin is the joint, and a
small embedded stylesheet swings every joint around its traced pose on the beat.
Output: public/img/dancers/d1.svg ... d9.svg
"""
from pathlib import Path
import re

import numpy as np
from PIL import Image, ImageDraw
import vtracer
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "african_dancers.webp"
OUT = ROOT / "public" / "img" / "dancers"
K = 4  # upscale before tracing
PALETTE = 10  # colours per figure after flattening
SKIN = np.array([38, 24, 21], dtype=float)  # deep brown-black silhouette
BPM = 112
BEAT = 60 / BPM

# Skeletons: (x, y) in source pixels.  torso = pelvis -> neck; head = neck -> crown.
# Arms: shoulder, elbow, hand.  Legs: hip, knee, foot.  Boxes: (x0, y0, x1, y1) where
# coloured (non-skin) pixels belong to the skirt / drum piece.
FIGS = [
    dict(cell=(52, 8, 160, 158), torso=((85, 76), (98, 44)), head=((99, 42), (97, 16)),
         armA=((96, 48), (118, 50), (142, 34)), armB=((94, 52), (106, 66), (133, 57)),
         legA=((86, 80), (106, 82), (92, 108)), legB=((84, 82), (91, 112), (68, 146)),
         skirt=(62, 64, 102, 104), drum=(108, 68, 150, 125), style="drummer"),
    dict(cell=(190, 8, 278, 168), torso=((229, 80), (225, 46)), head=((225, 45), (222, 31)),
         armA=((218, 46), (202, 28), (237, 15)), armB=((232, 52), (250, 72), (266, 49)),
         legA=((226, 84), (203, 83), (219, 112)), legB=((232, 86), (220, 120), (232, 160)),
         skirt=(214, 74, 258, 112), style="wave"),
    dict(cell=(328, 14, 412, 168), torso=((367, 88), (353, 57)), head=((352, 56), (342, 36)),
         armA=((356, 56), (372, 47), (378, 22)), armB=((360, 62), (378, 66), (395, 44)),
         legA=((378, 100), (400, 100), (381, 140)), legB=((368, 104), (372, 130), (363, 160)),
         skirt=(346, 80, 402, 122), style="wave"),
    dict(cell=(55, 163, 140, 304), torso=((73, 220), (88, 186)), head=((88, 185), (90, 166)),
         armA=((88, 190), (100, 202), (118, 174)), armB=((86, 196), (97, 214), (128, 198)),
         legA=((80, 225), (105, 230), (91, 270)), legB=((70, 228), (72, 268), (87, 302)),
         skirt=(58, 212, 118, 258), style="stomp"),
    dict(cell=(193, 172, 268, 296), torso=((240, 244), (222, 222)), head=((222, 222), (200, 205)),
         armA=((226, 220), (241, 192), (216, 178)), armB=((225, 222), (214, 228), (206, 240)),
         legA=((232, 262), (205, 280), (199, 292)), legB=((248, 262), (262, 278), (262, 292)),
         skirt=(216, 238, 272, 288), style="squat"),
    dict(cell=(328, 176, 422, 306), torso=((369, 240), (377, 200)), head=((378, 200), (382, 180)),
         armA=((362, 208), (345, 212), (332, 245)), armB=((380, 208), (394, 231), (418, 214)),
         legA=((366, 255), (361, 276), (364, 292)), legB=((378, 255), (390, 272), (406, 303)),
         skirt=(348, 228, 398, 268), style="run"),
    dict(cell=(55, 305, 140, 462), torso=((95, 368), (88, 340)), head=((88, 340), (84, 318)),
         armA=((100, 337), (122, 333), (132, 309)), armB=((80, 344), (66, 349), (59, 372)),
         legA=((85, 385), (68, 402), (84, 428)), legB=((100, 400), (107, 428), (112, 456)),
         skirt=(66, 360, 134, 432), style="wave"),
    dict(cell=(195, 305, 268, 456), torso=((228, 372), (225, 342)), head=((225, 341), (214, 320)),
         armA=((228, 342), (238, 328), (252, 311)), armB=((232, 348), (248, 358), (263, 340)),
         legA=((220, 380), (212, 420), (200, 453)), legB=((235, 382), (252, 402), (239, 448)),
         skirt=(203, 360, 262, 402), style="wave"),
    dict(cell=(335, 305, 418, 462), torso=((382, 372), (372, 338)), head=((372, 336), (364, 312)),
         armA=((366, 340), (347, 337), (343, 311)), armB=((382, 336), (405, 345), (410, 380)),
         legA=((372, 380), (352, 396), (365, 430)), legB=((386, 382), (372, 404), (384, 456)),
         skirt=(358, 360, 416, 398), style="wave"),
]

# Joint swing amplitudes (degrees, either side of the traced pose) and phase (fraction of
# the cycle) per dance style. Cycle = 2 beats unless noted.
STYLES = {
    "wave":    dict(tor=(4, 0), hd=(7, .25, 1), sk=(7, .5), aAu=(16, 0), aAf=(22, .15), aBu=(16, .5), aBf=(22, .65),
                    lAt=(10, 0), lAs=(12, .1), lBt=(5, .5), lBs=(6, .6)),
    "stomp":   dict(tor=(4, 0), hd=(6, .25, 1), sk=(8, .5), aAu=(12, 0, 1), aAf=(18, .1, 1), aBu=(12, .5, 1), aBf=(18, .6, 1),
                    lAt=(16, 0), lAs=(18, .1), lBt=(4, .5), lBs=(5, .5)),
    "squat":   dict(tor=(6, 0), hd=(8, .25, 1), sk=(5, .5), aAu=(20, 0), aAf=(26, .15), aBu=(14, .5), aBf=(20, .6),
                    lAt=(6, 0), lAs=(6, .5), lBt=(6, .5), lBs=(6, 0)),
    "run":     dict(tor=(4, 0), hd=(6, .25, 1), sk=(8, .5), aAu=(18, 0), aAf=(16, .1), aBu=(18, .5), aBf=(16, .6),
                    lAt=(12, .5), lAs=(14, .6), lBt=(12, 0), lBs=(14, .1)),
    "drummer": dict(tor=(3, 0), hd=(8, .25, 1), sk=(6, .5), aAu=(8, 0, 1), aAf=(16, .05, 1), aBu=(8, .5, 1), aBf=(16, .55, 1),
                    lAt=(10, 0, 1), lAs=(8, .1, 1), lBt=(3, .5), lBs=(3, .5)),
}
RADIUS = dict(tor=7, hd=6.5, aAu=2.6, aAf=2.2, aBu=2.6, aBf=2.2, lAt=3.6, lAs=2.6, lBt=3.6, lBs=2.6)
CAP = dict(aAu=1.3, aAf=1.1, aBu=1.3, aBf=1.1, lAt=0, lAs=1.5, lBt=0, lBs=1.5, hd=0)


def seg_dist(px, py, a, b):
    ax, ay = a
    bx, by = b
    vx, vy = bx - ax, by - ay
    t = np.clip(((px - ax) * vx + (py - ay) * vy) / max(vx * vx + vy * vy, 1e-6), 0, 1)
    return np.hypot(px - (ax + t * vx), py - (ay + t * vy))


def trace(rgba):
    h, w = rgba.shape[:2]
    pixels = [tuple(int(v) for v in p) for p in rgba.reshape(-1, 4)]
    svg = vtracer.convert_pixels_to_svg(
        pixels, size=(w, h), colormode="color", hierarchical="stacked", mode="spline",
        filter_speckle=14, color_precision=6, layer_difference=16, corner_threshold=60,
        length_threshold=4.0, max_iterations=10, splice_threshold=45, path_precision=1,
    )
    return "".join(re.findall(r"<path[^>]*/>", svg))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    src = np.asarray(Image.open(SRC).convert("RGB")).astype(float)
    # Shared palette: k-means over the clothing colours of all nine figures, plus the skin.
    global PAL
    body = src[:466]
    clothes = body[(body.max(axis=2) - body.min(axis=2) > 60) & (body.max(axis=2) > 110)]
    from scipy.cluster.vq import kmeans2
    centres, _ = kmeans2(clothes, PALETTE, seed=7, minit="++")
    PAL = np.vstack([SKIN, centres, [[246, 236, 214]]])
    for n, f in enumerate(FIGS, 1):
        x0, y0, x1, y1 = f["cell"]
        crop = src[y0:y1, x0:x1]
        dark = 255 - crop.min(axis=2)
        alpha = np.clip((dark - 12) / 40, 0, 1)
        skin = crop.max(axis=2) < 95  # the near-black silhouette
        sat = crop.max(axis=2) - crop.min(axis=2)
        coloured = (~skin) & (sat > 40)
        skin_rgb = np.median(crop[skin & (alpha > 0.9)], axis=0) if (skin & (alpha > .9)).any() else np.array([42, 28, 24])

        # Edge pixels are blended with the white page: take their colour from the nearest
        # solid interior pixel instead, and paint the whole silhouette one deep skin tone.
        solid_px = alpha > 0.92
        _, (iy, ix) = ndimage.distance_transform_edt(~solid_px, return_indices=True)
        rgb = crop[iy, ix]
        skin_all = rgb.max(axis=2) < 110
        rgb[skin_all] = SKIN
        rgba = np.dstack([rgb, alpha * 255])

        bones = dict(
            tor=f["torso"], hd=f["head"],
            aAu=(f["armA"][0], f["armA"][1]), aAf=(f["armA"][1], f["armA"][2]),
            aBu=(f["armB"][0], f["armB"][1]), aBf=(f["armB"][1], f["armB"][2]),
            lAt=(f["legA"][0], f["legA"][1]), lAs=(f["legA"][1], f["legA"][2]),
            lBt=(f["legB"][0], f["legB"][1]), lBs=(f["legB"][1], f["legB"][2]),
        )
        names = list(bones)
        W, H = (x1 - x0) * K, (y1 - y0) * K
        big = lambda arr: np.asarray(Image.fromarray(arr.astype(np.uint8)).resize((W, H), Image.LANCZOS))
        smooth_mask = lambda m: np.asarray(Image.fromarray((m * 255).astype(np.uint8)).resize((W, H), Image.BILINEAR)) > 127
        big_rgba = np.dstack([big(rgba[..., i]) for i in range(4)]).astype(float)

        # Ownership computed at full resolution so piece borders are smooth curves.
        yy, xx = np.mgrid[0:H, 0:W].astype(float)
        xx = x0 + (xx + 0.5) / K
        yy = y0 + (yy + 0.5) / K
        dists = np.stack([seg_dist(xx, yy, *bones[k]) - RADIUS[k] for k in names])
        own_big = np.array(names)[np.argmin(dists, axis=0)].astype("<U4")
        coloured_big = smooth_mask(coloured)
        skin_big = smooth_mask(skin)

        def in_box(b):
            return (xx >= b[0]) & (xx <= b[2]) & (yy >= b[1]) & (yy <= b[3])

        if "skirt" in f:
            own_big[in_box(f["skirt"]) & coloured_big] = "sk"
        if "drum" in f:
            own_big[in_box(f["drum"]) & ~skin_big] = "drum"

        # Flatten to the shared palette with hard edges: clean flat-vector shapes, few paths.
        solid = big_rgba[..., 3] > 128
        flat = big_rgba[..., :3].reshape(-1, 3)
        idx = np.argmin(((flat[:, None, :] - PAL[None, :, :]) ** 2).sum(axis=2), axis=1).reshape(H, W)
        # Soft shading / rim highlights on the silhouette trace as jagged tan lines and brown
        # blotches: fold every muted palette colour into skin on body pieces. Torso keeps its
        # white body paint; skirts, head and drum keep everything.
        muted = np.where((PAL.max(axis=1) - PAL.min(axis=1)) < 100)[0]
        cream = len(PAL) - 1
        limb = np.isin(own_big, ["aAu", "aAf", "aBu", "aBf", "lAt", "lAs", "lBt", "lBs"])
        torso = own_big == "tor"
        fold = np.isin(idx, muted)
        idx[limb & fold] = 0
        idx[torso & fold & (idx != cream)] = 0
        big_rgba[..., :3] = PAL[idx]
        big_rgba[..., 3] = np.where(solid, 255, 0)

        def piece(name):
            out = big_rgba.copy()
            out[..., 3] *= (own_big == name)
            img = Image.fromarray(out.astype(np.uint8), "RGBA")
            # joint cap so a rotating limb never opens a gap at its pivot
            if CAP.get(name):
                px, py = bones[name][0]
                sx, sy = int(px - x0), int(py - y0)
                if 0 <= sy < skin.shape[0] and 0 <= sx < skin.shape[1] and skin[max(sy - 1, 0):sy + 2, max(sx - 1, 0):sx + 2].any():
                    r = CAP[name] * K
                    ImageDraw.Draw(img).ellipse([(px - x0) * K - r, (py - y0) * K - r, (px - x0) * K + r, (py - y0) * K + r],
                                                fill=tuple(int(v) for v in SKIN) + (255,))
            return trace(np.asarray(img))

        P = lambda name: piece(name)
        o = lambda name: f"{(bones[name][0][0] - x0) * K:.0f}px {(bones[name][0][1] - y0) * K:.0f}px"
        g = lambda name, inner: f'<g class="{name}" style="transform-origin:{o(name)}">{inner}</g>'
        sk_origin = f"{(f['torso'][0][0] - x0) * K:.0f}px {(f['torso'][0][1] - y0) * K:.0f}px"

        body = (
            (f'<g class="drum">{P("drum")}</g>' if "drum" in f else "")
            + g("lBt", P("lBt") + g("lBs", P("lBs")))
            + g("lAt", P("lAt") + g("lAs", P("lAs")))
            + g("tor",
                P("tor")
                + f'<g class="sk" style="transform-origin:{sk_origin}">{P("sk")}</g>'
                + g("hd", P("hd"))
                + g("aBu", P("aBu") + g("aBf", P("aBf")))
                + g("aAu", P("aAu") + g("aAf", P("aAf"))))
        )

        st = STYLES[f["style"]]
        css = [
            f"g{{transform-box:view-box}}",
            f"@keyframes s{{0%,100%{{transform:rotate(calc(var(--a)*-1deg))}}50%{{transform:rotate(calc(var(--a)*1deg))}}}}",
            f"@keyframes b{{0%,100%{{transform:translateY(0)}}45%{{transform:translateY({K * 2}px)}}}}",
            f".fig{{animation:b {BEAT:.3f}s ease-in-out infinite;transform-origin:50% 100%}}",
            f"@media (prefers-reduced-motion:reduce){{*{{animation:none!important}}}}",
        ]
        for name, spec in st.items():
            amp, phase, *beats = spec
            dur = BEAT * (beats[0] if beats else 2)
            css.append(f".{name}{{--a:{amp};animation:s {dur:.3f}s ease-in-out {-phase * dur:.3f}s infinite}}")
        w, h = (x1 - x0) * K, (y1 - y0) * K
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
               f'<style>{"".join(css)}</style><g class="fig">{body}</g></svg>')
        (OUT / f"d{n}.svg").write_text(svg, encoding="utf-8")
        print(f"d{n}.svg  {len(svg) // 1024} KB  ({f['style']})")


if __name__ == "__main__":
    main()
