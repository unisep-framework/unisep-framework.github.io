import {segments, placementRecord, dot} from "./coordinates.js";
import {camera, projection, readSurface, Surface} from "./surface.js";
import {paint, colors} from "./overlays.js";

const get = id => document.getElementById(id);
const body = get("body"), model = get("model"), select = get("segment");
const plots = [...document.querySelectorAll(".projection-grid canvas")];
const landmarks = get("landmarks"), bones = get("bones"), dialog = get("record-dialog");
const segmentById = id => segments.find(s => s.id === Number(id));
let segment = segmentById(12);
// A mesh vertex near the worked shin example on the home page.
let sensor = [1.1779, .3137, -5.5577], example = true, record;
let mesh, skeleton, center, bounds, yaw, pitch, zoom, cursor, drag;
const surfaces = new Map();

function fit(canvas) {
  const ratio = Math.min(2, Math.max(1.5, window.devicePixelRatio));
  const width = Math.round(canvas.clientWidth*ratio), height = Math.round(canvas.clientHeight*ratio);
  if (canvas.width !== width || canvas.height !== height || !surfaces.has(canvas)) {
    canvas.width = width;
    canvas.height = height;
    surfaces.set(canvas, new Surface(mesh, width, height));
  }
  return surfaces.get(canvas);
}

function drawBody(id = segment.id) {
  const surface = fit(body);
  const scale = Math.min(body.width / 7.95, body.height / 17.8);
  surface.draw(camera([0, 0, .59], 0, 0, scale, body.width, body.height), id, "body", bones.checked && skeleton);
  paint(body, surface, segment, sensor, landmarks.checked, "body");
}

function drawModel() {
  const surface = fit(model);
  const {width, height} = model;
  const scale = Math.min(width * .71 / bounds[0], height * .71 / bounds[1]) * zoom;
  surface.draw(camera(center, yaw, pitch, scale, width, height), segment.id, "3d", bones.checked && skeleton);
  paint(model, surface, segment, sensor, landmarks.checked, "3d", cursor);
  get("zoom-in").disabled = zoom >= 2;
  get("zoom-out").disabled = zoom <= .6;
}

// These are orthographic views in the segment's own frame. They remain
// fixed when the 3D camera turns and always project the same sensor point.
function drawPlots() {
  const [x, y, z] = segment.axes;
  const reverse = a => a.map(n => -n);
  const left = segment.side === "left";
  get("side-name").textContent = left ? "Left side" : "Right side";
  // Look along X (side), Y (front) and Z (top), in heading order.
  const planes = [[left ? reverse(y) : y, z], [reverse(x), z], [reverse(x), reverse(y)]];
  plots.forEach((canvas, i) => {
    const surface = fit(canvas);
    const [right, up] = planes[i];
    const {width, height} = canvas;
    const extent = axis => {
      let radius = 0;
      const origin = dot(center, axis);
      for (const index of mesh.groups.get(segment.id)) {
        radius = Math.max(radius, Math.abs(dot(mesh.vertices[index], axis) - origin));
      }
      return 2 * radius;
    };
    const scale = Math.min(width * .53 / extent(right), height * .70 / extent(up));
    surface.draw(projection(center, right, up, scale, width, height), segment.id, "2d", bones.checked && skeleton);
    paint(canvas, surface, segment, sensor, landmarks.checked, "2d");
  });
}

function redraw() {
  drawBody();
  drawModel();
  drawPlots();
}

function resetView() {
  const foot = segment.name === "Foot";
  yaw = (segment.side === "left" ? -1 : 1) * (foot ? 1.15 : segment.side ? .63 : .4);
  pitch = foot ? .52 : .12;
  zoom = 1;
  cursor = null;
}

function updateRecord() {
  record = sensor && placementRecord(segment, sensor);
  get("clear").disabled = get("view-json").disabled = get("copy-coordinates").disabled = !record;
  get("placement-status").classList.toggle("empty", !record);
  get("placement-status").textContent = !record ? "Click the blue surface" : example ? "Example placement" : "Sensor placed";
  const directions = ["Subject’s right", "Anterior", "Superior"];
  const rows = segment.limits.map(([a, b], i) => {
    const row = document.createElement("div");
    row.className = "axis-row";
    const value = record ? record.Coordinates[i] + " %" : "—";
    row.innerHTML = `<div class="axis-value"><span><b style="color:${colors[i]}">${"XYZ"[i]}</b>${directions[i]}</span>
      <strong>${value}</strong></div><small>${a.name} → ${b.name}</small>`;
    return row;
  });
  get("values").replaceChildren(...rows);
  document.querySelectorAll(".feedback").forEach(el => el.textContent = "");
}

function choose(id) {
  if (segment.id !== Number(id)) {
    sensor = null;
    example = false;
  }
  segment = segmentById(id);
  select.value = segment.id;
  get("view-label").textContent = segment.label;
  get("model-message").textContent = "";
  const points = [...new Set(mesh.groups.get(segment.id))].map(i => mesh.vertices[i]);
  const min = [0,1,2].map(i => Math.min(...points.map(p => p[i])));
  const max = [0,1,2].map(i => Math.max(...points.map(p => p[i])));
  center = min.map((v, i) => (v + max[i])/2);
  const span = max.map((v, i) => v - min[i]);
  bounds = [Math.max(span[0], span[1]), Math.max(span[2], .67*span[1])];
  resetView();
  updateRecord();
  redraw();
}

function place(hit) {
  if (!hit) {
    get("model-message").textContent = "Choose a point on the blue surface.";
    return;
  }
  get("model-message").textContent = "";
  sensor = hit.point;
  example = false;
  cursor = null;
  updateRecord();
  repaint();
}

