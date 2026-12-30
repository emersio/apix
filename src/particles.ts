export type Particle = "circle" | "hexagon" | "square" | "triangle" | "heart" | "cross" | "star" | "glimmer";

export const PARTICLES: [Particle, string][] = [
  ["circle", "Circle"], ["hexagon", "Hexagon"], ["square", "Square"], ["triangle", "Triangle"], ["heart", "Heart"], ["cross", "Cross"], ["star", "Star"], ["glimmer", "Glimmer"],
];

export function insideParticle(type: Particle, x: number, y: number): boolean {
  const [ax, ay] = [Math.abs(x), Math.abs(y)];
  if (type === "square") return ax <= 1 && ay <= 1;
  if (type === "circle") return x * x + y * y <= 1;
  if (type === "hexagon") return ay <= 0.866 && ax * 0.866 + ay * 0.5 <= 0.866;
  if (type === "triangle") return y <= 0.85 && ax <= (y + 1) / 1.85;
  if (type === "cross") return (ax <= 0.36 && ay <= 1) || (ay <= 0.36 && ax <= 1);
  if (type === "glimmer") return Math.sqrt(ax) + Math.sqrt(ay) <= 1;
  if (type === "heart") {
    const [u, v] = [x * 1.15, 0.12 - y * 1.12];
    return (u * u + v * v - 1) ** 3 - u * u * v ** 3 <= 0;
  }
  const slice = (2 * Math.PI) / 5;
  const a = Math.abs((((Math.atan2(x, -y) % slice) + slice * 1.5) % slice) - slice / 2);
  const r = Math.hypot(x, y);
  const [ix, iy] = [0.42 * Math.sin(slice / 2), 0.42 * Math.cos(slice / 2)];
  const [px, py] = [r * Math.sin(a), r * Math.cos(a)];
  return (py - 1) * ix - px * (iy - 1) <= 0;
}

const SAMPLES = [-1 / 3, 0, 1 / 3];

function coverage(type: Particle, x: number, y: number, size: number, scale: number) {
  let hits = 0;
  for (const dy of SAMPLES) for (const dx of SAMPLES) if (insideParticle(type, (((x + 0.5 + dx) / size) * 2 - 1) / scale, (((y + 0.5 + dy) / size) * 2 - 1) / scale)) hits++;
  return hits / 9;
}

export function particleMask(type: Particle, size: number, hollow: boolean): Uint8Array {
  const out = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const full = coverage(type, x, y, size, 1);
      out[y * size + x] = Math.round(255 * Math.max(0, hollow ? full - coverage(type, x, y, size, 0.62) : full));
    }
  }
  return out;
}
