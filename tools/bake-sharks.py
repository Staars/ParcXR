"""Pack the browser GLBs and short PCM effects for the native multiview renderer."""
import json
from pathlib import Path
import struct
import sys
import wave

ROOT = Path(__file__).resolve().parents[1] / "assets/sharks"


class GLB:
    def __init__(self, path):
        data = path.read_bytes()
        magic, version, size, length, kind = struct.unpack_from("<4sIII4s", data)
        if (magic, version, size, kind) != (b"glTF", 2, len(data), b"JSON"):
            raise ValueError(path)
        self.doc = json.loads(data[20:20+length])
        self.data = memoryview(data)[28+length:]

    def values(self, index):
        a = self.doc["accessors"][index]
        view = self.doc["bufferViews"][a["bufferView"]]
        start = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[a["type"]]
        fmt = struct.Struct("<" + n * {5121: "B", 5123: "H", 5125: "I", 5126: "f"}[a["componentType"]])
        stride = view.get("byteStride", fmt.size)
        values = [fmt.unpack_from(self.data, start + i * stride) for i in range(a["count"])]
        if a.get("normalized"):
            if a["componentType"] != 5121:
                raise ValueError("Unsupported normalized attribute")
            return [tuple(x/255 for x in v) for v in values]
        return values

    def mesh(self, out, node, joint_count=1):
        p, = self.doc["meshes"][node["mesh"]]["primitives"]
        attr = {k: self.values(i) for k, i in p["attributes"].items()}
        indices = [i for i, in self.values(p["indices"])]
        material = self.doc["materials"][p["material"]]["pbrMetallicRoughness"]
        rgba = material.get("baseColorFactor", [1]*4)
        out.extend(struct.pack("<II", len(attr["POSITION"]), len(indices)))
        for i, pos in enumerate(attr["POSITION"]):
            color = attr["COLOR_0"][i] if "COLOR_0" in attr else (1, 1, 1)
            uv = attr["TEXCOORD_0"][i] if "TEXCOORD_0" in attr else (0, 0)
            joints = attr["JOINTS_0"][i] if "JOINTS_0" in attr else (0, 0)
            weights = attr["WEIGHTS_0"][i] if "WEIGHTS_0" in attr else (1, 0)
            if max(joints) >= joint_count or abs(sum(weights[:2])-1) > 1e-5:
                raise ValueError("Expected at most two influences per vertex")
            ink = [round(255*x*y) for x, y in zip((*color, 1), rgba)]
            out.extend(struct.pack("<8f4B2Hf", *pos, *attr["NORMAL"][i], *uv, *ink, *joints[:2], weights[0]))
        out.extend(struct.pack(f"<{len(indices)}I", *indices))

    def swimmer(self, out, shark):
        nodes = self.doc["nodes"]
        skin, = self.doc["skins"]
        joints = skin["joints"]
        self.mesh(out, nodes[0], len(joints))
        bite = nodes[0]["extras"]["bitePoint"] if shark else (0, 0, 0)
        out.extend(struct.pack("<3fI", *bite, len(joints)))
        parents = {child: i for i, j in enumerate(joints) for child in nodes[j].get("children", [])}
        for j, bind in zip(joints, self.values(skin["inverseBindMatrices"])):
            node = nodes[j]
            spine = node["name"] in ("Spine1", "Spine2", "Spine3", "Spine4")
            out.extend(struct.pack("<iI3f16f", parents.get(j, -1), spine, *node.get("translation", [0]*3), *bind))
        clips = {a["name"]: a for a in self.doc["animations"]}
        for name in (("Swim", "Dash", "Bite") if shark else ("Swim",)):
            clip = clips[name]
            tracks = {}
            for channel in clip["channels"]:
                sampler = clip["samplers"][channel["sampler"]]
                if channel["target"]["path"] != "rotation" or sampler.get("interpolation", "LINEAR") != "LINEAR":
                    raise ValueError("Expected linear quaternion tracks")
                times = self.values(sampler["input"])
                duration = times[-1][0]
                if any(abs(t-duration*i/(len(times)-1)) > 1e-5 for i, (t,) in enumerate(times)):
                    raise ValueError("Nonuniform animation keys")
                if tracks and times != previous:
                    raise ValueError("Inconsistent track times")
                previous = times
                tracks[channel["target"]["node"]] = self.values(sampler["output"])
            out.extend(struct.pack("<fI", duration, len(times)))
            for i in range(len(times)):
                for j in joints:
                    out.extend(struct.pack("<4f", *tracks[j][i]))
        if shark:
            image, = self.doc["images"]
            view = self.doc["bufferViews"][image["bufferView"]]
            start, size = view["byteOffset"], view["byteLength"]
            out.extend(struct.pack("<I", size))
            out.extend(self.data[start:start+size])

    def pistol(self, out):
        nodes = {node["name"]: node for node in self.doc["nodes"]}
        out.extend(struct.pack("<3f", *nodes["Shell"]["extras"]["muzzle"]))
        for name in ["Shell", "Lid", "Acrylic"] + [f"Disc{i:02}" for i in range(1, 11)]:
            node = nodes[name]
            out.extend(struct.pack("<3f", *(node["matrix"][12:15] if "matrix" in node else [0]*3)))
            self.mesh(out, node)


def bake():
    manifest = json.loads((ROOT / "manifest.json").read_text())
    out = bytearray(struct.pack("<4sf", b"SVA1", manifest["clips"]["Bite"][0]["time"]))
    for i, name in enumerate(("shark", "bull", "hammerhead", "diver", "armored", "dpv")):
        GLB(ROOT / manifest["models"][name]).swimmer(out, i < 3)
    GLB(ROOT / manifest["models"]["pistol"]).pistol(out)
    for name in ("dash", "bite", "cry"):
        with wave.open(str(ROOT / manifest["audio"][name])) as sound:
            if sound.getparams()[:3] != (2, 2, 48000):
                raise ValueError("Expected stereo 16-bit 48 kHz PCM")
            samples = sound.readframes(sound.getnframes())
            out.extend(struct.pack("<I", len(samples)//2))
            out.extend(samples)
    return out


if __name__ == "__main__":
    path = Path(sys.argv[1])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(bake())
