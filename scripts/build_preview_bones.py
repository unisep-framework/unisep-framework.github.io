"""Rebuild the illustrative skeleton in placement/bones.glb (CC BY-SA 4.0).

Usage: python scripts/build_preview_bones.py /path/to/ecorche.glb
Requires NumPy and fast-simplification 0.2.0. See README for licenses.
Source: https://github.com/Charleeh/ecorche/blob/320805e06aee51e2e6f6b22533eb2a59d43f2d4d/model/ecorche.glb
"""
import hashlib
import json
from pathlib import Path
import struct
import sys

import fast_simplification
import numpy as np

from build_preview_mesh import segment_mesh, write_glb


DIGEST = "9744d3dffced835961104447d23a781ad469588289ce322d84d000e0d498326c"
CREDIT = ("Simplified, reposed and segmented from Écorché https://github.com/Charleeh/ecorche "
          "(BodyParts3D © The Database Center for Life Science, CC BY 4.0, "
          "Z-Anatomy by Gauthier Kervyn, CC BY-SA 4.0). "
          "This adaptation: CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/")

# Piecewise fit to this specific pose, in decimetres. Each row gives source
# and target height, offsets in X/Y and scale in X/Y. Keep adjacent bones
# together by interpolating the transformation along each limb or the spine.
TRUNK = [
    (8.2, .15, 0, .04, 1.08, 1.04),   # pelvis
    (8.95, .82, 0, .04, 1.08, 1.04),
    (9.67, 1.38, 0, .02, 1.04, 1.40),
    (10.4, 2.15, 0, .06, 1.01, 1.0),
    (11, 2.85, 0, .09, 1, .95),
    (12, 3.75, 0, .01, 1.01, .98),
    (12.42, 4.15, 0, .02, 1.04, 1),
    (13.7, 5.7, 0, -.08, 1.08, .85),
    (14.28, 6.15, 0, -.07, 1.09, .76),  # acromion
    (14.60, 6.55, 0, .01, 1.0, .82),
    (15.05, 7.01, 0, .25, .92, .92),
    (15.56, 7.51, 0, .24, .92, .92),    # mastoid
    (17.2, 9.16, 0, .24, .92, .92),
]
ARM = [
    (7.2, -1.08, .67, -1.19, .96, 1),
    (7.55, -.78, .65, -1.09, .96, 1),
    (8.02, -.12, .58, -.88, .98, 1),    # knuckles
    (8.55, .50, .47, -.68, 1, 1),
    (8.87, .92, .36, -.47, 1, 1),       # wrist
    (10, 2.15, .17, -.23, 1, 1),
    (11.2, 3.40, -.10, .09, 1.15, 1.18),  # elbow
    (12.82, 4.80, .15, -.02, 1, 1),
    (14.2, 5.99, .20, .02, 1, 1),
]
LEG = [
    (.45, -7.58, .34, .10, 1, 1),
    (.67, -7.34, .37, .10, .98, 1),     # ankle
    (2, -5.98, .33, -.06, 1, 1),
    (3.4, -4.4, .33, -.05, 1, 1),
    (4.65, -3.1, .20, .10, 1.20, 1.32),  # knee
    (6.5, -1.35, .19, .07, 1, 1),
    (7.7, -.28, .09, .08, 1, 1),
    (9.2, 1.05, .02, .04, 1.08, 1.04),
]


def fit(p, stations):
    heights, *columns = np.array(stations).T
    z, dx, dy, sx, sy = [np.interp(p[:, 2], heights, column) for column in columns]
    return np.column_stack((p[:, 0]*sx + dx, p[:, 1]*sy + dy, z))


