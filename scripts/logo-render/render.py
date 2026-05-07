"""Render the TeamFooty logo system into Next.js's wired locations.

Outputs:

  src/app/icon.png              — favicon (512x512, dark theme primary)
  src/app/apple-icon.png        — iOS home screen (180x180)
  src/app/opengraph-image.png   — social unfurl (1200x630)
  src/app/twitter-image.png     — Twitter card (1200x630, same art)
  public/icon-192.png           — PWA manifest icon
  public/icon-512.png           — PWA manifest icon

Plus design-system masters in scripts/logo-render/out/ for previews:

  icon-dark-1024.png   — primary (acid silhouette on ink)
  icon-acid-1024.png   — inverse (ink silhouette on acid)
  icon-light-1024.png  — light theme (ink silhouette on paper)

Usage:
    python3 scripts/logo-render/render.py

Bootstraps Anton + JetBrains Mono fonts to /tmp/teamfooty-fonts/ on
first run. All colours come from globals.css design tokens — keep this
file in sync with --signal / --ink / --paper if those move.
"""

import math
import urllib.request
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
SIL_PATH = ROOT / "scripts/logo-render/sil-1-clean.png"

FONT_DIR = Path("/tmp/teamfooty-fonts")
FONT_DIR.mkdir(parents=True, exist_ok=True)
ANTON_URL = "https://fonts.gstatic.com/s/anton/v25/1Ptgg87LROyAm0K08i4gS7lu.ttf"
MONO_URL = "https://fonts.gstatic.com/s/jetbrainsmono/v18/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8yKxjPVmUsaaDhw.ttf"
ANTON = FONT_DIR / "Anton.ttf"
MONO = FONT_DIR / "JetBrainsMono.ttf"

# v3 Stadium tokens (must match globals.css)
ACID = (214, 255, 50)        # --signal / --brand
INK = (11, 11, 12)           # --ink
PAPER = (244, 246, 251)      # off-white paper
MUTED = (122, 130, 148)      # caption text

OUT_DIR = ROOT / "scripts/logo-render/out"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def ensure_fonts() -> None:
    if not ANTON.exists():
        urllib.request.urlretrieve(ANTON_URL, ANTON)
    if not MONO.exists():
        urllib.request.urlretrieve(MONO_URL, MONO)


def starburst(size: int, color: tuple, alpha: int = 46, n_rays: int = 28) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = size // 2, size // 2
    line_width = max(1, size // 512)
    for i in range(n_rays):
        a = (i / n_rays) * 2 * math.pi
        x = cx + math.cos(a) * size * 1.2
        y = cy + math.sin(a) * size * 1.2
        draw.line([(cx, cy), (x, y)], fill=color + (alpha,), width=line_width)
    return img


def recolored_silhouette(target_height: int, color: tuple) -> Image.Image:
    src = Image.open(SIL_PATH).convert("RGBA")
    ratio = target_height / src.height
    target_w = int(src.width * ratio)
    resized = src.resize((target_w, target_height), Image.LANCZOS)
    out = Image.new("RGBA", resized.size, color + (0,))
    out.putalpha(resized.split()[3])
    return out


def render_icon(theme: str = "dark", size: int = 1024) -> Image.Image:
    """Square icon — no rounded corners (browsers + iOS apply their own mask)."""
    if theme == "dark":
        bg, sil_color, rays_color, rays_alpha = INK, ACID, ACID, 46
    elif theme == "acid":
        bg, sil_color, rays_color, rays_alpha = ACID, INK, INK, 30
    elif theme == "light":
        bg, sil_color, rays_color, rays_alpha = PAPER, INK, INK, 25
    else:
        raise ValueError(f"unknown theme: {theme}")

    img = Image.new("RGBA", (size, size), bg + (255,))
    img = Image.alpha_composite(img, starburst(size, rays_color, rays_alpha))

    # Silhouette at 65% — keeps the maskable safe-zone for adaptive icons
    sil_h = int(size * 0.65)
    sil = recolored_silhouette(sil_h, sil_color)
    sil_x = (size - sil.width) // 2
    sil_y = (size - sil.height) // 2 + size // 40
    img.alpha_composite(sil, (sil_x, sil_y))

    return img


def render_og(width: int = 1200, height: int = 630) -> Image.Image:
    """Open Graph + Twitter card. Ink bg, acid silhouette left, wordmark right."""
    img = Image.new("RGBA", (width, height), INK + (255,))
    rays = starburst(max(width, height), ACID, 30, n_rays=36)
    img = Image.alpha_composite(img, rays.resize((width, height), Image.LANCZOS))

    # Silhouette anchored to the left third
    sil_h = int(height * 0.78)
    sil = recolored_silhouette(sil_h, ACID)
    sil_x = int(width * 0.08)
    sil_y = (height - sil.height) // 2
    img.alpha_composite(sil, (sil_x, sil_y))

    draw = ImageDraw.Draw(img)
    f_eyebrow = ImageFont.truetype(str(MONO), 22)
    f_wm = ImageFont.truetype(str(ANTON), 168)
    f_tag = ImageFont.truetype(str(MONO), 22)

    wm_x = sil_x + sil.width + 64
    wm_y = height // 2 - 100

    draw.text((wm_x + 4, wm_y - 50), "▸ KICKOFF · JUNE 11", font=f_eyebrow, fill=ACID + (255,))

    team_w = draw.textlength("TEAM", font=f_wm)
    draw.text((wm_x, wm_y), "TEAM", font=f_wm, fill=PAPER + (255,))
    draw.text((wm_x + team_w, wm_y), "FOOTY", font=f_wm, fill=ACID + (255,))

    draw.text(
        (wm_x + 4, wm_y + 190),
        "FANTASY · TRADING · CARDS · WC 2026",
        font=f_tag,
        fill=MUTED + (255,),
    )

    return img


def save_rgb(img: Image.Image, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    img.convert("RGB").save(dest, optimize=True)
    print(f"  {dest.relative_to(ROOT)}")


def main() -> None:
    ensure_fonts()

    # Masters (1024)
    print("masters:")
    masters = {}
    for theme in ("dark", "acid", "light"):
        master = render_icon(theme, 1024)
        masters[theme] = master
        save_rgb(master, OUT_DIR / f"icon-{theme}-1024.png")

    # Final wired locations — dark is the primary across all surfaces
    print("wired:")
    dark = masters["dark"]

    save_rgb(dark.resize((512, 512), Image.LANCZOS), ROOT / "src/app/icon.png")
    save_rgb(dark.resize((180, 180), Image.LANCZOS), ROOT / "src/app/apple-icon.png")
    save_rgb(dark.resize((192, 192), Image.LANCZOS), ROOT / "public/icon-192.png")
    save_rgb(dark.resize((512, 512), Image.LANCZOS), ROOT / "public/icon-512.png")

    og = render_og()
    save_rgb(og, ROOT / "src/app/opengraph-image.png")
    save_rgb(og, ROOT / "src/app/twitter-image.png")


if __name__ == "__main__":
    main()
