#!/usr/bin/env python3
"""Check a standalone arm64 OpenXR package and its offline game assets."""

import argparse
import hashlib
import runpy
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path


ANDROID = "{http://schemas.android.com/apk/res/android}"
NAME = ANDROID + "name"
ABI = "lib/arm64-v8a/"
LIBRARIES = {ABI + path for path in ("libquestxhr.so", "libopenxr_loader.so", "libc++_shared.so")}
GAMES_DIR = Path(__file__).resolve().parents[1] / "games"
GAMES = {
    "sharks": ("org.questxhr.sharks", "Sharks vs Aliens", {"sharks.sva"}),
    "mariencross": ("org.questxhr.app", "Marien-Cross", {"mariencross.mcx", "credits.txt"}),
    "fadenwache": ("org.questxhr.fadenwache", "Fadenwache", {"fadenwache.fwa"}),
}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(file):
    digest = hashlib.sha256()
    for chunk in iter(lambda: file.read(65536), b""):
        digest.update(chunk)
    return digest.digest()


def verify_payload(apk, game):
    _, _, assets = GAMES[game]
    with zipfile.ZipFile(apk) as archive:
        entries = archive.namelist()
        require(len(entries) == len(set(entries)), "APK contains duplicate entries")
        libraries = {path for path in entries if path.startswith("lib/") and path.endswith(".so")}
        require(LIBRARIES <= libraries, "Missing app library, OpenXR loader, or shared C++ runtime")
        for library in libraries:
            require(library.startswith(ABI), f"Unexpected ABI in {library}")
            with archive.open(library) as entry:
                elf = entry.read(20)
            require(elf[:6] == b"\x7fELF\x02\x01" and elf[18:20] == b"\xb7\x00",
                    f"Expected ELF64/AArch64 in {library}")
        pipelines = ["course", "sky", "hud"]
        if game == "sharks":
            pipelines.append("ocean")
        for pipeline in pipelines:
            for stage in ("vert", "frag"):
                path = f"assets/shaders/{pipeline}.{stage}.spv"
                with archive.open(path) as shader:
                    require(shader.read(4) == b"\x03\x02\x23\x07", f"Expected SPIR-V in {path}")
        excluded = set.union(*(spec[2] for spec in GAMES.values())) - assets
        require(not any(f"assets/{asset}" in entries for asset in excluded), "APK contains another game's assets")
        for asset in sorted(assets):
            if game == "sharks":
                bake = runpy.run_path(str(GAMES_DIR.parent / "tools/bake-sharks.py"))["bake"]
                require(archive.read("assets/sharks.sva") == bake(), "Pack differs from browser GLBs and effects")
                continue
            path = GAMES_DIR / game / "quest" / "assets" / asset
            with archive.open("assets/" + asset) as packaged, path.open("rb") as source:
                require(sha256(packaged) == sha256(source), f"Packaged {asset} differs from the checkout")
        if game == "mariencross":
            course = archive.getinfo("assets/mariencross.mcx")
            with archive.open(course) as entry:
                magic, version, length = struct.unpack("<4sII", entry.read(12))
            require((magic, version, length) == (b"MCX1", 1, course.file_size), "Invalid packaged course")
        elif game == "fadenwache":
            atlas = archive.getinfo("assets/fadenwache.fwa")
            with archive.open(atlas) as entry:
                magic, vertices, indices, models = struct.unpack("<4sIII", entry.read(16))
            require(magic == b"FWA1" and atlas.file_size == 16 + 16 * vertices + 4 * (indices + models),
                    "Invalid packaged Fadenwache model atlas")
        require(not any(path.endswith((".html", ".js", ".dex")) for path in entries),
                "Unexpected browser or Java payload")


