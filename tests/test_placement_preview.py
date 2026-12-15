"""Cross-check the static preview against the landmark table, schema and Python geometry."""
import json
from pathlib import Path
import shutil
import subprocess

import numpy as np
import pytest

from scripts.table_inventory import DEFAULT_TABLE, parse_table
from scripts.validate_examples import make_validator
from unisep import normalized_coordinates, orthonormal_frame


@pytest.fixture(scope="module")
def preview():
    node = shutil.which("node")
    if not node or int(subprocess.check_output([node, "-p", "process.versions.node.split('.')[0]"])) < 22:
        pytest.skip("Preview integration check requires Node.js 22+")
    # Exercise the actual browser modules without requiring a graphical environment.
    script = """
    import assert from "node:assert/strict";
    import {readFileSync} from "node:fs";
    import {segments, placementRecord} from "./placement/coordinates.js";
    import {camera, readSurface, Surface} from "./placement/surface.js";
    globalThis.ImageData = class {
      constructor(w, h) { this.data = new Uint8ClampedArray(4*w*h); }
    };
    const mesh = readSurface(readFileSync("placement/body.glb").buffer);
    const bones = readSurface(readFileSync("placement/bones.glb").buffer);
    assert.deepEqual([...bones.groups.keys()], [...mesh.groups.keys()]);
    const surface = new Surface(mesh, 320, 620);
    function checkBones(view, id, mode) {
      const before = surface.draw(view, id, mode).data.slice();
      const depth = surface.depth.slice(), region = surface.region.slice();
      const context = surface.contextDepth?.slice();
      const after = surface.draw(view, id, mode, bones).data;
      // Bone shading must be visible inside each segment without moving
      // the skin, changing the pick mask or altering landmark visibility.
      assert.deepEqual(surface.region, region);
      assert.deepEqual(surface.depth, depth);
      assert.deepEqual(surface.contextDepth, context);
      let changed = 0;
      for (let i = 0; i < region.length; i++) {
        const j = 4*i;
        assert.equal(before[j+3], after[j+3]);
        if (region[i] === id && before[j] !== after[j]) changed++;
      }
      assert(changed > 10, "No skeleton on segment " + id + " in " + mode);
    }
    const front = camera([0,0,.59], 0, 0, 34, 320, 620);
    checkBones(front, 12, "body");
    assert.equal(surface.pick(0,0), null);
    assert.deepEqual(new Set(surface.region), new Set([0, ...segments.map(s => s.id)]));
    const rows = segments.map(segment => {
      const points = [...new Set(mesh.groups.get(segment.id))].map(i => mesh.vertices[i]);
      const extreme = fn => [0,1,2].map(i => fn(...points.map(p => p[i])));
      const lo = extreme(Math.min), hi = extreme(Math.max);
      const center = lo.map((v, i) => (v+hi[i])/2);
      const samples = [0, .8, Math.PI].map(yaw => {
        const view = camera(center, yaw, .1, 60, 320, 620);
        checkBones(view, segment.id, yaw === 0 ? "2d" : "3d");
        const first = surface.region.indexOf(segment.id);
        assert(first >= 0);
        const x = first % 320, y = Math.floor(first/320);
        const hit = surface.pick(x, y);
        const [px, py] = view.project(hit.point);
        assert(Math.abs(px-x) < 1e-5 && Math.abs(py-y) < 1e-5);
        assert.equal(surface.pick(0,0), null);
        return {point: hit.point, record: placementRecord(segment, hit.point)};
      });
      return {segment, samples};
    });
    console.log(JSON.stringify(rows));
    """
    return json.loads(subprocess.check_output(
        [node, "--input-type=module", "-e", script], cwd=Path(__file__).resolve().parents[1]))


def test_preview_inventory_and_records(preview):
    table = parse_table(DEFAULT_TABLE.read_text(encoding="utf-8"))
    expected = {(r["name"], r["side"]): r["segment"] for r in table}
    validator = make_validator()
    for row in preview:
        segment = row["segment"]
        index = expected.pop((segment["name"], segment.get("side")))
        for sample in row["samples"]:
            record = sample["record"]
            validator.validate(record)
            assert record["BodySegment"] == segment["name"]
            assert record.get("Side") == segment.get("side")
            assert str(record.get("SegmentIndex", "n/a")) == index
            assert record["MeasurementMethod"] == "template"
    assert not expected


def test_preview_coordinates_match_reference(preview):
    for row in preview:
        segment = row["segment"]
        limits = {k: np.array([a["point"], b["point"]]) for k, (a, b) in zip("XYZ", segment["limits"])}
        secondary = "Y" if segment["name"] in ("Hand", "Foot", "Neck") else "Z"
        vectors = {k: b-a for k, (a, b) in limits.items()}
        if segment["name"] == "Torso-chest":
            vectors["Z"] = [0, 0, 1]
        frame = orthonormal_frame("X", vectors["X"], secondary, vectors[secondary])
        for i, axis in enumerate("XYZ"):
            assert frame[axis][i] > 0
            assert segment["axes"][i] == pytest.approx(frame[axis])
        for sample in row["samples"]:
            values = normalized_coordinates(sample["point"], limits, frame)
            coordinates = sample["record"]["Coordinates"]
            assert all(isinstance(value, int) for value in coordinates)
            assert coordinates == [int(np.floor(values[k] + .5)) for k in "XYZ"]
