export type Segment = ["M" | "L", number, number] | ["Q", number, number, number, number] | ["C", number, number, number, number, number, number] | ["Z"];
export type Path = Segment[];
type Spot = [number, number];

const TAU = Math.PI * 2;
const ROUND = 0.5523;

const ring = (n: number, radius: (i: number) => number, turn = -Math.PI / 2): Spot[] =>
  Array.from({ length: n }, (_, i) => [Math.cos(turn + (i * TAU) / n) * radius(i), Math.sin(turn + (i * TAU) / n) * radius(i)]);
const poly = (points: Spot[]): Path => [...points.map(([x, y], i): Segment => [i ? "L" : "M", x, y]), ["Z"]];
const regular = (n: number, turn?: number) => poly(ring(n, () => 1, turn));
const star = (n: number, inner: number) => poly(ring(n * 2, (i) => (i % 2 ? inner : 1)));
const turned = (path: Path, quarter: number): Path =>
  path.map((s) => {
    const out: (string | number)[] = [s[0]];
    for (let i = 1; i < s.length; i += 2) {
      const [x, y] = [s[i] as number, s[i + 1] as number];
      out.push(...([[x, y], [-y, x], [-x, -y], [y, -x]][quarter] as Spot));
    }
    return out as unknown as Segment;
  });

function ellipse(rx: number, ry: number, cx = 0, cy = 0, back = false): Path {
  const [kx, ky] = [rx * ROUND, ry * ROUND];
  const s = back ? -1 : 1;
  return [
    ["M", cx + rx, cy],
    ["C", cx + rx, cy + s * ky, cx + kx, cy + s * ry, cx, cy + s * ry],
    ["C", cx - kx, cy + s * ry, cx - rx, cy + s * ky, cx - rx, cy],
    ["C", cx - rx, cy - s * ky, cx - kx, cy - s * ry, cx, cy - s * ry],
    ["C", cx + kx, cy - s * ry, cx + rx, cy - s * ky, cx + rx, cy],
    ["Z"],
  ];
}

