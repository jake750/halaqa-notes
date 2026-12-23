"""Cut the web app's fonts down to WOFF2 pieces the browser fetches only when a page needs them.

  pip install fonttools brotli
  python scripts/build_web_fonts.py

Reads the TTF files of the @expo-google-fonts packages, writes apps/app/public/fonts/ and prints
the matching @font-face rules for apps/app/public/index.html. Run it again only when the font
packages change, and rename the folder then: its files are cached for a year.
"""
import shutil
from pathlib import Path

from fontTools import subset

REPO = Path(__file__).resolve().parents[1]
PACKAGES = REPO / 'node_modules' / '@expo-google-fonts'
OUT = REPO / 'apps' / 'app' / 'public' / 'fonts' / 'plex-1'
WEIGHTS = ('400Regular', '500Medium', '600SemiBold', '700Bold')

# What nearly every page shows, then the rarer letters (Cyrillic, Greek, Vietnamese, ...).
LATIN = 'U+0000-00FF, U+0131, U+0152-0153, U+02C6, U+02DA, U+02DC, U+2000-206F, U+2070-208E, U+20AC, U+2122, U+2190-2193, U+2212, U+2215, U+2248, U+2260, U+2264-2265'
LATIN_EXT = 'U+0100-0130, U+0132-0151, U+0154-02C5, U+02C7-02D9, U+02DB, U+02DD-1FFF, U+20A0-20AB, U+20AD-20CF, U+2100-2121, U+2123-218F, U+2194-2211, U+2213-2214, U+2216-2247, U+2249-225F, U+2261-2263, U+2266-2BFF'
ARABIC = 'U+0600-06FF, U+0750-077F, U+08A0-08FF, U+FB50-FDFF, U+FE70-FEFC'
PIECES = (
    ('ibm-plex-sans', 'IBMPlexSans', 'latin', LATIN),
    ('ibm-plex-sans', 'IBMPlexSans', 'ext', LATIN_EXT),
    ('ibm-plex-sans-arabic', 'IBMPlexSansArabic', 'arabic', ARABIC),
)


def points(ranges: str) -> list[int]:
    out: list[int] = []
    for part in ranges.replace('U+', '').split(','):
        first, _, last = part.strip().partition('-')
        out += range(int(first, 16), int(last or first, 16) + 1)
    return out


OUT.mkdir(parents=True, exist_ok=True)
total = 0
for weight in WEIGHTS:
    for package, family, piece, ranges in PIECES:
        name = f'{family}_{weight}'
        options = subset.Options(flavor='woff2', layout_features=['*'], name_IDs=[0, 2, 13, 14], notdef_outline=True)
        font = subset.load_font(str(PACKAGES / package / weight / f'{name}.ttf'), options)
        cutter = subset.Subsetter(options)
        cutter.populate(unicodes=points(ranges))
        cutter.subset(font)
        # The licence reserves the name "Plex" for the unmodified fonts, and a cut font is a modified one.
        for name_id in (1, 4, 6):
            font['name'].setName('HalaqaSans' if name_id == 6 else 'Halaqa Sans', name_id, 3, 1, 0x409)
        target = OUT / f'{weight[:3]}-{piece}.woff2'
        subset.save_font(font, str(target), options)
        total += target.stat().st_size
        # One family per weight, as on Android; the wide weight range keeps the browser from faking a bold on top.
        print(f"@font-face{{font-family:{name};src:url(/fonts/plex-1/{target.name}) format('woff2');font-weight:100 900;font-display:swap;unicode-range:{ranges.replace(' ', '')}}}")
shutil.copy(PACKAGES / 'ibm-plex-sans' / 'LICENSE_FONT', OUT / 'OFL.txt')
print(f'/* {total / 1024:.0f} KB in {len(WEIGHTS) * len(PIECES)} files */')
