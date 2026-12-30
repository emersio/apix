import {
  alphaPlane,
  blurImg,
  blurPlanes,
  clamp,
  cloneImg,
  colorMap,
  createImg,
  fromPlanes,
  gaussPlane,
  hexToRgb,
  hslToRgb,
  luma,
  lumaPlane,
  mixInto,
  mulberry32,
  pathBlur,
  remap,
  rgbToHsl,
  sample,
  toPlanes,
  type Img,
} from "./img";
import { distanceTransform } from "../transform";
import { insideParticle, PARTICLES, particleMask, type Particle } from "../particles";
import { applyEffect } from "./effects";
import { choice, color, range, select, toggle, when, type Op, type Params } from "./types";

const scale = (img: Img) => Math.max(img.width, img.height) / 1000;

function unsharp(img: Img, sigma: number, amount: number, threshold: number) {
  const blurred = blurImg(img, sigma);
  const d = img.data;
  const bd = blurred.data;
  for (let i = 0; i < d.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const diff = d[i + c] - bd[i + c];
      if (Math.abs(diff) >= threshold) d[i + c] = d[i + c] + diff * amount;
    }
  }
  return img;
}

function convolve3(img: Img, k: number[]): Img {
  const { width: w, height: h, data: s } = img;
  const out = createImg(w, h);
  const d = out.data;
  const [k0, k1, k2, k3, k4, k5, k6, k7, k8] = k;
  for (let y = 0; y < h; y++) {
    const r0 = Math.max(y - 1, 0) * w;
    const r1 = y * w;
    const r2 = Math.min(y + 1, h - 1) * w;
    for (let x = 0; x < w; x++) {
      const xl = x > 0 ? x - 1 : 0;
      const xr = x < w - 1 ? x + 1 : w - 1;
      const i0 = (r0 + xl) * 4, i1 = (r0 + x) * 4, i2 = (r0 + xr) * 4;
      const i3 = (r1 + xl) * 4, i4 = (r1 + x) * 4, i5 = (r1 + xr) * 4;
      const i6 = (r2 + xl) * 4, i7 = (r2 + x) * 4, i8 = (r2 + xr) * 4;
      const r = 0 + s[i0] * k0 + s[i1] * k1 + s[i2] * k2 + s[i3] * k3 + s[i4] * k4 + s[i5] * k5 + s[i6] * k6 + s[i7] * k7 + s[i8] * k8;
      const g = 0 + s[i0 + 1] * k0 + s[i1 + 1] * k1 + s[i2 + 1] * k2 + s[i3 + 1] * k3 + s[i4 + 1] * k4 + s[i5 + 1] * k5 + s[i6 + 1] * k6 + s[i7 + 1] * k7 + s[i8 + 1] * k8;
      const b = 0 + s[i0 + 2] * k0 + s[i1 + 2] * k1 + s[i2 + 2] * k2 + s[i3 + 2] * k3 + s[i4 + 2] * k4 + s[i5 + 2] * k5 + s[i6 + 2] * k6 + s[i7 + 2] * k7 + s[i8 + 2] * k8;
      d[i4] = r;
      d[i4 + 1] = g;
      d[i4 + 2] = b;
      d[i4 + 3] = s[i4 + 3];
    }
  }
  return out;
}

function median9(v: Float32Array) {
  const sw = (i: number, j: number) => {
    if (v[i] > v[j]) {
      const t = v[i];
      v[i] = v[j];
      v[j] = t;
    }
  };
  sw(1, 2); sw(4, 5); sw(7, 8); sw(0, 1); sw(3, 4); sw(6, 7); sw(1, 2); sw(4, 5); sw(7, 8);
  sw(0, 3); sw(5, 8); sw(4, 7); sw(3, 6); sw(1, 4); sw(2, 5); sw(4, 7); sw(4, 2); sw(6, 4); sw(4, 2);
  return v[4];
}

export function median3(img: Img): Img {
  const { width: w, height: h, data: s } = img;
  const out = cloneImg(img);
  const d = out.data;
  const v = new Float32Array(9);
  for (let y = 0; y < h; y++) {
    const r0 = Math.max(y - 1, 0) * w;
    const r1 = y * w;
    const r2 = Math.min(y + 1, h - 1) * w;
    for (let x = 0; x < w; x++) {
      const xl = Math.max(x - 1, 0);
      const xr = Math.min(x + 1, w - 1);
      const o = (r1 + x) * 4;
      for (let c = 0; c < 3; c++) {
        v[0] = s[(r0 + xl) * 4 + c]; v[1] = s[(r0 + x) * 4 + c]; v[2] = s[(r0 + xr) * 4 + c];
        v[3] = s[(r1 + xl) * 4 + c]; v[4] = s[o + c]; v[5] = s[(r1 + xr) * 4 + c];
        v[6] = s[(r2 + xl) * 4 + c]; v[7] = s[(r2 + x) * 4 + c]; v[8] = s[(r2 + xr) * 4 + c];
        d[o + c] = median9(v);
      }
    }
  }
  return out;
}

function colorPlanes(img: Img) {
  const d = img.data;
  const n = img.width * img.height;
  const p = { y: new Float32Array(n), b: new Float32Array(n), r: new Float32Array(n) };
  for (let i = 0, j = 0; j < n; i += 4, j++) {
    p.y[j] = luma(d[i], d[i + 1], d[i + 2]);
    p.b[j] = d[i + 2] - p.y[j];
    p.r[j] = d[i] - p.y[j];
  }
  return p;
}

function writeColor(img: Img, y: Float32Array, b: Float32Array, r: Float32Array) {
  const d = img.data;
  for (let i = 0, j = 0; j < y.length; i += 4, j++) {
    const red = y[j] + r[j];
    const blue = y[j] + b[j];
    d[i] = red;
    d[i + 1] = (y[j] - 0.2126 * red - 0.0722 * blue) / 0.7152;
    d[i + 2] = blue;
  }
  return img;
}

const SIMILARITY = Float32Array.from({ length: 1025 }, (_, i) => Math.exp(-i / 128));

function averageSimilar(img: Img, sigma: number, lumaTolerance: number, colorTolerance: number) {
  const { width: w, height: h, data } = img;
  let { y, b, r } = colorPlanes(img);
  const ky = 64 / (lumaTolerance * lumaTolerance);
  const kc = 64 / (colorTolerance * colorTolerance);
  let left = sigma * sigma;
  for (let gap = 1; left > 0 && gap < Math.max(w, h); gap *= 2) {
    const side = Math.min(1, (2 * left) / (gap * gap)) / 4;
    left -= 2 * side * gap * gap;
    const kernel = [side, 1 - 2 * side, side];
    const ny = new Float32Array(y.length), nb = new Float32Array(y.length), nr = new Float32Array(y.length);
    for (let py = 0, i = 0; py < h; py++) {
      const rows = [Math.max(py - gap, 0) * w, py * w, Math.min(py + gap, h - 1) * w];
      for (let px = 0; px < w; px++, i++) {
        const cols = [px > gap ? px - gap : 0, px, px + gap < w ? px + gap : w - 1];
        const cy = y[i], cb = b[i], cr = r[i];
        let sy = 0, sb = 0, sr = 0, sw = 0;
        for (let v = 0; v < 3; v++) {
          for (let u = 0; u < 3; u++) {
            const j = rows[v] + cols[u];
            const dy = y[j] - cy, db = b[j] - cb, dr = r[j] - cr;
            const weight = kernel[v] * kernel[u] * data[j * 4 + 3] * SIMILARITY[Math.min(1024, (dy * dy * ky + (db * db + dr * dr) * kc) | 0)];
            sy += y[j] * weight;
            sb += b[j] * weight;
            sr += r[j] * weight;
            sw += weight;
          }
        }
        ny[i] = sw ? sy / sw : cy;
        nb[i] = sw ? sb / sw : cb;
        nr[i] = sw ? sr / sw : cr;
      }
    }
    [y, b, r] = [ny, nb, nr];
  }
  return { y, b, r };
}

