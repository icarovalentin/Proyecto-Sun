"""Genera las telas extra (16+) de la referencia visual en ../html/.

python3 docs/visual-reference/tools/gen_extra.py && node docs/visual-reference/tools/render.cjs
"""

import importlib
import json
import pathlib
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from sol import doc  # noqa: E402

OUT = HERE.parent / "html"
manifest = []
for mod in ["screens_a", "screens_b", "screens_c", "screens_pdf"]:
    try:
        m = importlib.import_module(mod)
    except ModuleNotFoundError as e:
        if e.name == mod:
            continue
        raise
    for slug, spec in m.S.items():
        title, body = spec[0], spec[1]
        opts = spec[2] if len(spec) > 2 else {}
        html = doc(title, body, frame=opts.get("frame", True), extra_css=opts.get("css", ""))
        (OUT / f"{slug}.html").write_text(html, encoding="utf-8")
        manifest.append({"slug": slug, "title": title, "size": opts.get("size", [390, 844]), "full": opts.get("full", False)})
(HERE / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
print(len(manifest), "telas")