def verify_manifest(manifest, game):
    package_id, label, _ = GAMES[game]
    require(manifest.get("package") == package_id, f"Expected package ID {package_id}")
    permissions = {node.get(NAME) for node in manifest if node.tag.startswith("uses-permission")}
    require("android.permission.INTERNET" not in permissions, "APK requests internet access")
    require("org.khronos.openxr.permission.OPENXR_SYSTEM" in permissions, "Missing OpenXR broker permission")
    passthrough = manifest.find(f"uses-feature[@{NAME}='com.oculus.feature.PASSTHROUGH']")
    if game == "sharks":
        require(passthrough is not None and passthrough.get(ANDROID + "required") == "true",
                "Missing required Sharks passthrough declaration")
    elif game == "fadenwache":
        require(passthrough is not None and passthrough.get(ANDROID + "required") == "false",
                "Missing optional Fadenwache passthrough declaration")
    else:
        require(passthrough is None, "Unexpected Marien-Cross passthrough declaration")
    hands = manifest.find(f"uses-feature[@{NAME}='oculus.software.handtracking']")
    if game == "sharks":
        require(hands is None and "com.oculus.permission.HAND_TRACKING" not in permissions,
                "Unexpected hand tracking in Touch-only sandbox")
    else:
        require(hands is not None and hands.get(ANDROID + "required") == "false"
                and "com.oculus.permission.HAND_TRACKING" in permissions, "Missing optional Quest hand tracking")
    sdk = manifest.find("uses-sdk")
    require(sdk is not None and sdk.get(ANDROID + "minSdkVersion") == "32"
            and sdk.get(ANDROID + "targetSdkVersion") == "34", "Unexpected Android SDK levels")
    tracking = manifest.find(f"uses-feature[@{NAME}='android.hardware.vr.headtracking']")
    require(tracking is not None and tracking.get(ANDROID + "required") == "true",
            "Missing required headset tracking feature")
    vulkan = manifest.find(f"uses-feature[@{NAME}='android.hardware.vulkan.version']")
    require(vulkan is not None and vulkan.get(ANDROID + "required") == "true"
            and int(vulkan.get(ANDROID + "version", "0"), 0) == 0x00401000,
            "Missing required Vulkan 1.1 feature")
    providers = {
        authority
        for node in manifest.findall("queries/provider")
        for authority in node.get(ANDROID + "authorities", "").split(";")
    }
    require({"org.khronos.openxr.runtime_broker", "org.khronos.openxr.system_runtime_broker"} <= providers,
            "Missing OpenXR runtime broker queries")
    app = manifest.find("application")
    require(app is not None and app.get(ANDROID + "hasCode") == "false", "App must use NativeActivity")
    require(app.get(ANDROID + "label") == label, f"Expected launcher label {label}")
    devices = app.find(f"meta-data[@{NAME}='com.oculus.supportedDevices']")
    require(devices is not None and "quest3" in devices.get(ANDROID + "value", "").split("|"),
            "Missing Quest 3 device declaration")
    activity = app.find(f"activity[@{NAME}='android.app.NativeActivity']")
    require(activity is not None and activity.get(ANDROID + "exported") == "true", "Missing immersive activity")
    library = activity.find(f"meta-data[@{NAME}='android.app.lib_name']")
    require(library is not None and library.get(ANDROID + "value") == "questxhr", "Missing NativeActivity library")
    categories = {
        "android.intent.category.LAUNCHER",
        "com.oculus.intent.category.VR",
        "org.khronos.openxr.intent.category.IMMERSIVE_HMD",
    }
    require(any(
        "android.intent.action.MAIN" in {node.get(NAME) for node in intent.findall("action")}
        and categories <= {node.get(NAME) for node in intent.findall("category")}
        for intent in activity.findall("intent-filter")
    ), "Missing immersive launcher intent filter")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk")
    parser.add_argument("--game", required=True, choices=GAMES)
    parser.add_argument("--apkanalyzer", default="apkanalyzer")
    args = parser.parse_args()
    try:
        verify_payload(args.apk, args.game)
        xml = subprocess.check_output([args.apkanalyzer, "manifest", "print", args.apk])
        verify_manifest(ET.fromstring(xml), args.game)
    except (OSError, ValueError, KeyError, struct.error, zipfile.BadZipFile, ET.ParseError,
            subprocess.CalledProcessError) as error:
        print(f"APK verification failed: {error}", file=sys.stderr)
        return 1
    print(f"{GAMES[args.game][1]} APK verified: launcher, arm64-v8a, OpenXR, SPIR-V, and offline assets")
    return 0


if __name__ == "__main__":
    sys.exit(main())