function polarBlur(img: Img, cx: number, cy: number, mode: "spin" | "zoom", amount: number, turn = 0): Img {
  const { width: w, height: h } = img;
  const R = Math.ceil(Math.max(Math.hypot(cx, cy), Math.hypot(w - cx, cy), Math.hypot(cx, h - cy), Math.hypot(w - cx, h - cy))) + 2;
  const cols = Math.min(4096, Math.max(64, Math.ceil(2 * Math.PI * R)));
  const rows = R;
  const L = Math.log1p(R);
  const radiusOf = (row: number) => (mode === "spin" ? row : Math.expm1((row / rows) * L));
  const rowOf = (r: number) => (mode === "spin" ? r : (Math.log1p(r) / L) * rows);

  const n = cols * rows;
  const planes = [new Float32Array(n), new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const cos = new Float32Array(cols);
  const sin = new Float32Array(cols);
  for (let c = 0; c < cols; c++) {
    cos[c] = Math.cos((c / cols) * 2 * Math.PI);
    sin[c] = Math.sin((c / cols) * 2 * Math.PI);
  }
  const px = [0, 0, 0, 0];
  for (let row = 0, j = 0; row < rows; row++) {
    const r = radiusOf(row);
    for (let c = 0; c < cols; c++, j++) {
      sample(img, cx + r * cos[c] - 0.5, cy + r * sin[c] - 0.5, px);
      planes[0][j] = px[0] * px[3];
      planes[1][j] = px[1] * px[3];
      planes[2][j] = px[2] * px[3];
      planes[3][j] = px[3];
    }
  }

  if (mode === "spin") {
    const half = Math.round(((amount / (2 * Math.PI)) * cols) / 2);
    if (half >= 1) for (const pl of planes) boxWrapRows(pl, cols, rows, half);
  } else {
    const span = Math.round((-Math.log(1 - amount / 2) / L) * rows);
    if (span >= 1) for (const pl of planes) trailingBoxColumns(pl, cols, rows, span);
  }

  const out = createImg(w, h);
  const d = out.data;
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const fc = (((Math.atan2(dy, dx) - (turn * amount) / 2) / (2 * Math.PI)) * cols + 2 * cols) % cols;
      const fr = Math.min(rows - 1, rowOf(Math.hypot(dx, dy)));
      const c0 = Math.floor(fc) % cols;
      const c1 = (c0 + 1) % cols;
      const r0 = Math.floor(fr);
      const r1 = Math.min(r0 + 1, rows - 1);
      const tc = fc - Math.floor(fc);
      const tr = fr - r0;
      const at = (pl: Float32Array) =>
        (pl[r0 * cols + c0] * (1 - tc) + pl[r0 * cols + c1] * tc) * (1 - tr) + (pl[r1 * cols + c0] * (1 - tc) + pl[r1 * cols + c1] * tc) * tr;
      const a = at(planes[3]);
      if (a > 0) {
        d[i] = at(planes[0]) / a;
        d[i + 1] = at(planes[1]) / a;
        d[i + 2] = at(planes[2]) / a;
      }
      d[i + 3] = a;
    }
  }
  return out;
}

function boxWrapRows(pl: Float32Array, cols: number, rows: number, r: number) {
  const k = Math.min(r, Math.floor((cols - 1) / 2));
  const inv = 1 / (2 * k + 1);
  const row = new Float32Array(cols);
  for (let y = 0; y < rows; y++) {
    const base = y * cols;
    row.set(pl.subarray(base, base + cols));
    let acc = 0;
    for (let i = -k; i <= k; i++) acc += row[(i + cols) % cols];
    for (let x = 0; x < cols; x++) {
      pl[base + x] = acc * inv;
      acc += row[(x + k + 1) % cols] - row[(x - k + cols) % cols];
    }
  }
}

function trailingBoxColumns(pl: Float32Array, cols: number, rows: number, span: number) {
  const pre = new Float64Array(rows + 1);
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) pre[y + 1] = pre[y] + pl[y * cols + x];
    for (let y = 0; y < rows; y++) {
      const lo = Math.max(0, y - span);
      pl[y * cols + x] = (pre[y + 1] - pre[lo]) / (y - lo + 1);
    }
  }
}

function screen(a: number, b: number) {
  return 255 - ((255 - a) * (255 - b)) / 255;
}

function underlay(img: Img, mask: Float32Array, rgb: [number, number, number]): Img {
  const d = img.data;
  for (let i = 0, j = 0; j < mask.length; i += 4, j++) {
    const sa = d[i + 3] / 255;
    const ba = clamp(mask[j], 0, 1);
    const oa = sa + ba * (1 - sa);
    if (oa <= 0) continue;
    for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] * sa + rgb[c] * ba * (1 - sa)) / oa;
    d[i + 3] = oa * 255;
  }
  return img;
}

function shiftPlane(src: Float32Array, w: number, h: number, dx: number, dy: number) {
  const out = new Float32Array(src.length);
  const ix = Math.round(dx);
  const iy = Math.round(dy);
  for (let y = 0; y < h; y++) {
    const sy = y - iy;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x - ix;
      if (sx >= 0 && sx < w) out[y * w + x] = src[sy * w + sx];
    }
  }
  return out;
}

function pixelate(img: Img, s: number): Img {
  const { width: w, height: h, data: d } = img;
  for (let by = 0; by < h; by += s) {
    for (let bx = 0; bx < w; bx += s) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = by; y < Math.min(by + s, h); y++)
        for (let x = bx; x < Math.min(bx + s, w); x++) {
          const i = (y * w + x) * 4;
          const al = d[i + 3];
          r += d[i] * al;
          g += d[i + 1] * al;
          b += d[i + 2] * al;
          a += al;
          n++;
        }
      for (let y = by; y < Math.min(by + s, h); y++)
        for (let x = bx; x < Math.min(bx + s, w); x++) {
          const i = (y * w + x) * 4;
          if (a > 0) {
            d[i] = r / a;
            d[i + 1] = g / a;
            d[i + 2] = b / a;
          }
          d[i + 3] = a / n;
        }
    }
  }
  return img;
}

