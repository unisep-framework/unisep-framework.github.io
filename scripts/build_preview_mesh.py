"""Rebuild placement/body.glb from the two CC BY 4.0 SMPL-Body sample OBJs.

Usage: python scripts/build_preview_mesh.py /path/to/Textured_Mesh_samples
Source: https://github.com/Meshcapade/SMPL_texture_samples
SMPL-Body, Max Planck Institute for Intelligent Systems, Loper et al. (2015)
https://smpl.is.tue.mpg.de/bodylicense.html | https://creativecommons.org/licenses/by/4.0/

Average corresponding vertices, repose the limbs, cut at segment boundaries
and save as an untextured glTF. The cuts and pose are illustrative choices for
this mesh. If they change, review the fiducials in placement/coordinates.js.
"""
import hashlib
import json
from pathlib import Path
import struct
import sys

import numpy as np


DIGESTS = {
    "male": "2c323fc8082fb7e8cb9d68fb4d7d1843b0614c8b2a040958ae90669bc6e620de",
    "female": "5a13c4b5f3d7c735faf7547aac6639cee881b7a318e32f7fd19513c537541a52",
}


def read_sample(directory, name):
    data = (directory / f"SMPL_{name}.obj").read_bytes()
    if hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest() != DIGESTS[name]:
        raise ValueError(f"Unexpected SMPL_{name}.obj. Check topology and pose before substituting.")
    lines = data.decode().splitlines()
    points = [[float(v) for v in line.split()[1:]] for line in lines if line.startswith("v ")]
    faces = [[int(v.split("/")[0])-1 for v in line.split()[1:]] for line in lines if line.startswith("f ")]
    # Local X right, Y anterior, Z superior, in decimetres.
    return np.array(points)[:, [0, 2, 1]] * [-10, 10, 10] - [0, 0, 8], np.array(faces)


def turn(points, angle, axis):
    i, j = (axis+1) % 3, (axis+2) % 3
    x, y = points[..., i], points[..., j]
    c, s = np.cos(angle), np.sin(angle)
    result = points.copy()
    result[..., i], result[..., j] = c*x - s*y, s*x + c*y
    return result


def smooth(t):
    t = np.clip(t, 0., 1.)
    return t*t*(3 - 2*t)


def repose(v):
    # Work in the right half-space to pose the limbs symmetrically. Blend
    # rotations gradually near the joints to keep the surface continuous.
    side = np.sign(v[:, 0])
    v[:, 0] *= side
    x, y, z = v.T
    arm = ((z > 4.18) & (x > 1.68)) | (
        (z <= 4.18) & (z > -.75) & (x > 1.86 + np.maximum(0, (4.-z)*.27)))
    q = v[arm]
    shoulder = np.array([1.78, -.03, 5.75])
    elbow = np.array([2.77, -.085, 3.54])
    wrist = np.array([3.91, .83, 1.43])
    upper = turn(q - shoulder, .20*smooth((q[:, 0]-1.68)/.65), 1) + shoulder
    new_elbow = turn(elbow - shoulder, .20, 1) + shoulder
    lower = turn(q - elbow, .495, 1)
    bend = smooth((.5 - lower[:, 2] + .3*lower[:, 1])/1.03)
    lower = turn(lower, -.37*bend, 0)
    lower = turn(lower, -1.85*smooth((-lower[:, 2]+.18)/2.58), 2)
    pivot = turn(turn(turn(wrist-elbow, .495, 1), -.37, 0), -1.85, 2)
    hand = smooth((pivot[2]-lower[:, 2]+.13)/.37)
    lower = turn(turn(lower-pivot, .15*hand, 2), -.35*hand, 0) + pivot
    lower = turn(lower, -.235, 1) + new_elbow
    v[arm] = upper*(1.-bend[:, None]) + lower*bend[:, None]

    leg = (z < -2.35) & ~arm
    q = v[leg]
    knee = np.array([1.065, .13, -3.1])
    ankle = np.array([1.64, .01, -7.35])
    q = turn(q-ankle, .212*smooth((-q[:, 2]-6.25)/1.1), 2) + ankle
    v[leg] = turn(q-knee, .123*smooth((-q[:, 2]-2.35)/1.45), 1) + knee
    v[:, 0] *= side


