// Nominal fiducials on the posed SMPL-Body template in body.glb, expressed
// in the mesh's local coordinates. These are specific to this template.
export const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
export const subtract = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
export const cross = (a, b) => [
  a[1]*b[2] - a[2]*b[1], a[2]*b[0] - a[0]*b[2], a[0]*b[1] - a[1]*b[0]
];
const unit = v => v.map(x => x / Math.hypot(...v));
const landmark = (name, ...point) => ({name, point});
function midpoint(name, a, b) {
  return {name, point: a.point.map((x, i) => (x + b.point[i])/2), internal: true, ends: [a, b]};
}

const mastoids = [
  landmark("Left mastoid", -.63, .14, 7.52),
  landmark("Right mastoid", .62, .14, 7.52)
];
const mmp = midpoint("Mastoid midpoint", ...mastoids);
const shoulders = [
  landmark("Left acromion", -1.83, -.11, 6.14),
  landmark("Right acromion", 1.83, -.07, 6.10)
];
const c7 = landmark("C7", 0, -.61, 6.53);
const xiphoid = landmark("Xiphoid process", -.01, 1.43, 4.15);
const asis = [
  landmark("Left ASIS", -1.29, 1.02, 1.37),
  landmark("Right ASIS", 1.30, 1.02, 1.37)
];

// Each pair gives the 0% and 100% landmarks in the anatomical table.
// The neck has a local mesh ID but no Hanavan index.
const definitions = [
  [1, "Head", [
    [landmark("Left helix–tragus", -.78, .27, 8.03), landmark("Right helix–tragus", .77, .27, 8.03)],
    [landmark("Inion", 0, -.74, 8.06), landmark("Nasion", -.01, 1.30, 8.08)],
    [mmp, landmark("Vertex", 0, .26, 9.226)]
  ]],
  [16, "Neck", [mastoids, [c7, landmark("Jugular notch", .01, .66, 6.46)], [c7, mmp]]],
  [2, "Torso-chest", [shoulders, [c7, xiphoid], [xiphoid, c7]]],
  [3, "Abdomen", [
    asis,
    [midpoint("PSIS midpoint", landmark("Left PSIS", -.48, -1.17, 1.33), landmark("Right PSIS", .48, -1.17, 1.33)),
      midpoint("ASIS midpoint", ...asis)],
    [landmark("Navel", -.02, 1.63, 2.17), xiphoid]
  ]]
];

for (const side of ["right", "left"]) {
  const left = side === "left";
  const point = (name, x, y, z) => landmark(name, left ? -x : x, y, z);
  // Both X axes point towards the subject's right.
  const across = (medial, lateral) => left ? [lateral, medial] : [medial, lateral];
  const wrist = across(
    point("Ulnar styloid", 2.61, -.06, .84), point("Radial styloid", 3.18, -.17, .98));
  const wristCenter = midpoint("Wrist midpoint", ...wrist);
  const lhe = point("Lateral epicondyle", 2.72, .01, 3.49);
  const elbow = across(point("Medial epicondyle", 1.90, -.02, 3.31), lhe);
  const elbowDepth = [point("Olecranon", 2.29, -.47, 3.40), point("Cubital fossa", 2.30, .39, 3.40)];
  const knee = across(point("Medial epicondyle", .43, .01, -3.1), point("Lateral epicondyle", 1.68, .02, -3.1));
  const patella = point("Patella", 1.16, left ? .84 : .79, -3.1);
  const kneeDepth = [point("Popliteal fossa", 1.14, -.49, -3.1), patella];
  const ankle = across(point("Medial malleolus", .77, .11, -7.34), point("Lateral malleolus", 1.44, -.06, -7.34));
  const ankleCenter = midpoint("Ankle midpoint", ...ankle);
  const heel = point("Heel", 1.07, -.57, -7.86);
  const add = (id, name, ...limits) => definitions.push([id + Number(left), name, limits, side]);
  add(6, "Upper-arm", elbow, elbowDepth, [midpoint("Elbow midpoint", ...elbow), shoulders[left ? 0 : 1]]);
  add(8, "Forearm", wrist, elbowDepth, [wristCenter, lhe]);
  add(4, "Hand", wrist,
    [point("Dorsal surface", 2.91, -.37, .92), point("Palmar surface", 2.85, .15, .90)],
    [point("Third MCP", 3.07, -.51, -.13), wristCenter]);
  add(10, "Thigh", knee, kneeDepth, [midpoint("Knee midpoint", ...knee), point("Greater trochanter", 1.86, .03, .72)]);
  add(12, "Lower-leg", ankle, kneeDepth, [ankleCenter, patella]);
  add(14, "Foot", ankle, [heel, point("First metatarsal head", .63, 1.33, -7.83)], [heel, ankleCenter]);
}

// Take X first. Use the longitudinal reference for the thorax, and the
// depth pair for the neck, hand and foot where the Z endpoints are offset
// in depth. Otherwise use Z as in scripts/check_conventions.py.
export const segments = definitions.map(([id, name, limits, side]) => {
  const vectors = limits.map(([a, b]) => subtract(b.point, a.point));
  const x = unit(vectors[0]);
  const useDepth = ["Neck", "Hand", "Foot"].includes(name);
  const vertical = name === "Torso-chest" ? [0, 0, 1] : vectors[2];
  const y = unit(cross(useDepth ? cross(x, vectors[1]) : vertical, x));
  const z = cross(x, y);
  const label = side ? (side === "left" ? "Left " : "Right ") + name.toLowerCase().replace("-", " ") : name;
  return {id, label, name, side, limits, axes: [x, y, z]};
});

export function placementRecord(segment, point) {
  const {name, side, id, axes, limits} = segment;
  const coordinates = axes.map((axis, i) => {
    const [a, b] = limits[i];
    const value = 100 * dot(subtract(point, a.point), axis) / dot(subtract(b.point, a.point), axis);
    return Math.round(value); // Positions outside the landmarks are valid.
  });
  return {
    BodySegment: name,
    ...(side && {Side: side}),
    ...(id !== 16 && {SegmentIndex: id}),
    Coordinates: coordinates,
    CoordinateUnits: "percent",
    MeasurementMethod: "template",
    Description: "Nominal placement on the UNISEP SMPL-Body preview template."
  };
}