const edgeFill = () => choice("edge", "Edge fill", [["stretch", "Stretch"], ["reflect", "Reflect"], ["repeat", "Repeat"]]);

function wrapped(v: number, size: number, edge: string) {
  if (edge === "repeat") return ((v % size) + size) % size;
  if (edge !== "reflect") return v;
  const t = ((v % (2 * size)) + 2 * size) % (2 * size);
  return t < size ? t : 2 * size - t;
}

function feathered(v: number, feather: number) {
  const t = clamp((v / 255) * 2, 0, 1);
  return feather < 50 ? clamp(t / (0.1 + (0.9 * feather) / 50), 0, 1) : t ** (1 + (feather - 50) / 50);
}

const WAVES: Record<string, (t: number) => number> = {
  round: (t) => Math.sin(2 * Math.PI * t),
  triangle: (t) => 1 - 4 * Math.abs(((((t + 0.25) % 1) + 1) % 1) - 0.5),
  square: (t) => (((t % 1) + 1) % 1 < 0.5 ? 1 : -1),
};

const SPLITS: Record<string, [number, number, number]> = {
  "red-blue": [1, 0, -1],
  "red-cyan": [1, -1, -1],
  "green-magenta": [-1, 1, -1],
  "blue-yellow": [-1, -1, 1],
};

const center = (img: Img, p: Params) => [(img.width * p.cx) / 100, (img.height * p.cy) / 100];
const steps = (n: number) => Array.from({ length: n }, (_, i) => i / (n - 1) - 0.5);
const centerParams = () => [range("cx", "Center X", 0, 100, 50, "%"), range("cy", "Center Y", 0, 100, 50, "%")];

