#!/usr/bin/env python3
"""Refresh the embedded C++ simulation in the standalone browser game."""

import argparse
import base64
import re
import subprocess
import tempfile
from pathlib import Path

project = Path(__file__).resolve().parents[1]
game = project / "games" / "fadenwache"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sdk", type=Path, help="Extracted WASI SDK directory")
parser.add_argument("--check", action="store_true", help="Fail if the HTML simulation is stale")
args = parser.parse_args()
compiler = args.sdk.resolve() / "bin" / "clang++"
with tempfile.TemporaryDirectory() as temp:
    module = Path(temp) / "game.wasm"
    subprocess.run([
        compiler, "-std=c++20", "-Oz", "-flto", "-fno-exceptions", "-fno-rtti",
        "-mexec-model=reactor", "-Wl,--strip-all", "-Inative/game",
        "-I", game / "shared", game / "browser/bridge.cpp", game / "shared/spider_defense.cpp",
        "-o", module,
    ], cwd=project, check=True)
    data = base64.b64encode(module.read_bytes()).decode("ascii")

page = game / "browser/Fadenwache.html"
original = page.read_text(encoding="utf-8")
updated, count = re.subn(r'(<script id="core" type="application/octet-stream">)[^<]*(</script>)',
                         lambda match: match[1] + data + match[2], original)
if count != 1:
    raise SystemExit("Expected one embedded simulation in Fadenwache.html")
if args.check:
    if original != updated:
        raise SystemExit("Rebuild the embedded simulation in Fadenwache.html")
else:
    page.write_text(updated, encoding="utf-8")
