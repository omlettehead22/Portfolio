"""Copy Cabin Comfort's two one-page tools into public/cabin/.

    python3 tools/copy_cabin_tools.py <Cabin-Comfort checkout>

The pages are that repo's own; only what surrounds them changes: the font comes
from this site instead of Google, CO2 gets its subscript, and a strip on top links back to the portfolio
and to the other tool. Never edit the copies by hand: rerun this.
"""
import re
import sys
from pathlib import Path

repo, out = Path(sys.argv[1]), Path(__file__).parent.parent / "public" / "cabin"
FONTS = "<style>" + "".join(
    f"@font-face{{font-family:Overpass;font-weight:{w};font-display:swap;src:url(fonts/overpass-latin-{w}-normal.woff2) format('woff2')}}"
    for w in (400, 600, 800)
) + "".join(
    f"@font-face{{font-family:Overpass;font-weight:{w};font-display:swap;src:url(fonts/overpass-sub2-{w}-normal.woff2) format('woff2');unicode-range:U+2082}}"
    for w in (400, 600, 800)
) + (".back{display:flex;flex-wrap:wrap;gap:4px 24px;padding-block:10px;font-weight:600}.back a{color:inherit;display:inline-flex;align-items:center;min-height:32px}</style>")
PAGES = {"planner": ("calculator", "What does a setting cost in range?"), "calculator": ("planner", "How long should I recirculate?")}


def once(pattern, new, text):
    text, n = re.subn(pattern, lambda m: new, text, flags=re.S)
    if n != 1:
        sys.exit(f"{pattern!r} found {n} times, expected once: the page has changed, check this script")
    return text


for page, (other, label) in PAGES.items():
    s = (repo / page / "index.html").read_text(encoding="utf-8")
    s = once(r'<link rel="stylesheet" href="https://fonts\.googleapis\.com[^>]*>', FONTS, s)
    s = s.replace('<meta name="claude:search"', '<meta name="description"')
    s = once(r"<body>", f'<body>\n<nav class="in back" aria-label="Site"><a href="../#work-cabin-comfort">Back to the portfolio</a><a href="{other}.html">{label}</a></nav>', s)
    s = re.sub(r"(?<![A-Za-z_])CO2(?![A-Za-z_])", "CO₂", s)  # the words, not names in the code
    if re.search(r'(?:src|href)="https?:', s):
        sys.exit(f"{page}: still loads or links something outside the site")
    (out / f"{page}.html").write_text(s, encoding="utf-8")
    print(out / f"{page}.html", len(s))