const filterGroups: Op[][] = [
  [
    {
      id: "effects",
      label: "Effect library",
      params: [{ kind: "effects", key: "effect", label: "Effect", value: "" }, ...when((p) => p.effect !== "", range("intensity", "Amount", 0, 100, 100, "%"))],
      run: (img, p) => applyEffect(img, p.effect, p.intensity / 100),
    },
  ],
  [
    {
      id: "sharpen",
      label: "Sharpen",
      params: [range("amount", "Amount", 0, 100, 40, "%")],
      run(img, p) {
        const a = p.amount / 100;
        return convolve3(img, [0, -a, 0, -a, 1 + 4 * a, -a, 0, -a, 0]);
      },
    },
    {
      id: "super-sharp",
      label: "Unsharp mask",
      params: [range("amount", "Amount", 0, 500, 120, "%"), range("radius", "Radius", 0.3, 50, 1.5, "px", 0.1), range("threshold", "Threshold", 0, 255, 2)],
      run: (img, p) => unsharp(img, p.radius, p.amount / 100, p.threshold),
    },
    {
      id: "clarity",
      label: "Clarity",
      params: [range("amount", "Amount", -100, 100, 40)],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const l = lumaPlane(img);
        const base = gaussPlane(l, w, h, 20 * scale(img) + 4);
        const k = (p.amount / 100) * 1.5;
        for (let i = 0, j = 0; j < l.length; i += 4, j++) {
          const m = 1 - Math.abs(l[j] / 127.5 - 1) ** 2;
          const delta = (l[j] - base[j]) * k * m;
          d[i] += delta;
          d[i + 1] += delta;
          d[i + 2] += delta;
        }
        return img;
      },
    },
    {
      id: "dehaze",
      label: "Dehaze",
      params: [range("amount", "Amount", 0, 100, 50, "%")],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const n = w * h;
        const dark = new Float32Array(n);
        for (let i = 0, j = 0; j < n; i += 4, j++) dark[j] = Math.min(d[i], d[i + 1], d[i + 2]);
        const r = 7;
        const tmp = new Float32Array(n);
        for (let y = 0; y < h; y++) {
          const row = y * w;
          for (let x = 0; x < w; x++) {
            let m = 255;
            const lo = x - r < 0 ? 0 : x - r;
            const hi = x + r > w - 1 ? w - 1 : x + r;
            for (let k = lo; k <= hi; k++) if (dark[row + k] < m) m = dark[row + k];
            tmp[row + x] = m;
          }
        }
        dark.fill(255);
        for (let k = -r; k <= r; k++) {
          for (let y = 0; y < h; y++) {
            const src = clamp(y + k, 0, h - 1) * w;
            const dst = y * w;
            for (let x = 0; x < w; x++) if (tmp[src + x] < dark[dst + x]) dark[dst + x] = tmp[src + x];
          }
        }
        const t0 = gaussPlane(dark, w, h, r);
        const hist = new Uint32Array(256);
        for (const v of t0) hist[Math.min(255, Math.round(v))]++;
        let A = 255;
        for (let acc = 0, v = 255; v >= 0; v--) {
          acc += hist[v];
          if (acc >= n * 0.001) {
            A = Math.max(1, v);
            break;
          }
        }
        const omega = (p.amount / 100) * 0.95;
        for (let i = 0, j = 0; j < n; i += 4, j++) {
          const t = Math.max(0.15, 1 - (omega * t0[j]) / A);
          for (let c = 0; c < 3; c++) d[i + c] = (d[i + c] - A) / t + A;
        }
        return img;
      },
    },
  ],
  [
    {
      id: "blur",
      label: "Blur",
      params: [range("radius", "Radius", 1, 50, 4, "px")],
      run(img, p) {
        const side = 2 * p.radius + 1;
        return blurImg(img, Math.sqrt((side * side - 1) / 12));
      },
    },
    {
      id: "gaussian-blur",
      label: "Gaussian blur",
      params: [range("radius", "Radius", 0.5, 250, 8, "px", 0.5)],
      run: (img, p) => blurImg(img, p.radius),
    },
    {
      id: "motion-blur",
      label: "Motion blur",
      params: [range("angle", "Angle", -180, 180, 0, "°"), range("distance", "Distance", 1, 150, 30, "px")],
      run(img, p) {
        const a = (p.angle * Math.PI) / 180;
        const n = Math.max(2, Math.ceil(p.distance / 1.5));
        const ox = steps(n).map((t) => Math.cos(a) * p.distance * t);
        const oy = steps(n).map((t) => Math.sin(a) * p.distance * t);
        return pathBlur(img, n, (x, y, s, o) => {
          o[0] = x + ox[s];
          o[1] = y + oy[s];
        });
      },
    },
    {
      id: "radial-blur",
      label: "Radial blur",
      params: [
        choice("side", "Direction", [["both", "Both"], ["left", "Left"], ["right", "Right"]]),
        range("angle", "Angle", 1, 60, 10, "°"),
        ...centerParams(),
        ...when((p) => p.side !== "both", toggle("symmetry", "Symmetry")),
      ],
      run(img, p) {
        const [cx, cy] = center(img, p);
        const angle = (p.angle * Math.PI) / 180;
        const turn = p.side === "left" ? -1 : p.side === "right" ? 1 : 0;
        const spun = polarBlur(img, cx, cy, "spin", angle, turn);
        if (!turn || !p.symmetry) return spun;
        const other = polarBlur(img, cx, cy, "spin", angle, -turn);
        for (let y = 0; y < img.height; y++) {
          const row = y * img.width;
          const to = Math.round(clamp(cx, 0, img.width));
          spun.data.set(other.data.subarray(row * 4, (row + to) * 4), row * 4);
        }
        return spun;
      },
    },
    {
      id: "zoom-blur",
      label: "Zoom blur",
      params: [range("amount", "Amount", 1, 100, 25, "%"), ...centerParams()],
      run(img, p) {
        const [cx, cy] = center(img, p);
        return polarBlur(img, cx, cy, "zoom", p.amount / 100);
      },
    },
    {
      id: "smooth",
      label: "Smooth",
      params: [range("radius", "Radius", 1, 30, 4, "px"), range("threshold", "Edge threshold", 1, 100, 25)],
      run(img, p) {
        const { y, b, r } = averageSimilar(img, p.radius, p.threshold, p.threshold);
        return writeColor(img, y, b, r);
      },
    },
  ],
  [
    {
      id: "remove-noise",
      label: "Remove noise",
      params: [range("strength", "Strength", 1, 3, 1)],
      run(img, p) {
        let out = img;
        for (let i = 0; i < p.strength; i++) out = median3(out);
        const { y, b, r } = averageSimilar(out, 2.6, 10, 20);
        return writeColor(out, y, b, r);
      },
    },
    {
      id: "denoise",
      label: "Reduce color noise",
      params: [range("amount", "Amount", 1, 20, 4, "px")],
      run(img, p) {
        const { b, r } = averageSimilar(img, p.amount, 25, 35);
        return writeColor(img, lumaPlane(img), b, r);
      },
    },
    {
      id: "noise",
      label: "Add noise",
      params: [range("amount", "Amount", 0, 100, 20, "%"), choice("mode", "Mode", [["color", "Color"], ["mono", "Monochrome"]])],
      run(img, p) {
        const rnd = mulberry32(7);
        const a = (p.amount / 100) * 128;
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          if (p.mode === "mono") {
            const v = (rnd() - 0.5) * 2 * a;
            d[i] += v;
            d[i + 1] += v;
            d[i + 2] += v;
          } else for (let c = 0; c < 3; c++) d[i + c] += (rnd() - 0.5) * 2 * a;
        }
        return img;
      },
    },
    {
      id: "grain",
      label: "Grain",
      params: [range("amount", "Amount", 0, 100, 35, "%"), range("size", "Size", 1, 5, 1.5, "", 0.1)],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const rnd = mulberry32(11);
        let field = new Float32Array(w * h);
        for (let j = 0; j < field.length; j++) field[j] = rnd() + rnd() + rnd() - 1.5;
        if (p.size > 1) {
          field = gaussPlane(field, w, h, (p.size - 1) * 0.6);
          let m = 0;
          for (const v of field) m = Math.max(m, Math.abs(v));
          if (m > 0) for (let j = 0; j < field.length; j++) field[j] /= m / 1.5;
        }
        const a = (p.amount / 100) * 60;
        for (let i = 0, j = 0; j < field.length; i += 4, j++) {
          const l = luma(d[i], d[i + 1], d[i + 2]) / 255;
          const v = field[j] * a * (0.4 + 0.6 * (1 - Math.abs(l * 2 - 1)));
          d[i] += v;
          d[i + 1] += v;
          d[i + 2] += v;
        }
        return img;
      },
    },
  ],
  [
    {
      id: "fringe",
      label: "Fringe",
      params: [range("amount", "Amount", -100, 100, 20), ...centerParams()],
      run(img, p) {
        const [cx, cy] = center(img, p);
        const k = (p.amount / 100) * 0.03;
        const red = remap(img, (x, y, o) => {
          o[0] = cx + (x - cx) * (1 - k);
          o[1] = cy + (y - cy) * (1 - k);
        });
        const blue = remap(img, (x, y, o) => {
          o[0] = cx + (x - cx) * (1 + k);
          o[1] = cy + (y - cy) * (1 + k);
        });
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = red.data[i];
          d[i + 2] = blue.data[i + 2];
        }
        return img;
      },
    },
    {
      id: "rgb-split",
      label: "RGB Split",
      params: [
        range("distance", "Distance", 0, 142, 8, "px"),
        range("direction", "Direction", 0, 360, 0, "°"),
        range("amount", "Amount", 0, 100, 100, "%"),
        select("split", "Color", [["red-blue", "Red and blue"], ["red-cyan", "Red and cyan"], ["green-magenta", "Green and magenta"], ["blue-yellow", "Blue and yellow"]]),
      ],
      run(img, p) {
        const a = (p.direction * Math.PI) / 180;
        const [dx, dy] = [Math.cos(a) * p.distance, Math.sin(a) * p.distance];
        const shifted = (side: number) =>
          remap(img, (x, y, o) => {
            o[0] = x - dx * side;
            o[1] = y - dy * side;
          });
        const [ahead, behind] = [shifted(1), shifted(-1)];
        const t = p.amount / 100;
        const d = img.data;
        SPLITS[p.split].forEach((side, c) => {
          if (!side) return;
          const from = (side > 0 ? ahead : behind).data;
          for (let i = c; i < d.length; i += 4) d[i] = d[i] + (from[i] - d[i]) * t;
        });
        return img;
      },
    },
    {
      id: "scanlines",
      label: "Scanlines",
      params: [
        range("spacing", "Spacing", 2, 40, 4, "px"),
        range("thickness", "Thickness", 1, 20, 1, "px"),
        range("opacity", "Opacity", 0, 100, 50, "%"),
        toggle("colorize", "Colorize"),
        toggle("vertical", "Vertical"),
      ],
      run(img, p) {
        const { width: w, data: d } = img;
        const k = p.opacity / 100;
        for (let i = 0; i < d.length; i += 4) {
          const at = p.vertical ? (i / 4) % w : Math.floor(i / 4 / w);
          if (at % p.spacing >= p.thickness) continue;
          const lit = p.colorize ? Math.floor(at / p.spacing) % 3 : -1;
          for (let c = 0; c < 3; c++) if (c !== lit) d[i + c] *= 1 - k;
        }
        return img;
      },
    },
    {
      id: "interference",
      label: "Interference",
      params: [
        range("amount", "Amount", -100, 100, 30),
        range("frequency", "Frequency", 1, 100, 20),
        range("seed", "Seed", 0, 100, 0),
        toggle("vertical", "Vertical"),
      ],
      run(img, p) {
        const a = (p.amount / 100) * 40 * scale(img);
        const f = (p.frequency / 100) * 0.2;
        const rnd = mulberry32(p.seed);
        const [phase, drift, mix] = p.seed ? [rnd() * 6.283, 0.2 + rnd() * 0.5, 0.3 + rnd() * 0.4] : [0, 0, 0];
        const ch = (shift: number) =>
          remap(img, (x, y, o) => {
            const t = (p.vertical ? x : y) * f;
            const push = (Math.sin(t + phase + shift) * (1 - mix) + Math.sin(t * drift + shift) * mix) * a;
            o[0] = p.vertical ? x : x + push;
            o[1] = p.vertical ? y + push : y;
          });
        const r = ch(0);
        const g = ch(0.6);
        const b = ch(1.2);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) {
          d[i] = r.data[i];
          d[i + 1] = g.data[i + 1];
          d[i + 2] = b.data[i + 2];
          d[i + 3] = Math.max(r.data[i + 3], g.data[i + 3], b.data[i + 3]);
        }
        return img;
      },
    },
    {
      id: "slice",
      label: "Slice",
      params: [range("height", "Slice height", 2, 200, 24, "px"), range("offset", "Max offset", 0, 300, 40, "px"), range("seed", "Variation", 1, 100, 1), toggle("line", "Line")],
      run(img, p) {
        const rnd = mulberry32(p.seed);
        const rows = new Float32Array(img.height);
        for (let y = 0; y < img.height; ) {
          const hgt = Math.max(1, Math.round(p.height * (0.5 + rnd())));
          const off = rnd() < 0.5 ? 0 : (rnd() * 2 - 1) * p.offset;
          for (let k = 0; k < hgt && y < img.height; k++, y++) rows[y] = off;
        }
        const w = img.width;
        const out = remap(img, (x, y, o) => {
          o[0] = (((x - rows[Math.floor(y)]) % w) + w) % w;
          o[1] = y;
        });
        if (!p.line) return out;
        for (let y = 1; y < img.height; y++) {
          if (rows[y] === rows[y - 1]) continue;
          for (let i = y * w * 4; i < (y + 1) * w * 4; i += 4) for (let c = 0; c < 3; c++) out.data[i + c] = screen(out.data[i + c], 110);
        }
        return out;
      },
    },
    {
      id: "wave",
      label: "Wave",
      params: [
        choice("shape", "Shape", [["round", "Round"], ["triangle", "Triangle"], ["square", "Square"]]),
        range("amplitude", "Amplitude", 0, 200, 12, "px"),
        range("wavelength", "Wavelength", 4, 1000, 120, "px"),
        choice("direction", "Direction", [["horizontal", "Horizontal"], ["vertical", "Vertical"], ["both", "Both"]]),
        range("rotate", "Rotate", -90, 90, 0, "°"),
        edgeFill(),
      ],
      run(img, p) {
        const { width: w, height: h } = img;
        const wave = WAVES[p.shape];
        const a = (p.rotate * Math.PI) / 180;
        const [cos, sin] = [Math.cos(a), Math.sin(a)];
        return remap(img, (x, y, o) => {
          const [u, v] = [x * cos + y * sin, y * cos - x * sin];
          const du = p.direction !== "vertical" ? wave(v / p.wavelength) * p.amplitude : 0;
          const dv = p.direction !== "horizontal" ? wave(u / p.wavelength) * p.amplitude : 0;
          o[0] = wrapped(x + du * cos - dv * sin, w, p.edge);
          o[1] = wrapped(y + du * sin + dv * cos, h, p.edge);
        });
      },
    },
    {
      id: "reflect",
      label: "Reflect",
      params: [
        select("mode", "Mirror", [
          ["left", "Left onto right"], ["right", "Right onto left"], ["top", "Top onto bottom"], ["bottom", "Bottom onto top"],
          ["top-left", "Top left onto all"], ["top-right", "Top right onto all"], ["bottom-left", "Bottom left onto all"], ["bottom-right", "Bottom right onto all"],
          ["above-down", "Upper right diagonal"], ["below-down", "Lower left diagonal"], ["above-up", "Upper left diagonal"], ["below-up", "Lower right diagonal"],
        ]),
        ...when((p) => !/^(top|bottom)$/.test(p.mode), range("x", "Horizontal", 0, 100, 50, "%"), range("dx", "Horizontal offset", -50, 50, 0, "%")),
        ...when((p) => !/^(left|right)$/.test(p.mode), range("y", "Vertical", 0, 100, 50, "%"), range("dy", "Vertical offset", -50, 50, 0, "%")),
      ],
      run(img, p) {
        const { width: w, height: h } = img;
        const parts: string[] = p.mode.split("-");
        const [ax, ay] = [p.x / 100, p.y / 100];
        const slope = parts[1] === "up" ? -1 : 1;
        const diagonal = parts[1] === "up" || parts[1] === "down";
        return remap(img, (x, y, o) => {
          let [u, v] = [x / w - ax, y / h - ay];
          if (diagonal) {
            const above = v < u * slope;
            if (above !== (parts[0] === "above")) [u, v] = [v * slope, u * slope];
          } else {
            if (parts.includes("left")) u = -Math.abs(u);
            if (parts.includes("right")) u = Math.abs(u);
            if (parts.includes("top")) v = -Math.abs(v);
            if (parts.includes("bottom")) v = Math.abs(v);
          }
          o[0] = wrapped((u + ax + p.dx / 100) * w, w, "reflect");
          o[1] = wrapped((v + ay + p.dy / 100) * h, h, "reflect");
        });
      },
    },
    {
      id: "fish-eye",
      label: "Fish Eye",
      params: [range("amount", "Amount", -100, 100, 50), ...centerParams(), range("stretch", "Stretch", 0, 100, 0, "%"), edgeFill()],
      run(img, p) {
        const { width: w, height: h } = img;
        const [cx, cy] = center(img, p);
        const R = Math.min(w, h) / 2;
        const [rx, ry] = [w / 2, h / 2].map((full) => R + ((full - R) * p.stretch) / 100);
        const k = p.amount / 100;
        const e = k >= 0 ? 1 + k * 1.5 : 1 / (1 - k * 1.5);
        return remap(img, (x, y, o) => {
          const dx = (x - cx) / rx;
          const dy = (y - cy) / ry;
          const r = Math.hypot(dx, dy);
          const s = r > 0 && r < 1 ? r ** e / r : 1;
          o[0] = wrapped(cx + dx * s * rx, w, p.edge);
          o[1] = wrapped(cy + dy * s * ry, h, p.edge);
        });
      },
    },
    {
      id: "kaleidoscope",
      label: "Kaleidoscope",
      params: [
        range("segments", "Segments", 2, 24, 6),
        range("rotation", "Rotation", 0, 360, 0, "°"),
        ...centerParams(),
        range("stretch", "Stretch", 0, 100, 0, "%"),
        range("position", "Position", 0, 100, 0, "%"),
      ],
      run(img, p) {
        const { width: w, height: h } = img;
        const [cx, cy] = center(img, p);
        const seg = (2 * Math.PI) / p.segments;
        const rot = (p.rotation * Math.PI) / 180;
        const R = Math.min(w, h) / 2;
        const [kx, ky] = [w / 2, h / 2].map((full) => 1 + ((full / R - 1) * p.stretch) / 100);
        const shift = (p.position / 100) * R;
        const edge = shift ? "reflect" : "stretch";
        return remap(img, (x, y, o) => {
          const dx = (x - cx) / kx;
          const dy = (y - cy) / ky;
          const r = Math.hypot(dx, dy) + shift;
          let a = (((Math.atan2(dy, dx) - rot) % seg) + seg) % seg;
          if (a > seg / 2) a = seg - a;
          o[0] = wrapped(cx + r * Math.cos(a + rot) * kx, w, edge);
          o[1] = wrapped(cy + r * Math.sin(a + rot) * ky, h, edge);
        });
      },
    },
    {
      id: "polar",
      label: "Polar Coordinates",
      params: [
        choice("mode", "Mode", [["to-polar", "To polar"], ["to-rect", "To rectangular"]]),
        range("rotate", "Rotate", 0, 360, 0, "°"),
        ...when((p) => p.mode === "to-polar", range("overlap", "Overlap", 0, 100, 0, "%"), toggle("symmetry", "Symmetry")),
        toggle("flip", "Flip"),
      ],
      run(img, p) {
        const { width: w, height: h } = img;
        const cx = w / 2;
        const cy = h / 2;
        const maxR = Math.min(w, h) / 2;
        const turn = p.rotate / 360;
        const flipped = (v: number) => (p.flip ? h - v : v);
        if (p.mode === "to-rect") {
          return remap(img, (x, y, o) => {
            const th = (x / w + turn) * 2 * Math.PI - Math.PI;
            const r = (flipped(y) / h) * maxR;
            o[0] = cx + r * Math.sin(th);
            o[1] = cy - r * Math.cos(th);
          });
        }
        const band = p.symmetry ? 0 : (p.overlap / 100) * 0.5;
        const around = (x: number, y: number) => {
          const t = (((Math.atan2(x - cx, cy - y) + Math.PI) / (2 * Math.PI) - turn) % 1 + 1) % 1;
          return p.symmetry ? 1 - Math.abs(2 * t - 1) : t * (1 - band);
        };
        const wrap = (extra: number) =>
          remap(img, (x, y, o) => {
            o[0] = (around(x, y) + extra) * w;
            o[1] = flipped((Math.hypot(x - cx, y - cy) / maxR) * h);
          });
        const out = wrap(0);
        if (!band) return out;
        const end = wrap(1 - band);
        for (let y = 0, i = 0; y < h; y++) {
          for (let x = 0; x < w; x++, i += 4) {
            const t = around(x + 0.5, y + 0.5) / band;
            if (t < 1) for (let c = 0; c < 4; c++) out.data[i + c] = end.data[i + c] + (out.data[i + c] - end.data[i + c]) * t;
          }
        }
        return out;
      },
    },
  ],
  [
    {
      id: "vignette",
      label: "Vignette",
      params: [range("amount", "Amount", -100, 100, -50), range("size", "Size", 0, 100, 50), range("feather", "Feather", 0, 100, 50)],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const inner = (p.size / 100) * 0.9;
        const outer = inner + 0.05 + (p.feather / 100) * 0.9;
        const a = p.amount / 100;
        for (let y = 0, i = 0; y < h; y++) {
          for (let x = 0; x < w; x++, i += 4) {
            const dist = Math.hypot((x + 0.5 - w / 2) / (w / 2), (y + 0.5 - h / 2) / (h / 2)) / Math.SQRT2;
            let t = clamp((dist - inner) / (outer - inner), 0, 1);
            t = t * t * (3 - 2 * t);
            for (let c = 0; c < 3; c++) d[i + c] = a < 0 ? d[i + c] * (1 + a * t) : d[i + c] + (255 - d[i + c]) * a * t;
          }
        }
        return img;
      },
    },
    {
      id: "bloom",
      label: "Bloom",
      params: [range("threshold", "Threshold", 0, 254, 180), range("radius", "Radius", 1, 100, 20, "px"), range("intensity", "Intensity", 0, 200, 80, "%")],
      run(img, p) {
        const bright = cloneImg(img);
        const k = 255 / (255 - p.threshold);
        colorMap(bright, (r, g, b, o) => {
          const m = clamp((luma(r, g, b) - p.threshold) * k, 0, 255) / 255;
          o[0] = r * m;
          o[1] = g * m;
          o[2] = b * m;
        });
        const glow = blurImg(bright, p.radius * scale(img) + 1);
        const t = p.intensity / 100;
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) d[i + c] = screen(d[i + c], glow.data[i + c] * t);
        return img;
      },
    },
    {
      id: "glamour",
      label: "Glamour",
      params: [range("radius", "Radius", 1, 60, 12, "px"), range("amount", "Amount", 0, 100, 50, "%")],
      run(img, p) {
        const soft = blurImg(img, p.radius * scale(img) + 1);
        const d = img.data;
        for (let i = 0; i < d.length; i += 4) for (let c = 0; c < 3; c++) soft.data[i + c] = screen(d[i + c], soft.data[i + c] * 0.7);
        soft.data.forEach((_, i) => {
          if (i % 4 === 3) soft.data[i] = d[i];
        });
        return mixInto(img, soft, p.amount / 100);
      },
    },
  ],
  [
    {
      id: "inner-glow",
      label: "Inner glow",
      params: [color("color", "Color", "#fff4c8"), range("size", "Size", 1, 150, 12, "px"), range("feather", "Feather", 0, 100, 50, "%"), range("opacity", "Opacity", 0, 100, 75, "%")],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const a = alphaPlane(img);
        const blurred = gaussPlane(a, w, h, p.size / 2);
        const rgb = hexToRgb(p.color);
        const op = p.opacity / 100;
        for (let i = 0, j = 0; j < a.length; i += 4, j++) {
          const g = feathered(255 - blurred[j], p.feather) * op * (a[j] / 255);
          for (let c = 0; c < 3; c++) d[i + c] = d[i + c] + (rgb[c] - d[i + c]) * g;
        }
        return img;
      },
    },
    {
      id: "outer-glow",
      label: "Outer glow",
      params: [color("color", "Color", "#ffd36b"), range("size", "Size", 1, 150, 16, "px"), range("feather", "Feather", 0, 100, 50, "%"), range("opacity", "Opacity", 0, 100, 75, "%")],
      run(img, p) {
        const a = alphaPlane(img);
        const blurred = gaussPlane(a, img.width, img.height, p.size / 2);
        const op = p.opacity / 100;
        return underlay(img, blurred.map((v) => feathered(v, p.feather) * op), hexToRgb(p.color));
      },
    },
    {
      id: "outline",
      label: "Outline",
      params: [color("color", "Color", "#ffffff"), range("width", "Width", 1, 150, 4, "px"), range("opacity", "Opacity", 0, 100, 100, "%"), toggle("only", "Outline only")],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const away = distanceTransform((i) => d[i * 4 + 3] >= 128, w, h);
        const ring = away.map((v) => clamp(p.width + 1 - v, 0, 1) * (p.opacity / 100));
        if (p.only) for (let j = 0; j < ring.length; j++) {
          ring[j] *= 1 - d[j * 4 + 3] / 255;
          d[j * 4 + 3] = 0;
        }
        return underlay(img, ring, hexToRgb(p.color));
      },
    },
    {
      id: "drop-shadow",
      label: "Drop shadow",
      params: [
        color("color", "Color", "#000000"),
        range("angle", "Angle", -180, 180, 135, "°"),
        range("distance", "Distance", 0, 200, 12, "px"),
        range("blur", "Blur", 0, 150, 10, "px"),
        range("opacity", "Opacity", 0, 100, 60, "%"),
      ],
      run(img, p) {
        const { width: w, height: h } = img;
        const ang = (p.angle * Math.PI) / 180;
        const shifted = shiftPlane(alphaPlane(img), w, h, -Math.cos(ang) * p.distance, Math.sin(ang) * p.distance);
        const blurred = gaussPlane(shifted, w, h, p.blur / 2);
        const op = p.opacity / 100;
        return underlay(img, blurred.map((v) => (v / 255) * op), hexToRgb(p.color));
      },
    },
    {
      id: "bevel",
      label: "Bevel",
      params: [
        range("size", "Size", 1, 150, 6, "px"),
        range("depth", "Depth", 1, 100, 50),
        range("angle", "Light angle", -180, 180, 120, "°"),
        range("elevation", "Elevation", 0, 90, 45, "°"),
        color("highlight", "Highlight", "#ffffff"),
        range("highlightOpacity", "Highlight opacity", 0, 100, 100, "%"),
        color("shadow", "Shadow", "#000000"),
        range("shadowOpacity", "Shadow opacity", 0, 100, 100, "%"),
      ],
      run(img, p) {
        const { width: w, height: h, data: d } = img;
        const hm = gaussPlane(alphaPlane(img), w, h, p.size / 2);
        const ang = (p.angle * Math.PI) / 180;
        const lx = Math.cos(ang);
        const ly = -Math.sin(ang);
        const k = (p.depth / 100) * 4 * Math.SQRT2 * Math.cos((p.elevation * Math.PI) / 180);
        const lit = hexToRgb(p.highlight);
        const dim = hexToRgb(p.shadow);
        for (let y = 0, i = 0; y < h; y++) {
          for (let x = 0; x < w; x++, i += 4) {
            if (d[i + 3] === 0) continue;
            const gx = hm[y * w + Math.min(x + 1, w - 1)] - hm[y * w + Math.max(x - 1, 0)];
            const gy = hm[Math.min(y + 1, h - 1) * w + x] - hm[Math.max(y - 1, 0) * w + x];
            const shade = clamp(((-gx * lx - gy * ly) / 255) * k, -1, 1);
            const to = shade > 0 ? lit : dim;
            const t = (Math.abs(shade) * (shade > 0 ? p.highlightOpacity : p.shadowOpacity)) / 100;
            for (let c = 0; c < 3; c++) d[i + c] = d[i + c] + (to[c] - d[i + c]) * t;
          }
        }
        return img;
      },
    },
  ],
  [
    {
      id: "sobel",
      label: "Find edges",
      params: [choice("mode", "Style", [["dark", "Light on dark"], ["light", "Dark on light"]])],
      run(img, p) {
        const { width: w, height: h, data: s } = img;
        const l = lumaPlane(img);
        const out = createImg(w, h);
        const d = out.data;
        for (let y = 0, i = 0; y < h; y++) {
          const r0 = Math.max(y - 1, 0) * w;
          const r1 = y * w;
          const r2 = Math.min(y + 1, h - 1) * w;
          for (let x = 0; x < w; x++, i += 4) {
            const xl = x > 0 ? x - 1 : 0;
            const xr = x < w - 1 ? x + 1 : w - 1;
            const gx = l[r0 + xr] + 2 * l[r1 + xr] + l[r2 + xr] - l[r0 + xl] - 2 * l[r1 + xl] - l[r2 + xl];
            const gy = l[r2 + xl] + 2 * l[r2 + x] + l[r2 + xr] - l[r0 + xl] - 2 * l[r0 + x] - l[r0 + xr];
            const m = clamp(Math.hypot(gx, gy) / 4, 0, 255);
            d[i] = d[i + 1] = d[i + 2] = p.mode === "dark" ? m : 255 - m;
            d[i + 3] = s[i + 3];
          }
        }
        return out;
      },
    },
    {
      id: "pixelate",
      label: "Pixelate",
      params: [range("size", "Cell size", 2, 200, 12, "px")],
      run: (img, p) => pixelate(img, p.size),
    },
    {
      id: "mosaic",
      label: "Mosaic",
      params: [range("size", "Tile size", 4, 200, 24, "px"), range("grout", "Grout width", 0, 20, 2, "px"), color("groutColor", "Grout color", "#1c1c1c")],
      run(img, p) {
        const out = pixelate(img, p.size);
        const { width: w, data: d } = out;
        const g = hexToRgb(p.groutColor);
        for (let i = 0; i < d.length; i += 4) {
          const x = (i / 4) % w;
          const y = Math.floor(i / 4 / w);
          const tx = x % p.size;
          const ty = y % p.size;
          if (tx < p.grout || ty < p.grout) {
            d[i] = g[0];
            d[i + 1] = g[1];
            d[i + 2] = g[2];
          } else {
            const edge = Math.min(tx - p.grout, ty - p.grout, p.size - 1 - tx, p.size - 1 - ty);
            if (edge < 2) for (let c = 0; c < 3; c++) d[i + c] *= 0.85 + edge * 0.075;
          }
        }
        return out;
      },
    },
    {
      id: "halftone",
      label: "Halftone",
      params: [range("size", "Dot size", 3, 60, 8, "px"), range("angle", "Angle", 0, 90, 45, "°"), choice("mode", "Mode", [["mono", "Monochrome"], ["color", "CMY color"]])],
      run(img, p) {
        const { width: w, height: h } = img;
        const src = blurImg(img, p.size / 3);
        const out = createImg(w, h);
        const d = out.data;
        const px = [0, 0, 0, 0];
        const ink = (x: number, y: number, angDeg: number, channel: (c: number[]) => number) => {
          const a = (angDeg * Math.PI) / 180;
          const cos = Math.cos(a);
          const sin = Math.sin(a);
          const u = x * cos + y * sin;
          const v = -x * sin + y * cos;
          const cu = (Math.floor(u / p.size) + 0.5) * p.size;
          const cv = (Math.floor(v / p.size) + 0.5) * p.size;
          sample(src, cu * cos - cv * sin, cu * sin + cv * cos, px);
          const coverage = 1 - channel(px) / 255;
          const r = (p.size / 2) * Math.sqrt(coverage) * 1.42;
          const dist = Math.hypot(u - cu, v - cv);
          return clamp(r - dist + 0.5, 0, 1);
        };
        for (let y = 0, i = 0; y < h; y++) {
          for (let x = 0; x < w; x++, i += 4) {
            if (p.mode === "mono") {
              const k = ink(x, y, p.angle, (c) => luma(c[0], c[1], c[2]));
              d[i] = d[i + 1] = d[i + 2] = 255 * (1 - k);
            } else {
              d[i] = 255 * (1 - ink(x, y, p.angle + 15, (c) => c[0]));
              d[i + 1] = 255 * (1 - ink(x, y, p.angle + 75, (c) => c[1]));
              d[i + 2] = 255 * (1 - ink(x, y, p.angle, (c) => c[2]));
            }
            d[i + 3] = img.data[i + 3];
          }
        }
        return out;
      },
    },
  ],
];