function petals(n: number, valley: number, bulge: number): Path {
  const at = (i: number, r: number): Spot => {
    const a = -Math.PI / 2 + ((i - 0.5) * TAU) / n;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const path: Path = [["M", ...at(0, valley)]];
  for (let i = 0; i < n; i++) path.push(["C", ...at(i + 0.02, bulge), ...at(i + 0.98, bulge), ...at(i + 1, valley)]);
  return [...path, ["Z"]];
}

function gear(n: number): Path {
  const points: Spot[] = [];
  for (let i = 0; i < n; i++)
    for (const [r, shift] of [[0.76, -0.3], [1, -0.2], [1, 0.2], [0.76, 0.3]]) {
      const a = -Math.PI / 2 + ((i + shift) * TAU) / n;
      points.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  return [...poly(points), ...ellipse(0.32, 0.32, 0, 0, true)];
}

const corners = (r: number, corner: (x: number, y: number, dx: number, dy: number) => Segment[]): Path => {
  const path: Path = [["M", -1 + r, -1], ["L", 1 - r, -1], ...corner(1, -1, 1, r), ["L", 1, 1 - r], ...corner(1, 1, -1, r), ["L", -1 + r, 1], ...corner(-1, 1, -1, -r), ["L", -1, -1 + r], ...corner(-1, -1, 1, -r)];
  return [...path, ["Z"]];
};
const ENDS = (x: number, y: number, r: number): [Spot, Spot] => {
  const across: Spot = [x - Math.sign(x) * r, y];
  const down: Spot = [x, y - Math.sign(y) * r];
  return x * y < 0 ? [across, down] : [down, across];
};
const cut = (r: number) => corners(r, (x, y) => [["L", ...ENDS(x, y, r)[1]]]);
const scooped = (r: number) => corners(r, (x, y) => [["Q", x - Math.sign(x) * r, y - Math.sign(y) * r, ...ENDS(x, y, r)[1]]]);
const softened = (r: number) => corners(r, (x, y) => [["Q", x, y, ...ENDS(x, y, r)[1]]]);
const stepped = (r: number) => corners(r, (x, y) => [["L", x - Math.sign(x) * r, y - Math.sign(y) * r], ["L", ...ENDS(x, y, r)[1]]]);

const ARROW: Path = poly([[-1, -0.32], [0.15, -0.32], [0.15, -0.8], [1, 0], [0.15, 0.8], [0.15, 0.32], [-1, 0.32]]);
const CHEVRON: Path = poly([[-0.7, -1], [0, -1], [0.7, 0], [0, 1], [-0.7, 1], [0, 0]]);
const BUBBLE: Path = [
  ["M", -0.8, -0.9], ["L", 0.8, -0.9], ["Q", 1, -0.9, 1, -0.7], ["L", 1, 0.25], ["Q", 1, 0.45, 0.8, 0.45], ["L", -0.2, 0.45],
  ["L", -0.6, 0.9], ["L", -0.55, 0.45], ["L", -0.8, 0.45], ["Q", -1, 0.45, -1, 0.25], ["L", -1, -0.7], ["Q", -1, -0.9, -0.8, -0.9], ["Z"],
];

const LIBRARY: [id: string, label: string, path: Path][] = [
  ["triangle", "Triangle", poly([[0, -1], [1, 1], [-1, 1]])],
  ["heart", "Heart", [["M", 0, 0.95], ["C", -0.5, 0.5, -1, 0.15, -1, -0.35], ["C", -1, -0.7, -0.75, -0.9, -0.48, -0.9], ["C", -0.25, -0.9, -0.08, -0.77, 0, -0.55], ["C", 0.08, -0.77, 0.25, -0.9, 0.48, -0.9], ["C", 0.75, -0.9, 1, -0.7, 1, -0.35], ["C", 1, 0.15, 0.5, 0.5, 0, 0.95], ["Z"]]],
  ["right-triangle", "Right triangle", poly([[-1, -1], [1, 1], [-1, 1]])],
  ["diamond", "Diamond", poly([[0, -1], [0.75, 0], [0, 1], [-0.75, 0]])],
  ["parallelogram", "Parallelogram", poly([[-0.5, -0.65], [1, -0.65], [0.5, 0.65], [-1, 0.65]])],
  ["trapezoid", "Trapezoid", poly([[-0.55, -0.65], [0.55, -0.65], [1, 0.65], [-1, 0.65]])],
  ["pentagon", "Pentagon", regular(5)],
  ["hexagon", "Hexagon", regular(6, 0)],
  ["octagon", "Octagon", regular(8, Math.PI / 8)],
  ["pill", "Pill", [["M", -0.6, -0.4], ["L", 0.6, -0.4], ["C", 1.13, -0.4, 1.13, 0.4, 0.6, 0.4], ["L", -0.6, 0.4], ["C", -1.13, 0.4, -1.13, -0.4, -0.6, -0.4], ["Z"]]],
  ["squircle", "Squircle", [["M", 0, -1], ["C", 0.85, -1, 1, -0.85, 1, 0], ["C", 1, 0.85, 0.85, 1, 0, 1], ["C", -0.85, 1, -1, 0.85, -1, 0], ["C", -1, -0.85, -0.85, -1, 0, -1], ["Z"]]],
  ["semicircle", "Half circle", [["M", -1, 0.5], ["C", -1, -0.83, 1, -0.83, 1, 0.5], ["Z"]]],
  ["quarter", "Quarter circle", [["M", -1, 1], ["L", -1, -1], ["C", 0.1046, -1, 1, -0.1046, 1, 1], ["Z"]]],
  ["ring", "Ring", [...ellipse(1, 1), ...ellipse(0.6, 0.6, 0, 0, true)]],
  ["window", "Square ring", [...poly([[-1, -1], [1, -1], [1, 1], [-1, 1]]), ...poly([[-0.62, -0.62], [-0.62, 0.62], [0.62, 0.62], [0.62, -0.62]])]],
  ["egg", "Egg", [["M", 0, -1], ["C", 0.45, -1, 0.75, -0.25, 0.75, 0.25], ["C", 0.75, 0.7, 0.42, 1, 0, 1], ["C", -0.42, 1, -0.75, 0.7, -0.75, 0.25], ["C", -0.75, -0.25, -0.45, -1, 0, -1], ["Z"]]],
  ["drop", "Drop", [["M", 0, -1], ["C", 0.25, -0.5, 0.68, -0.1, 0.68, 0.35], ["C", 0.68, 0.72, 0.38, 1, 0, 1], ["C", -0.38, 1, -0.68, 0.72, -0.68, 0.35], ["C", -0.68, -0.1, -0.25, -0.5, 0, -1], ["Z"]]],
  ["leaf", "Leaf", [["M", -1, 1], ["C", -1, -0.4, -0.4, -1, 1, -1], ["C", 1, 0.4, 0.4, 1, -1, 1], ["Z"]]],
  ["moon", "Moon", [["M", 0.35, -0.95], ["C", -1.05, -1.1, -1.05, 1.1, 0.35, 0.95], ["C", -0.4, 0.55, -0.4, -0.55, 0.35, -0.95], ["Z"]]],
  ["star-4", "Star, 4 points", star(4, 0.42)],
  ["star-6", "Star, 6 points", star(6, 0.58)],
  ["star-8", "Star, 8 points", star(8, 0.62)],
  ["burst-12", "Burst, 12 points", star(12, 0.76)],
  ["burst-20", "Burst, 20 points", star(20, 0.84)],
  ["glimmer", "Glimmer", [["M", 0, -1], ["Q", 0.12, -0.12, 1, 0], ["Q", 0.12, 0.12, 0, 1], ["Q", -0.12, 0.12, -1, 0], ["Q", -0.12, -0.12, 0, -1], ["Z"]]],
  ["flower-4", "Flower, 4 petals", petals(4, 0.42, 1.35)],
  ["flower-6", "Flower, 6 petals", petals(6, 0.55, 1.3)],
  ["flower-8", "Flower, 8 petals", petals(8, 0.66, 1.2)],
  ["badge", "Badge", petals(14, 0.88, 1.06)],
  ["gear", "Gear", gear(9)],
  ["cross", "Cross", poly([[-0.34, -1], [0.34, -1], [0.34, -0.34], [1, -0.34], [1, 0.34], [0.34, 0.34], [0.34, 1], [-0.34, 1], [-0.34, 0.34], [-1, 0.34], [-1, -0.34], [-0.34, -0.34]])],
  ["times", "Times", poly([[-0.66, -1], [0, -0.34], [0.66, -1], [1, -0.66], [0.34, 0], [1, 0.66], [0.66, 1], [0, 0.34], [-0.66, 1], [-1, 0.66], [-0.34, 0], [-1, -0.66]])],
  ["arrow-right", "Arrow right", ARROW],
  ["arrow-down", "Arrow down", turned(ARROW, 1)],
  ["arrow-left", "Arrow left", turned(ARROW, 2)],
  ["arrow-up", "Arrow up", turned(ARROW, 3)],
  ["arrow-both", "Double arrow", poly([[-1, 0], [-0.4, -0.6], [-0.4, -0.24], [0.4, -0.24], [0.4, -0.6], [1, 0], [0.4, 0.6], [0.4, 0.24], [-0.4, 0.24], [-0.4, 0.6]])],
  ["chevron-right", "Chevron right", CHEVRON],
  ["chevron-left", "Chevron left", turned(CHEVRON, 2)],
  ["cut-corners", "Cut corners", cut(0.35)],
  ["plaque", "Plaque", scooped(0.35)],
  ["soft", "Soft corners", softened(0.7)],
  ["stepped", "Stepped corners", stepped(0.25)],
  ["bubble", "Speech bubble", BUBBLE],
  ["bubble-round", "Round speech bubble", [["M", -0.45, 0.62], ["C", -1.5, 0.1, -0.95, -0.9, 0, -0.9], ["C", 1.3, -0.9, 1.35, 0.75, -0.1, 0.7], ["L", -0.7, 0.95], ["Z"]]],
  ["cloud", "Cloud", [["M", -0.6, 0.6], ["C", -1.1, 0.6, -1.12, -0.05, -0.68, -0.08], ["C", -0.68, -0.55, -0.12, -0.72, 0.1, -0.35], ["C", 0.4, -0.58, 0.76, -0.32, 0.68, 0.02], ["C", 1.12, 0.02, 1.1, 0.6, 0.65, 0.6], ["Z"]]],
  ["lightning", "Lightning", poly([[0.2, -1], [-0.6, 0.15], [-0.08, 0.15], [-0.25, 1], [0.6, -0.25], [0.06, -0.25]])],
  ["shield", "Shield", [["M", 0, -1], ["Q", 0.4, -0.72, 0.85, -0.72], ["C", 0.9, 0.2, 0.6, 0.75, 0, 1], ["C", -0.6, 0.75, -0.9, 0.2, -0.85, -0.72], ["Q", -0.4, -0.72, 0, -1], ["Z"]]],
  ["ribbon", "Ribbon", poly([[-1, -0.4], [1, -0.4], [0.75, 0], [1, 0.4], [-1, 0.4], [-0.75, 0]])],
  ["bookmark", "Bookmark", poly([[-0.6, -1], [0.6, -1], [0.6, 1], [0, 0.55], [-0.6, 1]])],
  ["tag", "Tag", [...poly([[-1, 0], [-0.45, -0.6], [1, -0.6], [1, 0.6], [-0.45, 0.6]]), ...ellipse(0.12, 0.12, -0.45, 0, true)]],
  ["house", "House", poly([[0, -1], [1, -0.1], [0.72, -0.1], [0.72, 0.95], [-0.72, 0.95], [-0.72, -0.1], [-1, -0.1]])],
];

export function extent(path: Path) {
  const xs: number[] = [];
  const ys: number[] = [];
  let [px, py] = [0, 0];
  for (const s of path) {
    if (s[0] === "Z") continue;
    const p = [px, py, ...(s.slice(1) as number[])];
    for (let k = 0; k <= 24; k++) {
      const t = k / 24;
      const u = 1 - t;
      const mix = (o: number) =>
        s[0] === "C" ? u ** 3 * p[o] + 3 * u * u * t * p[2 + o] + 3 * u * t * t * p[4 + o] + t ** 3 * p[6 + o] : s[0] === "Q" ? u * u * p[o] + 2 * u * t * p[2 + o] + t * t * p[4 + o] : s[0] === "M" ? p[2 + o] : u * p[o] + t * p[2 + o];
      xs.push(mix(0));
      ys.push(mix(1));
    }
    [px, py] = p.slice(-2);
  }
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

function fitted(path: Path): Path {
  const e = extent(path);
  const scale = 1 / Math.max(e.w, e.h);
  const [ox, oy] = [(1 - e.w * scale) / 2 - e.x * scale, (1 - e.h * scale) / 2 - e.y * scale];
  return path.map((s) => s.map((v, i) => (typeof v === "string" ? v : v * scale + (i % 2 ? ox : oy))) as unknown as Segment);
}

export const SHAPE_PATHS = LIBRARY.map(([id, label]) => ({ id, label }));
const paths = new Map(LIBRARY.map(([id, , path]) => [id, fitted(path)]));

export const shapePath = (id: string): Path => paths.get(id) ?? paths.get("triangle")!;

export function tracePath(ctx: CanvasRenderingContext2D, path: Path, w: number, h: number) {
  for (const s of path) {
    if (s[0] === "M") ctx.moveTo(s[1] * w, s[2] * h);
    else if (s[0] === "L") ctx.lineTo(s[1] * w, s[2] * h);
    else if (s[0] === "Q") ctx.quadraticCurveTo(s[1] * w, s[2] * h, s[3] * w, s[4] * h);
    else if (s[0] === "C") ctx.bezierCurveTo(s[1] * w, s[2] * h, s[3] * w, s[4] * h, s[5] * w, s[6] * h);
    else ctx.closePath();
  }
}

export const bendThrough = (a: { x: number; y: number }, b: { x: number; y: number }, through: { x: number; y: number }) => ({
  x: 2 * through.x - (a.x + b.x) / 2,
  y: 2 * through.y - (a.y + b.y) / 2,
});