def segment_mesh(vertices, faces):
    pool = {}
    groups = {i: [] for i in range(1, 17)}  # internal ID 16 for Neck

    def emit(poly, index):
        ids = [pool.setdefault(tuple(p.round(4)), len(pool)) for p in poly]
        for i in range(2, len(ids)):
            triangle = [ids[0], ids[i-1], ids[i]]
            if len(set(triangle)) == 3:
                groups[index].extend(triangle)

    def cut(poly, plane, index):
        """Keep both sides of each cut and share the new edge vertices."""
        positive, negative = [], []
        values = [plane(*p) for p in poly]
        for i, value in enumerate(values):
            if (value >= 0) != (values[i-1] >= 0):
                t = value/(value-values[i-1])
                p = poly[i]*(1.-t) + poly[i-1]*t
                positive.append(p)
                negative.append(p)
            (positive if value >= 0 else negative).append(poly[i])
        emit(positive, index)
        return negative

    if faces.shape[1] == 4:
        faces = faces[:, [[0, 1, 2], [2, 3, 0]]].reshape(-1, 3)
    for p in vertices[faces]:
        x, _, z = p.mean(0)
        side = int(x < 0)
        if z > 5.9:
            p = cut(p, lambda x, y, z: z-7.51+.76*max(0, y-.10)+.20*min(0, y-.10), 1)
            p = cut(p, lambda x, y, z: z-6.48+.055*(y-.35)-.37*max(0, abs(x)-.46), 16)
            if not len(p):
                continue
        if z > -1.45 and abs(x) > 1.69 + max(0., (3.50-z)*.19):
            p = cut(p, lambda x, y, z: .91-z+.238*(abs(x)-2.89), 4+side)
            p = cut(p, lambda x, y, z: 3.4-z+.22*(abs(x)-2.31), 8+side)
            p = cut(p, lambda x, y, z: abs(x)-1.787-.055*(z-5.3), 6+side)
            if not len(p):
                continue
        p = cut(p, lambda x, y, z: z-4.15, 2)
        p = cut(p, lambda x, y, z: z-1.14, 3)
        if z > -2:  # Split the joined upper thighs along the midline.
            emit(cut(p, lambda x, y, z: x, 10), 11)
            continue
        p = cut(p, lambda x, y, z: z+3.1, 10+side)
        p = cut(p, lambda x, y, z: z+7.34, 12+side)
        emit(p, 14+side)
    return list(pool), groups


def caps(points, faces):
    """Close each boundary loop separately for display, never for picking."""
    edges = set()
    for a, b, c in np.array(faces).reshape(-1, 3):
        for i, j in [(a, b), (b, c), (c, a)]:
            if (j, i) in edges:
                edges.remove((j, i))
            else:
                edges.add((i, j))
    boundary = dict(sorted(edges))
    assert len(boundary) == len(edges)
    indices = []
    while boundary:
        start = i = next(iter(boundary))
        center = len(points)
        loop = []
        while True:
            loop.append(points[i])
            j = boundary.pop(i)
            indices.extend([center, j, i])
            i = j
            if i == start:
                break
        points.append(np.mean(loop, axis=0))
    return indices


BODY_CREDIT = ("Adapted from SMPL-Body, Max Planck Institute for Intelligent Systems, Meshcapade samples, "
               "CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ (averaged, reposed and segmented)")


def write_glb(path, points, groups, *, credit=BODY_CREDIT, close_cuts=True):
    cuts = {i: caps(points, faces) for i, faces in groups.items()} if close_cuts else {}
    assert len(points) < 65536
    positions = np.array(points, dtype="<f")
    blob = bytearray(positions.tobytes())
    views = [dict(buffer=0, byteOffset=0, byteLength=len(blob), target=34962)]
    accessors = [dict(componentType=5126, count=len(points), type="VEC3", bufferView=0,
                      min=positions.min(0).tolist(), max=positions.max(0).tolist())]

    def indices(values):
        array = np.array(values, dtype="<H")
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=array.nbytes, target=34963))
        accessors.append(dict(componentType=5123, count=len(array), type="SCALAR", bufferView=len(views)-1))
        blob.extend(array.tobytes())
        blob.extend(b"\0" * (-len(blob) % 4))
        return len(accessors)-1

    primitives = []
    for i, faces in groups.items():
        primitive = dict(attributes={"POSITION": 0}, indices=indices(faces), extras=dict(segment=i))
        if close_cuts:
            primitive["extras"]["caps"] = indices(cuts[i])
        primitives.append(primitive)
    model = dict(asset=dict(version="2.0", copyright=credit), scene=0, scenes=[dict(nodes=[0])],
                 nodes=[dict(mesh=0, rotation=[-.70710678, 0, 0, .70710678], scale=[.1]*3)],
                 meshes=[dict(primitives=primitives)], accessors=accessors, bufferViews=views,
                 buffers=[dict(byteLength=len(blob))])
    header = json.dumps(model, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    with path.open("wb") as file:
        file.write(struct.pack("<4sIII4s", b"glTF", 2, len(header)+len(blob)+28, len(header), b"JSON"))
        file.write(header)
        file.write(struct.pack("<I4s", len(blob), b"BIN\0"))
        file.write(blob)


if __name__ == "__main__":
    directory = Path(sys.argv[1])
    male, faces = read_sample(directory, "male")
    female, other_faces = read_sample(directory, "female")
    assert np.array_equal(faces, other_faces)
    vertices = (male + female) / 2
    repose(vertices)
    output = Path(__file__).resolve().parents[1] / "placement" / "body.glb"
    write_glb(output, *segment_mesh(vertices, faces))