export const filters: Op[] = filterGroups.flat();

const KERNELS: [string, string][] = [["soft", "Soft"], ["circle", "Circle"], ["square", "Square"], ["hexagon", "Hexagon"], ["cross", "Cross"]];
const KERNEL_LIMIT = 9;
const LIGHT_DETAIL = 512;

type Planes = ReturnType<typeof toPlanes>;

function shapeBlur(pl: Planes, w: number, h: number, shape: Particle, radius: number) {
  const step = Math.max(1, Math.ceil(radius / KERNEL_LIMIT));
  const [cw, ch] = [Math.ceil(w / step), Math.ceil(h / step)];
  const reach = Math.max(1, Math.round(radius / step));
  const runs: [dy: number, from: number, to: number][] = [];
  let area = 0;
  for (let dy = -reach; dy <= reach; dy++) {
    for (let dx = -reach; dx <= reach + 1; dx++) {
      const inside = dx <= reach && insideParticle(shape, dx / (reach + 0.5), dy / (reach + 0.5));
      const last = runs[runs.length - 1];
      const open = last && last[0] === dy && last[2] === dx - 1;
      if (inside && open) last[2] = dx;
      else if (inside) runs.push([dy, dx, dx]);
      if (inside) area++;
    }
  }
  const blurPlane = (plane: Float32Array) => {
    const small = new Float32Array(cw * ch);
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        let [sum, n] = [0, 0];
        for (let py = y * step; py < Math.min(h, (y + 1) * step); py++) for (let px = x * step; px < Math.min(w, (x + 1) * step); px++, n++) sum += plane[py * w + px];
        small[y * cw + x] = sum / n;
      }
    }
    const stride = cw + reach * 2 + 1;
    const sums = new Float64Array(stride * ch);
    for (let y = 0; y < ch; y++) for (let x = 0; x < stride - 1; x++) sums[y * stride + x + 1] = sums[y * stride + x] + small[y * cw + Math.min(cw - 1, Math.max(0, x - reach))];
    const soft = new Float32Array(cw * ch);
    const line = new Float64Array(cw);
    for (let y = 0; y < ch; y++) {
      line.fill(0);
      for (let r = 0; r < runs.length; r++) {
        const row = Math.min(ch - 1, Math.max(0, y + runs[r][0])) * stride + reach;
        const [from, to] = [row + runs[r][1], row + runs[r][2] + 1];
        for (let x = 0; x < cw; x++) line[x] += sums[to + x] - sums[from + x];
      }
      for (let x = 0, i = y * cw; x < cw; x++) soft[i + x] = line[x] / area;
    }
    if (step === 1) return soft;
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const fy = Math.min(ch - 1, Math.max(0, (y + 0.5) / step - 0.5));
      const [y0, y1] = [Math.floor(fy), Math.min(ch - 1, Math.floor(fy) + 1)];
      for (let x = 0; x < w; x++) {
        const fx = Math.min(cw - 1, Math.max(0, (x + 0.5) / step - 0.5));
        const [x0, x1] = [Math.floor(fx), Math.min(cw - 1, Math.floor(fx) + 1)];
        const [tx, ty] = [fx - x0, fy - y0];
        out[y * w + x] = (soft[y0 * cw + x0] * (1 - tx) + soft[y0 * cw + x1] * tx) * (1 - ty) + (soft[y1 * cw + x0] * (1 - tx) + soft[y1 * cw + x1] * tx) * ty;
      }
    }
    return out;
  };
  return { ...pl, r: blurPlane(pl.r), g: blurPlane(pl.g), b: blurPlane(pl.b), a: blurPlane(pl.a) };
}

