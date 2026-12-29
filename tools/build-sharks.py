#!/usr/bin/env python3
"""Compile the shared Sharks vs Aliens level simulation for the browser."""

import argparse
import os
from pathlib import Path
import subprocess
import tempfile

# A different compiler produces different bytes, so --check needs exactly this release.
SDK = "35.0"
project = Path(__file__).resolve().parents[1]
game = project / "games/sharks-vs-aliens"
output = game / "browser/level.wasm"
default = Path(os.environ.get("WASI_SDK_PATH", Path.home() / f".local/share/wasi-sdk-{SDK}"))

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sdk", type=Path, nargs="?", default=default,
                    help=f"Extracted WASI SDK {SDK} (default: %(default)s)")
parser.add_argument("--check", action="store_true", help="Fail if level.wasm is stale")
args = parser.parse_args()

compiler = args.sdk.resolve() / "bin/clang++"
version = args.sdk / "VERSION"
if not compiler.exists():
    raise SystemExit(f"No WASI SDK in {args.sdk}. Get release {SDK} from "
                     "https://github.com/WebAssembly/wasi-sdk/releases")
# Release archives report versions such as 35.0+m.
found = version.read_text().split()[0].split("+")[0] if version.exists() else "an unknown version"
if found != SDK:
    raise SystemExit(f"Expected WASI SDK {SDK}, found {found}")

with tempfile.TemporaryDirectory() as temp:
    module = Path(temp) / "level.wasm"
    subprocess.run([
        compiler, "-std=c++20", "-O2", "-flto", "-fno-exceptions", "-fno-rtti", "-Wall", "-Wextra",
        "-mexec-model=reactor", "-Wl,--strip-all", "-Inative/game", "-Igames/sharks-vs-aliens/shared",
        "games/sharks-vs-aliens/browser/bridge.cpp", "games/sharks-vs-aliens/shared/actors.cpp",
        "games/sharks-vs-aliens/shared/shell.cpp", "games/sharks-vs-aliens/shared/pilot.cpp",
        "games/sharks-vs-aliens/shared/lantern_shelf.cpp", "-o", module,
    ], cwd=project, check=True)
    built = module.read_bytes()

if args.check:
    if not output.exists() or output.read_bytes() != built:
        raise SystemExit("Run python3 tools/build-sharks.py to refresh level.wasm")
    print("level.wasm is current")
else:
    output.write_bytes(built)
    print(f"Wrote {output.relative_to(project)} ({len(built):,} bytes)")