def repose(p, name, side):
    sign = -1 if side == "left" else 1
    x, y, z = p.T
    x *= sign
    if name.endswith(("femur", "tibia", "fibula", "patella")):
        q = fit(p, LEG)
    elif z.max() < 1:
        # Turn both feet about their ankles.
        q = np.column_stack((1.11 + .95*(x-.77) - .36*(y+.07),
                             .04 + 1.08*(y+.07) + .32*(x-.77), -8.04 + z*1.04))
        # Narrow the forefoot and shorten the toes.
        q[:, 0] -= .10*np.maximum(0, q[:, 1]-.82) + .10*np.maximum(0, q[:, 0]-1.12)
        q[:, 1] -= .28*np.maximum(0, q[:, 1]-1.20)
        q[:, 2] -= .025*np.clip(1-abs(q[:, 1]-.85)/.55, 0, 1)
    elif name.endswith(("humerus", "radius", "ulna")) or x.min() > 1.8:
        q = fit(p, ARM)
        # Match the slight curl and splay of the template fingers.
        if z.max() < 9:
            if "thumb" in name or "first metacarpal" in name or "trapezium" in name:
                curl = np.clip((8.53-z)/.4, 0, 1)
                q[:, 0] += .08*curl - .15*np.clip((8.8-z)/.50, 0, 1)
                q[:, 1] += .20*curl - .06
                q[:, 2] -= .35*np.clip((8.77-z)/.72, 0, 1)
            else:
                q[:, 1] += .14*(x-2.55) - .16*np.clip(8.1-z, 0, .35)
                if "middle finger" in name:
                    q[:, 1] -= .11*np.clip(1-abs(z-7.62)/.28, 0, 1)
                if "ring finger" in name:
                    q[:, 1] -= .05*np.clip(1-abs(z-7.71)/.22, 0, 1)
                if "index finger" in name:
                    tip = np.clip((7.57-z)/.16, 0, 1)
                    q[:, 0] -= .07*tip
                    q[:, 1] += .06*tip
                if "little finger" in name:
                    q[:, 2] += .19*np.clip((8-z)/.46, 0, 1)
        if side == "left":
            # The left wrist is slightly narrower, with more flexed fingers.
            q[:, 0] -= .045*np.clip(1-abs(z-8.65)/.75, 0, 1)*np.clip((x-2.4)/.3, 0, 1)
            q[:, 1] -= .04*np.clip((9.3-z)/.6, 0, 1)
            if "finger" in name:
                q[:, 1] += .06*np.clip((7.7-z)/.27, 0, 1)
                q[:, 2] += .055*np.clip((8-z)/.6, 0, 1)
    else:
        q = fit(p, TRUNK)
        # Lift the upper edge of the sternum toward the jugular notch.
        lift = np.clip((z-13.65)/.36, 0, 1)*np.clip(y/.55, 0, 1)
        lift *= np.clip((.78-abs(x))/.48, 0, 1)*np.clip((14.6-z)/.35, 0, 1)
        q[:, 2] += .37*lift
        q[:, 1] += .01*lift
        if "scapula" in name:
            q[:, 2] -= .09*np.clip(-y/.3, 0, 1)
    q[:, 0] *= sign
    return q


def skeleton(path):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != DIGEST:
        raise ValueError("Unexpected source mesh. Check its encoding and pose before rebuilding.")
    length = struct.unpack_from("<I", data, 12)[0]
    model = json.loads(data[20:20+length])

    def accessor(index):
        a = model["accessors"][index]
        view = model["bufferViews"][a["bufferView"]]
        return a["count"], 28 + length + view["byteOffset"]

    points, triangles = [], []
    offset = 0
    for node in model["nodes"]:
        name = node["name"].lower()
        meta = node.get("extras", {})
        if meta.get("tissue") != "bone" and "costal cartilage" not in name:
            continue
        if name in ("ethmoid", "vomer", "sphenoid bone") or "nasal concha" in name:
            continue
        primitive = model["meshes"][node["mesh"]]["primitives"][0]
        n, start = accessor(primitive["attributes"]["POSITION"])
        # The pinned GLB packs three signed shorts and two padding bytes.
        raw = np.ndarray((n, 3), "<i2", data, start, strides=(8, 2))
        p = raw[:, [0, 2, 1]] * [-.001, .001, .001]  # right, anterior, superior
        q = repose(p, name, meta["side"])
        count, start = accessor(primitive["indices"])
        faces = np.frombuffer(data, "<u2", count, start).reshape(-1, 3).astype(np.int32)
        # Retain more detail on small bones and at the limb landmarks.
        fraction = .23 if q[:, 2].mean() > 7 or "rib" in name else .34
        if name.endswith(("femur", "tibia", "fibula", "humerus", "radius", "ulna", "hip bone")):
            fraction = .82
        target = max(120, int(len(faces)*fraction))
        if target < len(faces):
            q, faces = fast_simplification.simplify(q, faces, target_count=target)
        points.append(q)
        triangles.append(faces + offset)
        offset += len(q)
    return segment_mesh(np.vstack(points), np.vstack(triangles))


if __name__ == "__main__":
    output = Path(__file__).resolve().parents[1] / "placement" / "bones.glb"
    write_glb(output, *skeleton(Path(sys.argv[1])), credit=CREDIT, close_cuts=False)