function addLights(img: Img, p: Params) {
  const { width: w, height: h, data: d } = img;
  const rnd = mulberry32(29);
  const largest = (Math.max(w, h) / 8) * (p.size / 50);
  const stamp = particleMask(p.light, LIGHT_DETAIL, false);
  for (let n = 0; n < p.quantity; n++) {
    let [x, y, best] = [0, 0, -1];
    for (let k = 0; k < 6; k++) {
      const [tx, ty] = [Math.floor(rnd() * w), Math.floor(rnd() * h)];
      const i = (ty * w + tx) * 4;
      const light = luma(d[i], d[i + 1], d[i + 2]) * (d[i + 3] / 255);
      if (light > best) [x, y, best] = [tx, ty, light];
    }
    const size = Math.max(3, Math.round(largest * (0.35 + 0.65 * rnd())));
    const at = (y * w + x) * 4;
    const [hue, saturation] = rgbToHsl(d[at], d[at + 1], d[at + 2]);
    const turn = p.hue / 360 + (p.dual && n % 2 ? 0.5 : 0);
    const tone = hslToRgb((((hue + turn) % 1) + 1) % 1, Math.max(0.45, saturation), 0.62);
    const strength = (p.intensity / 100) * (0.25 + 0.4 * rnd());
    const ratio = LIGHT_DETAIL / size;
    for (let sy = 0; sy < size; sy++) {
      const py = y - (size >> 1) + sy;
      if (py < 0 || py >= h) continue;
      const row = Math.floor((sy + 0.5) * ratio) * LIGHT_DETAIL;
      for (let sx = 0; sx < size; sx++) {
        const px = x - (size >> 1) + sx;
        const cover = stamp[row + Math.floor((sx + 0.5) * ratio)];
        if (!cover || px < 0 || px >= w) continue;
        const i = (py * w + px) * 4;
        for (let c = 0; c < 3; c++) d[i + c] = screen(d[i + c], (tone[c] * strength * cover) / 255);
      }
    }
  }
}