// Placement, landmark and cursor changes do not require new depth buffers.
function repaint() {
  paint(body, surfaces.get(body), segment, sensor, landmarks.checked, "body");
  paint(model, surfaces.get(model), segment, sensor, landmarks.checked, "3d", cursor);
  for (const canvas of plots) paint(canvas, surfaces.get(canvas), segment, sensor, landmarks.checked, "2d");
}

function hitAt(canvas, e) {
  const rect = canvas.getBoundingClientRect();
  return surfaces.get(canvas).pick((e.clientX-rect.left)*canvas.width/rect.width,
    (e.clientY-rect.top)*canvas.height/rect.height);
}

function controls() {
  for (const s of segments) select.add(new Option(s.label, s.id));
  select.addEventListener("change", () => choose(select.value));
  let hovered;
  body.addEventListener("pointermove", e => {
    if (e.pointerType === "touch") return;
    const id = hitAt(body, e)?.id;
    if (hovered === id) return;
    hovered = id;
    body.style.cursor = id ? "pointer" : "";
    body.title = id ? segmentById(id).label : "";
    drawBody(id);
  });
  body.addEventListener("pointerleave", () => {
    hovered = undefined;
    drawBody();
  });
  body.addEventListener("click", e => {
    const hit = hitAt(body, e);
    if (!hit) return;
    choose(hit.id);
    if (window.innerWidth <= 630) get("sensor-label").scrollIntoView({block: "start"});
  });
  landmarks.addEventListener("change", repaint);
  bones.addEventListener("change", redraw);
  get("clear").onclick = () => {
    sensor = null;
    example = false;
    get("model-message").textContent = "";
    updateRecord();
    repaint();
  };
  get("reset-view").onclick = () => { resetView(); drawModel(); };
  get("zoom-in").onclick = () => { zoom = Math.min(2, zoom * 1.2); drawModel(); };
  get("zoom-out").onclick = () => { zoom = Math.max(.6, zoom / 1.2); drawModel(); };
  model.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0) return;
    model.setPointerCapture(e.pointerId);
    drag = {x: e.clientX, y: e.clientY, yaw, pitch, moved: false};
    cursor = null;
    get("model-message").textContent = "";
  });
  let frame;
  model.addEventListener("pointermove", e => {
    if (!e.isPrimary) return;
    if (!drag) {
      model.style.cursor = hitAt(model, e) ? "crosshair" : "grab";
      return;
    }
    const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    model.style.cursor = "grabbing";
    yaw = drag.yaw + dx*.012;
    pitch = Math.max(-1.55, Math.min(1.55, drag.pitch + dy*.012));
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(drawModel);
  });
  model.addEventListener("pointerup", e => {
    if (!drag || !e.isPrimary) return;
    if (!drag.moved) place(hitAt(model, e));
    drag = null;
    model.style.cursor = "grab";
  });
  model.addEventListener("lostpointercapture", () => { drag = null; });
  model.addEventListener("keydown", e => {
    const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
    const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
    if (e.key === "Home") resetView();
    else if (e.key === "Enter" || e.key === " ") {
      const [x, y] = cursor || [model.clientWidth/2, model.clientHeight/2];
      place(surfaces.get(model).pick(x*model.width/model.clientWidth, y*model.height/model.clientHeight));
    } else if (dx || dy) {
      if (e.shiftKey) {
        const [x, y] = cursor || [model.clientWidth/2, model.clientHeight/2];
        cursor = [Math.max(1, Math.min(model.clientWidth-1, x+dx*4)), Math.max(1, Math.min(model.clientHeight-1, y+dy*4))];
      } else {
        yaw += dx*.15;
        pitch = Math.max(-1.55, Math.min(1.55, pitch + dy*.15));
      }
    } else return;
    e.preventDefault();
    drawModel();
  });
}

async function copy(button, text) {
  const feedback = button.parentElement.nextElementSibling;
  try {
    await navigator.clipboard.writeText(text);
    feedback.textContent = "Copied to clipboard.";
  } catch {
    feedback.textContent = "Select and copy the text manually. " + text;
  }
}

get("copy-coordinates").onclick = e => copy(e.currentTarget, record.Coordinates.join(", "));
get("view-json").onclick = () => {
  const json = JSON.stringify(record, null, 2);
  get("record").textContent = json;
  get("download").href = "data:application/json;charset=utf-8," + encodeURIComponent(json + "\n");
  get("download").download = "unisep-" + segment.label.toLowerCase().replaceAll(" ", "-") + ".json";
  dialog.querySelector(".feedback").textContent = "";
  dialog.showModal();
};
get("copy-json").onclick = e => copy(e.currentTarget, get("record").textContent);
dialog.querySelector(".btn-close").onclick = () => dialog.close();

async function loadMesh(file) {
  const response = await fetch(new URL(file, import.meta.url));
  if (!response.ok) throw new Error("Cannot load " + file);
  return readSurface(await response.arrayBuffer());
}

async function start() {
  [mesh, skeleton] = await Promise.all([loadMesh("body.glb"), loadMesh("bones.glb").catch(error => {
    console.warn(error);
    bones.checked = false;
    bones.disabled = true;
    bones.parentElement.title = "The skeleton could not load.";
    return null;
  })]);
  document.querySelector(".placement-layout").hidden = false;
  document.querySelector(".projections").hidden = false;
  controls();
  choose(segment.id);
  get("load-status").hidden = true;
  const resize = new ResizeObserver(redraw);
  for (const canvas of [body, model, ...plots]) resize.observe(canvas);
}

start().catch(error => {
  console.error(error);
  get("load-status").textContent = "The 3D preview could not load. Please reload the page.";
});
