// Orthographic rendering and picking share one depth buffer. This also works
// in browsers without WebGL. All positions stay in the model's X, Y, Z frame.
import {dot, subtract, cross} from "./coordinates.js";

// Both GLBs share the same 16 segment IDs. Only the skin has cut planes.
export function readSurface(buffer) {
  const size = new DataView(buffer).getUint32(12, true);
  const model = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, size)));
  function data(index, Type) {
    const view = model.bufferViews[model.accessors[index].bufferView];
    return new Type(buffer, 28 + size + view.byteOffset, view.byteLength / Type.BYTES_PER_ELEMENT);
  }
  const positions = data(0, Float32Array);
  const vertices = Array.from({length: positions.length / 3}, (_, i) => positions.subarray(3*i, 3*i+3));
  const normals = vertices.map(() => [0, 0, 0]);
  const groups = new Map();
  const caps = new Map();
  for (const {indices, extras} of model.meshes[0].primitives) {
    const faces = data(indices, Uint16Array);
    groups.set(extras.segment, faces);
    if (extras.caps != null) caps.set(extras.segment, data(extras.caps, Uint16Array));
    for (let i = 0; i < faces.length; i += 3) {
      const a = vertices[faces[i]], b = vertices[faces[i+1]], c = vertices[faces[i+2]];
      const n = cross(subtract(b, a), subtract(c, a));
      for (let j = i; j < i+3; j++) {
        const sum = normals[faces[j]];
        for (let k = 0; k < 3; k++) sum[k] += n[k];
      }
    }
  }
  for (const n of normals) {
    const length = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) n[k] /= length;
  }
  // At segment boundaries the depth buffer may only see the cut plane.
  // Use the nearest skin normal to recognize a landmark facing away.
  const landmarkNormals = new WeakMap();
  function normalAt(point) {
    if (!landmarkNormals.has(point)) {
      let nearest = Infinity;
      for (let i = 0; i < vertices.length; i++) {
        const p = vertices[i];
        const distance = (p[0]-point[0])**2 + (p[1]-point[1])**2 + (p[2]-point[2])**2;
        if (distance < nearest && dot(normals[i], normals[i]) > 0) {
          nearest = distance;
          landmarkNormals.set(point, normals[i]);
        }
      }
    }
    return landmarkNormals.get(point);
  }
  return {vertices, normals, groups, caps, normalAt};
}

export function camera(center, yaw, pitch, scale, width, height) {
  const s = Math.sin(yaw), c = Math.cos(yaw), t = Math.sin(pitch), u = Math.cos(pitch);
  return projection(center, [-c, s, 0], [-s*t, -c*t, u], scale, width, height);
}

export function projection(center, right, up, scale, width, height) {
  const front = cross(right, up);
  function project(p) {
    const v = subtract(p, center);
    return [width/2 + scale*dot(v, right), height/2 - scale*dot(v, up), dot(v, front)];
  }
  function unproject(x, y, depth) {
    return center.map((v, i) => v + ((x-width/2)*right[i] - (y-height/2)*up[i])/scale + depth*front[i]);
  }
  return {right, up, front, project, unproject, scale};
}

// Shading ramps from shadow to highlight, with pale adjacent anatomy for context.
const blue = [[15, 64, 129], [131, 197, 255], 255];
const gray = [[99, 121, 145], [237, 243, 250], 255];
const context = [[114, 139, 165], [223, 233, 244], 135];
const cut = [[184, 216, 248], [184, 216, 248], 255];
const bone = [[65, 87, 116], [255, 254, 242], 255];
const ink = [14, 33, 59];

// Show just the nearby segments so the rest of the body does not
// obscure the selected part (e.g. the far leg in a side view).
const adjacent = {
  1: [16, 2], 16: [1, 2], 2: [1, 16, 3, 6, 7, 8, 9], 3: [2, 6, 7, 8, 9, 10, 11],
  4: [8], 5: [9], 6: [2, 3, 16, 8], 7: [2, 3, 16, 9], 8: [4, 6], 9: [5, 7],
  10: [3, 11, 12, 13], 11: [3, 10, 12, 13], 12: [10, 14], 13: [11, 15], 14: [12], 15: [13]
};

export class Surface {
  constructor(model, width, height) {
    this.model = model;
    this.width = width;
    this.height = height;
    this.image = new ImageData(width, height);
    this.depth = new Float32Array(width * height);
    this.region = new Uint8Array(width * height);
  }

  groupRenderer(view) {
    const {vertices, normals} = this.model;
    const points = new Array(vertices.length);
    const project = i => {
      if (points[i]) return points[i];
      const n = normals[i], z = dot(n, view.front);
      const key = -.51*dot(n, view.right) + .57*dot(n, view.up) + .64*z;
      const light = Math.max(0, key) * .75 + .15*z + .16*(1-z)**2;
      points[i] = [...view.project(vertices[i]), Math.max(0, Math.min(1, light))];
      return points[i];
    };

    return (id, faces, palette) => {
      for (let i = 0; i < faces.length; i += 3) {
        this.triangle(project(faces[i]), project(faces[i+1]), project(faces[i+2]), palette, id);
      }
    };
  }