export const lensBlur: Op = {
  id: "lens-blur",
  label: "Lens blur",
  params: [
    range("radius", "Blur", 0, 100, 12, "px"),
    range("bokeh", "Bokeh", 0, 100, 30, "%"),
    choice("kernel", "Blur shape", KERNELS),
    toggle("lights", "Lights"),
    choice("light", "Light shape", PARTICLES),
    range("hue", "Color", -180, 180, 0, "°"),
    range("size", "Size", 1, 100, 40),
    range("quantity", "Quantity", 0, 100, 40),
    range("intensity", "Intensity", 0, 100, 60, "%"),
    toggle("dual", "Dual tone"),
  ],
  run(img, p) {
    let out = img;
    if (p.radius > 0) {
      const pl = toPlanes(img);
      const k = (p.bokeh / 100) * 4;
      for (let i = 0; i < pl.r.length; i++) {
        const a = pl.a[i] / 255;
        if (!a) continue;
        const l = luma(pl.r[i], pl.g[i], pl.b[i]) / a;
        if (l <= 170) continue;
        const boost = 1 + k * ((l - 170) / 85) ** 2;
        pl.r[i] *= boost;
        pl.g[i] *= boost;
        pl.b[i] *= boost;
      }
      out = fromPlanes(p.kernel === "soft" ? blurPlanes(pl, p.radius / 2) : shapeBlur(pl, img.width, img.height, p.kernel, p.radius / 2));
    }
    if (p.lights) addLights(out, p);
    return out;
  },
};
