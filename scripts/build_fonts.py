"""Build the subsetted RF Sans webfont for the design prototype.

Display type uses LXGW WenKai Screen (OFL) from prototype/wenkai/.
This script only subsets the UI sans (Noto Sans SC) to the characters used
in prototype/index.html and embeds it in prototype/fonts.css.
"""

import base64
import subprocess
from pathlib import Path

ROOT = Path(r"D:/RouteFlow")
HTML = ROOT / "prototype" / "index.html"
ASSETS = ROOT / "prototype" / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)

html = HTML.read_text(encoding="utf-8")
chars = {c for c in html if c.isprintable()}
chars.update("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")
chars.update("·—–《》，。：；！？、「」『』（）【】…％%+-×÷=@#&*()[]{}<>/\\|~`\"'")
text = "".join(sorted(chars))
chars_file = ROOT / "scripts" / "font-chars.txt"
chars_file.write_text(text, encoding="utf-8")
print("unique chars:", len(text))

FONTS = [
    ("RF Sans", Path(r"C:/Windows/Fonts/NotoSansSC-VF.ttf"), "100 900", "sans"),
]

blocks = []
for family, src, weight_range, key in FONTS:
    out = ASSETS / f"{key}.woff2"
    subprocess.run(
        [
            "pyftsubset",
            str(src),
            f"--text-file={chars_file}",
            "--flavor=woff2",
            f"--output-file={out}",
            "--layout-features=*",
            "--no-hinting",
        ],
        check=True,
    )
    raw = out.read_bytes()
    b64 = base64.b64encode(raw).decode("ascii")
    print(f"{key}: {raw.__len__()} bytes -> {len(b64)} b64 chars")
    blocks.append(
        f"@font-face {{\n"
        f"  font-family: '{family}';\n"
        f"  src: url(data:font/woff2;base64,{b64}) format('woff2');\n"
        f"  font-weight: {weight_range};\n"
        f"  font-style: normal;\n"
        f"  font-display: swap;\n"
        f"}}"
    )

css_path = ROOT / "prototype" / "fonts.css"
css_path.write_text("\n\n".join(blocks) + "\n", encoding="utf-8")
print("fonts.css:", css_path.stat().st_size, "bytes")
