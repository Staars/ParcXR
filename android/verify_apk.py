#!/usr/bin/env python3
"""Check the arm64 OpenXR package and its offline race assets."""

import argparse
import hashlib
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
SOURCE_ASSETS = Path(__file__).resolve().parent / "app" / "src" / "main" / "assets"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha256(file):
    digest = hashlib.sha256()
    for chunk in iter(lambda: file.read(65536), b""):
        digest.update(chunk)
    return digest.digest()


def verify_payload(apk):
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
        for pipeline in ("course", "sky", "hud"):
            for stage in ("vert", "frag"):
                path = f"assets/shaders/{pipeline}.{stage}.spv"
                with archive.open(path) as shader:
                    require(shader.read(4) == b"\x03\x02\x23\x07", f"Expected SPIR-V in {path}")
        course = archive.getinfo("assets/mariencross.mcx")
        with archive.open(course) as entry:
            magic, version, length = struct.unpack("<4sII", entry.read(12))
        require((magic, version, length) == (b"MCX1", 1, course.file_size), "Invalid packaged course")
        for asset in ("mariencross.mcx", "credits.txt"):
            with archive.open("assets/" + asset) as packaged, (SOURCE_ASSETS / asset).open("rb") as source:
                require(sha256(packaged) == sha256(source), f"Packaged {asset} differs from the checkout")
        require(not any(path.endswith((".html", ".js", ".dex")) for path in entries),
                "Unexpected browser or Java payload")


def verify_manifest(manifest):
    require(manifest.get("package") == "org.questxhr.app", "Unexpected package ID")
    permissions = {node.get(NAME) for node in manifest if node.tag.startswith("uses-permission")}
    require("android.permission.INTERNET" not in permissions, "APK requests internet access")
    require("org.khronos.openxr.permission.OPENXR_SYSTEM" in permissions, "Missing OpenXR broker permission")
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
    parser.add_argument("--apkanalyzer", default="apkanalyzer")
    args = parser.parse_args()
    try:
        verify_payload(args.apk)
        xml = subprocess.check_output([args.apkanalyzer, "manifest", "print", args.apk])
        verify_manifest(ET.fromstring(xml))
    except (OSError, ValueError, KeyError, struct.error, zipfile.BadZipFile, ET.ParseError,
            subprocess.CalledProcessError) as error:
        print(f"APK verification failed: {error}", file=sys.stderr)
        return 1
    print("APK verified: arm64-v8a, NativeActivity, OpenXR broker and loader, SPIR-V, and offline course")
    return 0


if __name__ == "__main__":
    sys.exit(main())
