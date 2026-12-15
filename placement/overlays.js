import {dot, segments} from "./coordinates.js";

export const colors = ["#c52c3b", "#147d53", "#2268cf"];
const red = "#c42f3b";
function fiducials(segment) {
  const marks = new Set(segment.limits.flat());
  for (const mark of marks) {
    // Include the individual landmarks underlying midpoints (e.g. PSIS).
    for (const end of mark.ends || []) marks.add(end);
  }
  return [...marks];
}
const allLandmarks = [...new Set(segments.flatMap(fiducials))].filter(p => !p.internal);

function circle(ctx, x, y, radius, fill, stroke, width) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI*2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

function line(ctx, x, y, x2, y2, stroke, width = 1) {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x2, y2);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.stroke();
}

function axes(ctx, view, segment, height, size) {
  const x = size + 22, y = height - size - 22;
  ctx.font = "600 12px system-ui";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  segment.axes.forEach((v, i) => {
    const dx = dot(v, view.right), dy = -dot(v, view.up);
    if (Math.hypot(dx, dy) < .15) return;
    line(ctx, x, y, x + dx*size, y + dy*size, colors[i], 1.8);
    circle(ctx, x + dx*size, y + dy*size, 2, colors[i], colors[i], 1);
    ctx.fillStyle = colors[i];
    ctx.fillText("XYZ"[i], x + dx*(size+11), y + dy*(size+11));
  });
  circle(ctx, x, y, 2.5, "#4b5c71", "white", 1);
}

// Each axis has its own pair of limits. Centre its line on that pair,
// keeping the direction of the orthogonal frame even for offset landmarks.
function segmentAxes(ctx, view, segment, project) {
  segment.axes.forEach((axis, i) => {
    const dx = dot(axis, view.right), dy = -dot(axis, view.up);
    if (Math.hypot(dx, dy) < .5) return; // Normal to this projection.
    const [a, b] = segment.limits[i].map(m => project(m.point));
    const x = (a.x+b.x)/2, y = (a.y+b.y)/2;
    const half = ((b.x-a.x)*dx + (b.y-a.y)*dy)/2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(dy, dx));
    ctx.beginPath();
    ctx.moveTo(-half-9, 0);
    ctx.lineTo(half+11, 0);
    ctx.moveTo(half+6, -2.5);
    ctx.lineTo(half+11, 0);
    ctx.lineTo(half+6, 2.5);
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(255,255,255,.75)";
    ctx.lineWidth = 2.3;
    ctx.stroke();
    ctx.strokeStyle = colors[i];
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
  });
}

// Arrange each column from top to bottom, leaving space for the controls
// and the orientation guide. Stagger points that coincide in projection.
function labels(ctx, marks, w, h, interactive) {
  ctx.font = (w < 365 ? "11px" : "12px") + " system-ui";
  ctx.textBaseline = "middle";
  for (const left of [true, false]) {
    const group = marks.filter(m => (m.x < w/2) === left).sort((a,b) => a.y-b.y);
    const top = interactive ? 51 : 15;
    const bottom = h - (left ? (interactive ? 102 : 82) : 14);
    let last = top-20;
    group.forEach((m, i) => {
      const width = ctx.measureText(m.name).width;
      const gap = Math.min(20, (bottom-top)/Math.max(1,group.length-1));
      const x = left ? Math.max(width+12, Math.min(w*.28, m.x-42))
                     : Math.min(w-width-12, Math.max(w*.72, m.x+42));
      const shift = Math.abs(x-m.x) < 20 ? 32 : 12;
      const limit = bottom - (group.length-1-i)*gap;
      let y = Math.min(limit, Math.max(last+gap, m.y-shift));
      if (interactive && !left && y < 126 && x+width > w-59) y = 126;
      if (Math.abs(y-m.y) < 14 && Math.abs(x-m.x) < 25) y = Math.min(limit, m.y+17);
      if (y > limit) return;
      last = y;
      ctx.save();
      if (m.hidden) ctx.globalAlpha = .4;
      line(ctx, m.x, m.y, x, y, "#8b535c");
      ctx.textAlign = left ? "right" : "left";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(255,255,255,.92)";
      ctx.fillStyle = "#982734";
      ctx.strokeText(m.name, x + (left ? -4 : 4), y);
      ctx.fillText(m.name, x + (left ? -4 : 4), y);
      ctx.restore();
    });
  }
}

export function paint(canvas, surface, segment, sensor, landmarks, mode, cursor) {
  const ctx = canvas.getContext("2d");
  const {view, image} = surface;
  const w = canvas.clientWidth, h = canvas.clientHeight, ratio = canvas.width / w;
  const overview = mode === "body", interactive = mode === "3d";
  ctx.putImageData(image, 0, 0);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  function project(point, landmark) {
    const [x, y, z] = view.project(point);
    const index = Math.round(y)*surface.width + Math.round(x);
    let hidden = surface.depth[index] > z + .055;
    if (landmark && !hidden) {
      hidden = (interactive && surface.contextDepth[index] > z + .055) ||
        (!landmark.internal && dot(surface.model.normalAt(point), view.front) < 0);
    }
    return {x: x/ratio, y: y/ratio, hidden};
  }
  const pin = sensor && project(sensor);
  if (mode === "2d") {
    if (pin) {
      ctx.setLineDash([4, 4]);
      line(ctx, 10, pin.y, w-10, pin.y, "#895b0ab0");
      line(ctx, pin.x, 10, pin.x, h-10, "#895b0ab0");
      ctx.setLineDash([]);
    }
    segmentAxes(ctx, view, segment, project);
  }
  if (!overview) axes(ctx, view, segment, h, interactive ? 26 : 17);
  if (landmarks) {
    const marks = (overview ? allLandmarks : fiducials(segment))
      .map(m => ({...m, ...project(m.point, m)}))
      .filter(m => m.x >= 0 && m.x < w && m.y >= 0 && m.y < h);
    if (!overview) labels(ctx, marks, w, h, interactive);
    for (const {x, y, hidden, internal} of marks) {
      const radius = overview ? 2.4 : 4;
      circle(ctx, x, y, radius, red, "white", overview ? .9 : 1.35);
      if (hidden || internal) circle(ctx, x, y, radius*.46, "white", "white", .5);
    }
  }
  if (pin) {
    const {x, y, hidden} = pin;
    const r = overview ? 4 : interactive ? 8 : 6;
    if (hidden && interactive) ctx.setLineDash([3, 3]);
    circle(ctx, x, y, r+1, "white", "#573e18", 1.2);
    ctx.setLineDash([]);
    circle(ctx, x, y, r*.72, "#ffae00", "#764d00", .9);
    if (hidden && interactive) circle(ctx, x, y, 3.2, "white", "white", .5);
  }
  if (cursor) {
    const [x, y] = cursor;
    line(ctx, x-10, y, x+10, y, "#102e4c", 2);
    line(ctx, x, y-10, x, y+10, "#102e4c", 2);
  }
}