  draw(view, selected, mode = "3d", skeleton = null) {
    const overview = mode === "body";
    this.view = view;
    this.image.data.fill(0);
    this.region.fill(0);
    this.depth.fill(-Infinity);
    const {groups} = this.model;
    const drawGroup = this.groupRenderer(view);
    const others = mode === "3d" ? adjacent[selected] : [];
    for (const id of overview ? groups.keys() : others) {
      if (id !== selected) drawGroup(id, groups.get(id), overview ? gray : context);
    }
    if (!overview) {
      // Keep neighbouring anatomy for landmark visibility, separate from picking.
      if (mode === "3d") {
        this.contextDepth ??= new Float32Array(this.depth.length);
        this.contextDepth.set(this.depth);
      }
      // Neighbouring segments are only a silhouette. Never pick them or
      // let them occlude the selected surface as it turns.
      this.depth.fill(-Infinity);
      this.region.fill(0);
      // Fill the cut planes, but reserve region 0 for non-pickable areas.
      drawGroup(0, this.model.caps.get(selected), mode === "2d" ? cut : context);
    }
    drawGroup(selected, groups.get(selected), blue);
    if (skeleton) this.showBones(skeleton, selected, mode);
    if (overview) this.outline();
    return this.image;
  }

  // Only mix colour into the skin. Picking, landmark occlusion and the
  // outline all continue to use the original skin depth and segment IDs.
  showBones(skeleton, selected, mode) {
    const {width, height, image, view} = this;
    if (this.boneLayer?.model !== skeleton) this.boneLayer = new Surface(skeleton, width, height);
    const layer = this.boneLayer;
    const render = layer.groupRenderer(view);
    const {depth, region} = layer;
    depth.fill(-Infinity);
    const overview = mode === "body";
    const groups = overview ? skeleton.groups.keys() :
      mode === "3d" ? [...adjacent[selected], selected] : [selected];
    layer.skin = mode === "3d" ? this : null;
    layer.selected = selected;
    for (const id of groups) render(id, skeleton.groups.get(id), bone);
    const rgb = image.data;
    const detail = layer.image.data;
    for (let i = 0; i < depth.length; i++) {
      if (depth[i] === -Infinity || !rgb[4*i+3]) continue;
      const active = this.region[i] === selected || region[i] === selected;
      if (overview && region[i] !== this.region[i]) continue;
      const surface = active || overview ? this.depth[i] : this.contextDepth[i];
      const distance = Math.max(0, surface - depth[i]);
      // A fine ink contour distinguishes adjoining bones at the joints.
      const edge = depth[i] - .12 > Math.min(depth[i-1], depth[i+1], depth[i-width], depth[i+width]);
      const opacity = (active ? .41 : overview ? .27 : .24) * (edge ? 1.55 : 1) / (1 + distance*.58);
      for (let k = 0; k < 3; k++) {
        const j = 4*i+k;
        const value = edge ? ink[k] : detail[j];
        rgb[j] += opacity*(value-rgb[j]);
      }
    }
  }

  // Barycentric interpolation gives both the visible surface depth and
  // smooth lighting at every pixel, including oblique and rear views.
  triangle(a, b, c, [dark, light, opacity], id) {
    const [ax, ay, az, al] = a;
    const bx = b[0]-ax, by = b[1]-ay, cx = c[0]-ax, cy = c[1]-ay;
    const area = bx*cy - by*cx;
    if (area >= 0) return;
    const {width, height, image, depth, region} = this;
    const x0 = Math.max(0, Math.ceil(Math.min(ax,b[0],c[0])));
    const x1 = Math.min(width-1, Math.max(ax,b[0],c[0]));
    const y0 = Math.max(0, Math.ceil(Math.min(ay,b[1],c[1])));
    const y1 = Math.min(height-1, Math.max(ay,b[1],c[1]));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const u = ((x-ax)*cy - (y-ay)*cx) / area;
        const v = ((y-ay)*bx - (x-ax)*by) / area;
        if (u < 0 || v < 0 || u+v > 1) continue;
        const pos = y*width+x;
        const z = az + u*(b[2]-az) + v*(c[2]-az);
        if (z <= depth[pos]) continue;
        if (this.skin) {
          // Keep the joint continuous where an adjoining bone crosses a
          // segment cut, without drawing a distant limb over the selection.
          const skinZ = this.skin.depth[pos];
          if (id === this.selected && skinZ === -Infinity) continue;
          if (id !== this.selected && this.skin.region[pos] && (z > skinZ || z < skinZ-.65)) continue;
        }
        depth[pos] = z;
        region[pos] = id;
        if (id === 0 && opacity < 255 && image.data[4*pos+3]) continue;
        const shade = al + u*(b[3]-al) + v*(c[3]-al);
        for (let k = 0; k < 3; k++) image.data[4*pos+k] = dark[k] + shade*(light[k]-dark[k]);
        image.data[4*pos+3] = opacity;
      }
    }
  }

  outline() {
    const {region, image, width} = this;
    for (let i = 0; i < region.length; i++) {
      if (!region[i]) continue;
      if ((region[i+1] && region[i+1] !== region[i]) ||
          (region[i+width] && region[i+width] !== region[i])) image.data[4*i+3] = 0;
    }
  }

  pick(x, y) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || x >= this.width || y < 0 || y >= this.height) return null;
    const i = y*this.width+x;
    if (!this.region[i]) return null;
    return {id: this.region[i], point: this.view.unproject(x, y, this.depth[i])};
  }
}
