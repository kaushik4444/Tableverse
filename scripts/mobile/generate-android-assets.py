#!/usr/bin/env python3
"""Generate Android launcher icons and splash images from the web brand PNGs.

Run from the repository root:  python3 scripts/mobile/generate-android-assets.py
Inputs:  public/brand/png/{app-icon-maskable-512,mark-512,lockup-on-dark-1200}.png
Outputs: android/app/src/main/res/{mipmap-*,drawable-*}  (overwrites template files)
"""
import os
from PIL import Image

BRAND_BG = (0x14, 0x3F, 0x2E)       # matches the maskable icon's background
SPLASH_BG = (0x0C, 0x1F, 0x18)      # Tableverse dark background
ROOT = os.path.join(os.path.dirname(__file__), "..", "..")
BRAND = os.path.join(ROOT, "public", "brand", "png")
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")

LEGACY = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
FOREGROUND = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}
SPLASH_LAND = {"mdpi": (480, 320), "hdpi": (800, 480), "xhdpi": (1280, 720),
               "xxhdpi": (1600, 960), "xxxhdpi": (1920, 1280)}
SPLASH_PORT = {"mdpi": (320, 480), "hdpi": (480, 800), "xhdpi": (720, 1280),
               "xxhdpi": (960, 1600), "xxxhdpi": (1280, 1920)}


def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)


def main():
    maskable = Image.open(os.path.join(BRAND, "app-icon-maskable-512.png")).convert("RGB")
    mark = Image.open(os.path.join(BRAND, "mark-512.png")).convert("RGBA")
    lockup = Image.open(os.path.join(BRAND, "lockup-on-dark-1200.png")).convert("RGBA")

    for density, px in LEGACY.items():
        icon = maskable.resize((px, px), Image.LANCZOS)
        d = os.path.join(RES, f"mipmap-{density}")
        save(icon, os.path.join(d, "ic_launcher.png"))
        save(icon, os.path.join(d, "ic_launcher_round.png"))

    for density, px in FOREGROUND.items():
        canvas = Image.new("RGBA", (px, px), (0, 0, 0, 0))
        # The mark's opaque pixels reach 0.48 of its own size. At 60% of the 108dp canvas that is
        # 0.288 of the canvas, inside the 66dp (0.306) safe circle, so round launchers do not clip it.
        inner = round(px * 0.60)
        m = mark.resize((inner, inner), Image.LANCZOS)
        canvas.alpha_composite(m, ((px - inner) // 2, (px - inner) // 2))
        save(canvas, os.path.join(RES, f"mipmap-{density}", "ic_launcher_foreground.png"))

    for sizes, prefix in ((SPLASH_LAND, "drawable-land"), (SPLASH_PORT, "drawable-port")):
        for density, (w, h) in sizes.items():
            canvas = Image.new("RGBA", (w, h), SPLASH_BG + (255,))
            lw = int(w * 0.6)
            lh = round(lockup.height * lw / lockup.width)
            canvas.alpha_composite(lockup.resize((lw, lh), Image.LANCZOS), ((w - lw) // 2, (h - lh) // 2))
            save(canvas.convert("RGB"), os.path.join(RES, f"{prefix}-{density}", "splash.png"))

    fallback = Image.new("RGB", (480, 320), SPLASH_BG)
    lw = 288
    lh = round(lockup.height * lw / lockup.width)
    fallback.paste(lockup.resize((lw, lh), Image.LANCZOS).convert("RGB"), ((480 - lw) // 2, (320 - lh) // 2),
                   lockup.resize((lw, lh), Image.LANCZOS).getchannel("A"))
    save(fallback, os.path.join(RES, "drawable", "splash.png"))

    bg_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="108dp" android:height="108dp"\n'
        '    android:viewportWidth="108" android:viewportHeight="108">\n'
        '    <path android:fillColor="#143F2E" android:pathData="M0,0h108v108h-108z" />\n'
        '</vector>\n'
    )
    with open(os.path.join(RES, "drawable", "ic_launcher_background.xml"), "w", encoding="utf-8") as f:
        f.write(bg_xml)

    # The adaptive icon reads @color/ic_launcher_background (values/), not the drawable above.
    launcher_bg = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources>\n'
        '    <color name="ic_launcher_background">#143F2E</color>\n'
        '</resources>\n'
    )
    with open(os.path.join(RES, "values", "ic_launcher_background.xml"), "w", encoding="utf-8") as f:
        f.write(launcher_bg)

    colors = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources>\n'
        '    <color name="colorPrimary">#143F2E</color>\n'
        '    <color name="colorPrimaryDark">#0C1F18</color>\n'
        '    <color name="colorAccent">#26A69A</color>\n'
        '</resources>\n'
    )
    with open(os.path.join(RES, "values", "colors.xml"), "w", encoding="utf-8") as f:
        f.write(colors)
    print("Android assets generated.")


if __name__ == "__main__":
    main()
