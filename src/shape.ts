// Procedural anatomy: point samplers for brain regions, brainstem, spine, nerves.
// Coordinates: y up, z forward (face), x left-right. Brain spans roughly [-1,1].

export type Vec3 = [number, number, number];

// small deterministic RNG so the brain looks the same every open
export function rng(seed: number) {
	let s = seed >>> 0 || 1;
	return () => {
		s ^= s << 13; s >>>= 0;
		s ^= s >> 17;
		s ^= s << 5; s >>>= 0;
		return s / 4294967296;
	};
}

function gauss(r: () => number) {
	return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
}

// cheap 3D value noise for gyri bumps
function hash(x: number, y: number, z: number) {
	const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
	return h - Math.floor(h);
}
function noise(x: number, y: number, z: number) {
	const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
	const xf = x - xi, yf = y - yi, zf = z - zi;
	const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
	let acc = 0;
	for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) for (let dz = 0; dz < 2; dz++) {
		const wgt = (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
		acc += wgt * hash(xi + dx, yi + dy, zi + dz);
	}
	return acc;
}
function gyri(x: number, y: number, z: number) {
	return 0.6 * noise(x * 6, y * 6, z * 6) + 0.3 * noise(x * 13, y * 13, z * 13) + 0.1 * noise(x * 27, y * 27, z * 27);
}

export interface Region {
	name: string;
	// returns a point inside the region; u in [0,1]^3 lets callers place
	// semantically-close notes in nearby spots
	sample(u: Vec3, r: () => number): Vec3;
}

const cerebellum: Region = {
	name: "cerebellum",
	sample(u, r) {
		const a = (u[0] - 0.5) * Math.PI * 1.2;
		const b = (u[1] - 0.5) * Math.PI * 0.9;
		const d = 1 - Math.pow(r(), 2) * 0.5;
		const fold = 1 + 0.12 * Math.sin(b * 22);
		return [
			Math.sin(a) * 0.48 * d,
			-0.32 + Math.sin(b) * 0.2 * d * fold,
			-0.62 + Math.cos(a) * Math.cos(b) * 0.22 * d,
		];
	},
};

// brainstem + spinal cord as a curve going down
export function spinePoint(t: number): Vec3 {
	// t=0 top of brainstem, t=1 bottom of spine
	const y = -0.15 - t * 3.4;
	const z = -0.25 - 0.12 * Math.sin(t * Math.PI * 1.6) + 0.05 * t;
	return [0, y, z];
}

const brainstem: Region = {
	name: "brainstem",
	sample(u, r) {
		const t = u[1] * 0.18;
		const c = spinePoint(t);
		const rad = 0.14 * (1 - u[1] * 0.3) * Math.sqrt(r());
		const ang = u[0] * Math.PI * 2;
		return [c[0] + Math.cos(ang) * rad, c[1], c[2] + Math.sin(ang) * rad];
	},
};

const spine: Region = {
	name: "spine",
	sample(u, r) {
		const t = 0.18 + u[1] * 0.82;
		const c = spinePoint(t);
		const rad = (0.07 - 0.03 * t) * Math.sqrt(r());
		const ang = u[0] * Math.PI * 2;
		return [c[0] + Math.cos(ang) * rad, c[1], c[2] + Math.sin(ang) * rad];
	},
};

// peripheral nerves fanning from the spine into a torso silhouette
const nerves: Region = {
	name: "nerves",
	sample(u, r) {
		const t = 0.2 + u[1] * 0.75;
		const c = spinePoint(t);
		const side = u[0] < 0.5 ? -1 : 1;
		const along = Math.pow(r(), 0.8);
		// torso half-width: shoulders wide, waist narrower, hips out
		const width = 0.55 + 0.9 * Math.exp(-Math.pow((t - 0.3) / 0.18, 2)) + 0.35 * Math.exp(-Math.pow((t - 0.92) / 0.1, 2));
		const droop = along * along * (0.25 + 0.2 * t);
		return [
			side * along * width + gauss(r) * 0.015,
			c[1] - droop + gauss(r) * 0.01,
			c[2] + 0.15 * along + gauss(r) * 0.02 + u[2] * 0.15,
		];
	},
};

// cortex: two hemispheres, sampled once into a point pool labelled by lobe.
// notes are snapped onto pool points so they fill the real shape.
export const LOBES = ["frontal", "prefrontal", "parietal", "temporal", "occipital"] as const;

function lobeOf(x: number, y: number, z: number): string {
	if (z > 0.55) return "prefrontal";
	if (y < 0.12 && z > -0.5) return "temporal";
	if (z > 0.02) return "frontal";
	if (z > -0.5) return "parietal";
	return "occipital";
}

export interface Pool { pts: Float32Array; lobe: string[]; }

export function cortexPool(count: number, seed = 3): Pool {
	const r = rng(seed);
	const pts = new Float32Array(count * 3);
	const lobe: string[] = [];
	let i = 0;
	while (i < count) {
		// random direction, radius biased toward the surface
		const z0 = r() * 2 - 1, th = r() * Math.PI * 2, s0 = Math.sqrt(1 - z0 * z0);
		const dx = s0 * Math.cos(th), dy = z0, dz = s0 * Math.sin(th);
		if (dy < -0.8) continue; // slightly flattened underside
		const surf = 1 + 0.09 * (gyri(dx * 1.3, dy * 1.3, dz * 1.3) - 0.5);
		const rad = surf * (1 - Math.pow(r(), 3) * 0.55);
		const side = dx < 0 ? -1 : 1;
		const x = side * (0.03 + Math.abs(dx) * 0.6 * rad);
		const y = 0.22 + dy * 0.62 * rad;
		const z = dz * 0.95 * rad;
		pts[i * 3] = x; pts[i * 3 + 1] = y; pts[i * 3 + 2] = z;
		lobe.push(lobeOf(x, y, z));
		i++;
	}
	return { pts, lobe };
}

// split pool indices into contiguous chunks along a Morton curve, sized by weight,
// so each group gets one compact patch of cortex
export function partitionPool(pts: Float32Array, weights: number[]): number[][] {
	const n = pts.length / 3;
	const keys = new Array<[number, number]>(n);
	const spread = (v: number) => {
		let x = v & 0x3ff;
		x = (x | (x << 16)) & 0x30000ff; x = (x | (x << 8)) & 0x300f00f;
		x = (x | (x << 4)) & 0x30c30c3; x = (x | (x << 2)) & 0x9249249;
		return x;
	};
	for (let i = 0; i < n; i++) {
		// hemisphere first so patches do not straddle the fissure
		const side = pts[i * 3] < 0 ? 0 : 1;
		const qx = Math.floor((Math.abs(pts[i * 3]) / 0.7) * 1023);
		const qy = Math.floor(((pts[i * 3 + 1] + 0.5) / 1.4) * 1023);
		const qz = Math.floor(((pts[i * 3 + 2] + 1) / 2) * 1023);
		keys[i] = [side * 2 ** 34 + spread(qz) * 4 + spread(qy) * 2 + spread(qx), i];
	}
	keys.sort((a, b) => a[0] - b[0]);
	const total = weights.reduce((a, b) => a + b, 0) || 1;
	const out: number[][] = [];
	let at = 0;
	weights.forEach((w, gi) => {
		const take = gi === weights.length - 1 ? n - at : Math.round((w / total) * n);
		out.push(keys.slice(at, at + take).map(k => k[1]));
		at += take;
	});
	return out;
}

// uniform grid for nearest-free-point lookup
export class Snapper {
	private cells = new Map<string, number[]>();
	private used: Uint8Array;
	min: Vec3 = [Infinity, Infinity, Infinity];
	max: Vec3 = [-Infinity, -Infinity, -Infinity];
	constructor(private pts: Float32Array, private idx: number[], private cell = 0.035) {
		this.used = new Uint8Array(pts.length / 3);
		for (const i of idx) {
			const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
			for (let a = 0; a < 3; a++) { this.min[a] = Math.min(this.min[a], pts[i * 3 + a]); this.max[a] = Math.max(this.max[a], pts[i * 3 + a]); }
			const k = this.key(x, y, z);
			let c = this.cells.get(k);
			if (!c) this.cells.set(k, c = []);
			c.push(i);
		}
	}
	get size() { return this.idx.length; }
	private key(x: number, y: number, z: number) {
		return `${Math.floor(x / this.cell)},${Math.floor(y / this.cell)},${Math.floor(z / this.cell)}`;
	}
	// nearest unused pool point to (x,y,z); reuses points once the pool runs dry
	take(x: number, y: number, z: number): Vec3 {
		const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell), cz = Math.floor(z / this.cell);
		for (let ring = 0; ring < 40; ring++) {
			let best = -1, bestD = Infinity;
			for (let a = -ring; a <= ring; a++) for (let b = -ring; b <= ring; b++) for (let c = -ring; c <= ring; c++) {
				if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) !== ring) continue;
				const list = this.cells.get(`${cx + a},${cy + b},${cz + c}`);
				if (!list) continue;
				for (const i of list) {
					if (this.used[i]) continue;
					const d = (this.pts[i * 3] - x) ** 2 + (this.pts[i * 3 + 1] - y) ** 2 + (this.pts[i * 3 + 2] - z) ** 2;
					if (d < bestD) { bestD = d; best = i; }
				}
			}
			if (best >= 0) {
				this.used[best] = 1;
				return [this.pts[best * 3], this.pts[best * 3 + 1], this.pts[best * 3 + 2]];
			}
		}
		this.used.fill(0); // exhausted: allow reuse
		const i = this.idx[Math.floor(Math.random() * this.idx.length)];
		return [this.pts[i * 3] + (Math.random() - 0.5) * 0.02, this.pts[i * 3 + 1] + (Math.random() - 0.5) * 0.02, this.pts[i * 3 + 2] + (Math.random() - 0.5) * 0.02];
	}
	// map a unit-cube coordinate into this region's bounding box
	at(u: Vec3): Vec3 {
		return [0, 1, 2].map(a => this.min[a] + u[a] * (this.max[a] - this.min[a])) as Vec3;
	}
}

// a real spine: 7 neck (cervical), 12 chest (thoracic) and 5 lower-back (lumbar) vertebrae, then the sacrum
export const VERTEBRAE = 24;
export const BACKBONE = 20; // with spine areas, how many of the vault's most-linked notes become the vertebrae
export function vertT(v: number) { return 0.17 + (v + 0.5) / (VERTEBRAE + 2) * 0.83; }
export function vertSize(v: number) { return 1.3 * (v < 7 ? 0.05 + v * 0.002 : v < 19 ? 0.064 + (v - 7) * 0.0025 : 0.094 + (v - 19) * 0.004); }
export function vertebraCenter(v: number): Vec3 { const c = spinePoint(vertT(v)), R = vertSize(v); return [0, c[1], c[2] + R]; }
// a point on vertebra v: the round body in front, the arch around the cord, the spike behind, the wings to the sides
export function vertebraPoint(v: number, r: () => number): Vec3 {
	const c = spinePoint(vertT(v)), R = vertSize(v), h = R * 0.6, k = r();
	if (k < 0.45) {
		const a = r() * Math.PI * 2, rr = R * Math.sqrt(r());
		return [Math.cos(a) * rr, c[1] + (r() - 0.5) * h, c[2] + R + Math.sin(a) * rr * 0.8];
	}
	if (k < 0.62) {
		const a = r() * Math.PI * 2;
		return [Math.cos(a) * R * 0.55, c[1] + (r() - 0.5) * h * 0.5, c[2] - 0.01 + Math.sin(a) * R * 0.45];
	}
	if (k < 0.8) {
		const s = r();
		return [(r() - 0.5) * 0.012, c[1] - s * R * (v < 7 ? 0.5 : v < 19 ? 1.1 : 0.6), c[2] - R * 0.45 - s * R * 1.5];
	}
	const side = r() < 0.5 ? -1 : 1, s = r();
	return [side * (R * 0.5 + s * R * 1.3), c[1] + (r() - 0.5) * 0.012, c[2] - R * 0.15 - s * R * 0.35];
}
// the bridge: a corpus callosum arching front to back between the hemispheres, then a stalk down to the top vertebra
export const BRIDGE = 40;
const BRIDGE_PATH: Vec3[] = [[0, 0.08, 0.3], [0, 0.2, 0.42], [0, 0.36, 0.3], [0, 0.42, 0], [0, 0.34, -0.3], [0, 0.18, -0.4], [0, 0.02, -0.28], spinePoint(0), spinePoint(0.09), spinePoint(0.17)];
export function bridgeCenter(s: number): Vec3 {
	// s: 0 at the front of the arch, 1 at the spine
	const f = Math.min(1, Math.max(0, s)) * (BRIDGE_PATH.length - 1), i = Math.min(BRIDGE_PATH.length - 2, Math.floor(f)), u = f - i;
	const at = (k: number) => BRIDGE_PATH[Math.max(0, Math.min(BRIDGE_PATH.length - 1, k))];
	const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
	return [0, 1, 2].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u)) as Vec3;
}
// a point on the bridge near s: a wide thin band across the arch, rounding into the stalk
export function bridgePoint(s: number, r: () => number): Vec3 {
	const c = bridgeCenter(s + (r() - 0.5) / BRIDGE * 1.6);
	const k = Math.min(1, Math.max(0, (s - 0.5) / 0.25)), stalk = k * k * (3 - 2 * k);
	const w = 0.3 * (1 - stalk) + 0.085 * stalk, h = 0.025 * (1 - stalk) + 0.06 * stalk;
	const a = r() * Math.PI * 2, rr = Math.sqrt(r()), x = Math.cos(a) * rr * w;
	// the band's sides curve up into the hemispheres
	return [x, c[1] + Math.sin(a) * rr * h + (1 - stalk) * x * x * 1.2, c[2] + gauss(r) * h * 0.5];
}

// the body: a nervous system grown like a tree's roots. Roots leave the spinal cord on both sides at every level, run out,
// droop under their own weight and split again and again into long thin tips; lower roots are longer, so the body
// widens toward the bottom. Grown once from a fixed seed, so it looks the same every open
export const ROOTS = 5; // per side, from the lumbar spine down; the ribs above carry the chest
export interface Nerve { pts: Vec3[]; parent: number; at: number; root: number; side: number; depth: number; len: number }
export function rootT(i: number) { return 0.8 + (i + 0.5) / ROOTS * 0.17; }
const norm = (v: Vec3): Vec3 => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
function growTree(): Nerve[] {
	const r = rng(29), out: Nerve[] = [];
	const grow = (p0: Vec3, dir: Vec3, len: number, depth: number, parent: number, at: number, root: number, side: number) => {
		const steps = Math.max(5, Math.round(len / 0.045)), pts: Vec3[] = [p0], me = out.length;
		out.push({ pts, parent, at, root, side, depth, len });
		const kids: [number, Vec3][] = [];
		let p = p0, d = dir;
		for (let k = 1; k <= steps; k++) {
			// each step bends toward straight down, twigs more than roots, and wanders a little
			d = norm([d[0] + gauss(r) * 0.07, d[1] - (0.02 + 0.02 * depth) + gauss(r) * 0.03, d[2] + gauss(r) * 0.07]);
			p = [p[0] + d[0] * len / steps, p[1] + d[1] * len / steps, p[2] + d[2] * len / steps];
			pts.push(p);
			if (depth < 3 && k > steps * 0.2 && k < steps * 0.9 && r() < (depth === 0 ? 0.3 : 0.22)) kids.push([k, d]);
		}
		for (const [k, kd] of kids)
			grow(pts[k], norm([kd[0] + side * (0.3 + 0.5 * r()), kd[1] - 0.2 - 0.3 * r(), kd[2] + gauss(r) * 0.6]), len * (0.4 + 0.3 * r()), depth + 1, me, k, root, side);
	};
	for (let i = 0; i < ROOTS; i++) for (const side of [-1, 1]) {
		const t = rootT(i) + (r() - 0.5) * 0.015, c = spinePoint(t), a = 0.7 + 0.45 * (i / ROOTS);
		grow([side * 0.02, c[1], c[2]], norm([side * Math.cos(a), -Math.sin(a), gauss(r) * 0.3]), (0.6 + 0.25 * r()), 0, -1, 0, i, side);
	}
	// below the cord, a horse's tail of nerves (the cauda equina) hangs almost straight down, carrying the line to the bottom
	for (const side of [-1, 1]) for (let j = 0; j < 3; j++)
		grow(spinePoint(0.97 + j * 0.01), norm([side * (0.06 + 0.08 * j), -1, gauss(r) * 0.08]), 1.0 + 0.2 * r(), 1, -1, 0, ROOTS - 1, side);
	return out;
}
export const TREE = growTree();
// every nerve of one root (level i, one side) with running lengths, so notes spread evenly along the whole root
const SUBTREES = new Map<string, { n: number[]; end: number[]; total: number }>();
TREE.forEach((nv, n) => {
	const key = nv.root + ":" + nv.side;
	let st = SUBTREES.get(key);
	if (!st) SUBTREES.set(key, st = { n: [], end: [], total: 0 });
	st.total += nv.len; st.n.push(n); st.end.push(st.total);
});
// a point s (0 at its start, 1 at its tip) along nerve n
export function nervePoint(n: number, s: number): Vec3 {
	const pts = TREE[n].pts, f = Math.min(1, Math.max(0, s)) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(f)), u = f - i;
	return [0, 1, 2].map(k => pts[i][k] + (pts[i + 1][k] - pts[i][k]) * u) as Vec3;
}
// the way back from s on nerve n to the spinal cord: down its own nerve, then each parent's, to where the root leaves the cord
export function nerveBack(n: number, s: number): Vec3[] {
	const out: Vec3[] = [];
	let nv = TREE[n], k = Math.min(1, Math.max(0, s)) * (nv.pts.length - 1);
	for (;;) {
		for (let j = Math.floor(k); j >= 0; j -= 3) out.push(nv.pts[j]);
		if (nv.parent < 0) break;
		k = nv.at; nv = TREE[nv.parent];
	}
	out.push(nv.pts[0]);
	return out;
}
// where a body note sits: u[1] picks the root (top to bottom), u[0] the side, u[2] how far along the root and its branches
export function branchSite(u: Vec3) {
	const i = Math.min(ROOTS - 1, Math.floor(Math.min(0.999, Math.max(0, u[1])) * ROOTS));
	const st = SUBTREES.get(i + ":" + (u[0] < 0.5 ? -1 : 1))!;
	const at = Math.min(0.999, Math.max(0, u[2])) * st.total;
	let j = 0;
	while (j < st.end.length - 1 && st.end[j] < at) j++;
	const n = st.n[j], start = st.end[j] - TREE[n].len;
	return { n, s: (at - start) / TREE[n].len };
}
const branches: Region = {
	name: "branches",
	sample(u, r) {
		const b = bodySite(u), p = b.kind === "rib" ? ribPoint(b.i, b.s, b.side) : nervePoint(b.n, b.s), j = 0.012;
		return [p[0] + gauss(r) * j, p[1] + gauss(r) * j, p[2] + gauss(r) * j];
	},
};

// the ribcage: 12 ribs hanging off the chest vertebrae, curving round to the breastbone
export const RIBS = 12;
export function ribPoint(i: number, s: number, side: number): Vec3 {
	// i: rib 0 (top) to 11; s: 0 at the spine, 1 at the front
	const t = vertT(7 + i);
	const c = spinePoint(t);
	const f = (i + 1) / (RIBS + 1);
	const W = 0.4 + 0.62 * Math.sin(Math.PI * Math.min(1, f * 1.1));
	const D = 0.3 + 0.24 * Math.sin(Math.PI * f);
	const reach = i < 7 ? 1 : 1 - (i - 6) * 0.13; // the lower ribs stop short of the breastbone
	const ph = s * Math.PI * reach;
	return [side * W * Math.sin(ph), c[1] - 0.3 * Math.sin(ph / 2) * (0.5 + f), c[2] + D - D * Math.cos(ph)];
}
// the shoulder girdle: collarbones from the top of the breastbone out to the shoulders, a shoulder blade behind,
// and the top of the upper arm hanging from the shoulder; s runs along each bone
export function shoulderPoint(part: number, s: number, side: number): Vec3 {
	const top = ribPoint(0, 1, 1), sh: Vec3 = [side * 1.0, top[1] + 0.2, top[2] - 0.32];
	if (part === 0) return [side * s * 1.0, top[1] + 0.1 + 0.1 * s, top[2] - 0.32 * s]; // collarbone
	if (part === 1) {
		// shoulder blade: a curved plate on the back of the ribs, narrowing to a point at the bottom
		const v = s, w = 0.32 * (1 - v) * Math.sin(Math.PI * Math.min(1, 0.2 + v));
		return [side * (0.62 - 0.12 * v + (((s * 7919) % 1) - 0.5) * w), sh[1] - 0.05 - 0.7 * v, sh[2] - 0.12 - 0.08 * Math.sin(Math.PI * v)];
	}
	// upper arm: out from the shoulder and curving down beside the ribs to the elbow
	const el: Vec3 = [sh[0] + side * 0.15, sh[1] - 0.87, sh[2] + 0.06];
	if (part === 2) return [sh[0] + side * (0.1 * Math.sin(Math.PI * 0.5 * s) + 0.05), sh[1] - 0.12 - 0.75 * s, sh[2] + 0.06 * s];
	// forearm: two bones side by side from the elbow down to the wrist
	const wr: Vec3 = [el[0] + side * 0.06, el[1] - 0.72, el[2] + 0.12];
	if (part === 3 || part === 4) { const o = part === 3 ? -0.025 : 0.025; return [el[0] + (wr[0] - el[0]) * s + o, el[1] + (wr[1] - el[1]) * s, el[2] + (wr[2] - el[2]) * s + o]; }
	// hand: five fingers fanning down from the wrist (s picks the finger and the spot along it)
	const f = Math.min(4, Math.floor(s * 5)), q = s * 5 - f, a = (f - 2) * 0.12;
	return [wr[0] + side * Math.sin(a) * 0.3 * q, wr[1] - 0.05 - Math.cos(a) * 0.3 * q, wr[2] + (f - 2) * 0.03 * q];
}
// the breastbone as a plate: a wide handle at the top, a long body, and a small tip; u runs across it, s down it
export function sternumPoint(s: number, u: number): Vec3 {
	const top = ribPoint(0, 1, 1), low = ribPoint(6, 1, 1), y = top[1] + 0.06 + (low[1] - top[1] - 0.18) * s;
	const w = s < 0.22 ? 0.13 - 0.2 * s : s < 0.92 ? 0.075 : 0.075 * (1 - (s - 0.92) / 0.08) + 0.01;
	return [(u - 0.5) * 2 * w, y, top[2] + (low[2] - top[2]) * s + 0.02];
}
// cartilage from the front of the lower ribs, curving up to the bottom of the breastbone
export function cartilagePoint(i: number, s: number, side: number): Vec3 {
	const a = ribPoint(i, 1, side), b = sternumPoint(0.9, 0.5);
	return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * Math.pow(s, 0.6), a[2] + (b[2] - a[2]) * s];
}
// the pelvis at the foot of the spine: the sacrum, the two hip wings, the ring that runs round to the front,
// and the thigh bones hanging from the hip sockets
export function pelvisPoint(part: number, s: number, side: number): Vec3 {
	const c = spinePoint(0.95), sock: Vec3 = [side * 0.5, c[1] - 0.32, c[2] + 0.28];
	if (part === 0) { const w = 0.16 * (1 - s); return [side * w * Math.sin(s * 9) * 0.6 + side * w * 0.4, c[1] - 0.45 * s, c[2] - 0.03 + 0.08 * s]; } // sacrum and tailbone
	if (part === 1) { const a = s * Math.PI; return [side * (0.14 + 0.58 * Math.sin(a * 0.5)), c[1] + 0.3 * Math.sin(a) - 0.05 - 0.27 * s, c[2] + 0.05 + 0.3 * s * s]; } // hip wing rim
	if (part === 2) { const a = s * Math.PI; return [side * (0.12 + 0.36 * Math.sin(a)), c[1] - 0.2 - 0.1 * s, c[2] + 0.04 + 0.46 * (1 - Math.cos(a)) / 2]; } // the ring round to the front
	if (part === 3) return [sock[0] * (1 - s * 0.85), sock[1] - 0.12 * Math.sin(s * Math.PI) - 0.08 * s, sock[2] + 0.2 * s]; // the lower arch to the front
	return [sock[0] - side * 0.1 * s, sock[1] - 1.05 * s, sock[2] - 0.02 * s]; // thigh bone
}
// every body area gets levels from the top down: first the 12 ribs, then the roots below them
export const BODY_LEVELS = RIBS + ROOTS;
export type BodySite = { kind: "rib"; i: number; side: number; s: number } | { kind: "branch"; n: number; s: number };
export function bodySite(u: Vec3): BodySite {
	const lv = Math.min(BODY_LEVELS - 1, Math.floor(Math.min(0.999, Math.max(0, u[1])) * BODY_LEVELS));
	const side = u[0] < 0.5 ? -1 : 1;
	if (lv < RIBS) return { kind: "rib", i: lv, side, s: 0.08 + 0.9 * (u[0] < 0.5 ? u[0] * 2 : (u[0] - 0.5) * 2) };
	return { kind: "branch", ...branchSite([u[0], (lv - RIBS + 0.5) / ROOTS, u[2]]) };
}

// the spinal cord as a thick column of notes: a point near height t, packed toward the middle
export function cordPoint(t: number, r: () => number): Vec3 {
	const c = spinePoint(Math.min(1, Math.max(0, t))), a = r() * Math.PI * 2, rad = Math.min(0.11, Math.abs(gauss(r)) * 0.04);
	return [Math.cos(a) * rad, c[1], c[2] + Math.sin(a) * rad];
}

export const REGIONS: Region[] = [cerebellum, brainstem, spine, nerves, branches];

export function regionByName(n: string) {
	return REGIONS.find(r => r.name === n)!;
}

// faint outline dust so the brain's shape reads even with few notes
export function outlinePoints(count: number, seed = 7): Float32Array {
	const r = rng(seed);
	const cortex = cortexPool(Math.floor(count * 0.88), seed + 1).pts;
	const out = new Float32Array(count * 3);
	out.set(cortex, 0);
	const rest = [brainstem]; // the body has its own glow, the root tree; the cerebellum's box-shaped dust read as a patch under the brain
	for (let i = cortex.length / 3; i < count; i++) {
		const p = rest[Math.floor(r() * rest.length)].sample([r(), r(), r()], r);
		out.set(p, i * 3);
	}
	return out;
}

// the body glow: a skeleton drawn in dotted light. Ribs, breastbone, collarbones, shoulder blades and arms, the vertebrae
// round a dense spinal cord that rises into the brain, and the roots of the nerves below the ribs
const TREE_LEN = TREE.reduce((n, nv) => n + nv.len, 0);
export function bodyPoints(count: number, seed = 11): Float32Array {
	const r = rng(seed);
	const out = new Float32Array(count * 3);
	const bead = (v: number, n: number) => (Math.round(v * n) + gauss(r) * 0.12) / n; // dots gather in beads, so bones read as dotted lines
	const j = (p: Vec3, a: number): Vec3 => [p[0] + gauss(r) * a, p[1] + gauss(r) * a, p[2] + gauss(r) * a];
	for (let i = 0; i < count; i++) {
		let p: Vec3;
		const k = r();
		const sd = r() < 0.5 ? -1 : 1, b1 = (n: number) => Math.min(1, Math.max(0, bead(r(), n)));
		if (k < 0.18) p = j(ribPoint(Math.floor(r() * RIBS), b1(34), sd), 0.009);
		else if (k < 0.2) p = j(cartilagePoint(7 + Math.floor(r() * 3), b1(10), sd), 0.007);
		else if (k < 0.245) p = j(sternumPoint(b1(22), r()), 0.006); // the breastbone plate
		else if (k < 0.33) {
			// collarbones, shoulder blades, upper arms, both forearm bones and the hands
			const part = [0, 1, 2, 2, 3, 4, 5][Math.floor(r() * 7)];
			p = j(shoulderPoint(part, part === 1 || part === 5 ? r() : b1(24), sd), part === 1 ? 0.02 : 0.008);
		} else if (k < 0.39) { const part = [0, 1, 1, 2, 3][Math.floor(r() * 5)]; p = j(pelvisPoint(part, part === 0 ? r() : b1(26), sd), part === 0 ? 0.015 : 0.009); }
		else if (k < 0.42) p = j(pelvisPoint(4, b1(26), sd), 0.009);
		else if (k < 0.55) p = vertebraPoint(Math.floor(r() * VERTEBRAE), r);
		else if (k < 0.69) p = cordPoint(r(), r); // from inside the brain all the way down, so the cord joins the brain
		else {
			// a spot on the roots picked by length, thin and frayed toward the tips
			let at = r() * TREE_LEN, n = 0;
			while (n < TREE.length - 1 && at > TREE[n].len) { at -= TREE[n].len; n++; }
			const s = at / TREE[n].len;
			p = j(nervePoint(n, s), 0.004 + 0.02 * s * (TREE[n].depth + 1) / 4);
		}
		out.set(p, i * 3);
	}
	return out;
}

// sphere layout: one ball per group arranged on a ring-ish spiral
// sphere layout: biggest group in the middle, the rest on a sunflower spiral
export function sphereCenter(i: number, n: number): Vec3 {
	if (i === 0) return [0, 0, 0];
	const golden = Math.PI * (3 - Math.sqrt(5));
	const r = 0.75 + 0.62 * Math.sqrt(i);
	const th = golden * i;
	return [Math.cos(th) * r, Math.sin(th) * r * 0.8, (i % 2 ? 0.25 : -0.25)];
}

export function spherePoint(center: Vec3, radius: number, u: Vec3, r: () => number): Vec3 {
	const x = u[0] * 2 - 1, y = u[1] * 2 - 1, z = u[2] * 2 - 1;
	const sx = x * Math.sqrt(1 - y * y / 2 - z * z / 2 + y * y * z * z / 3);
	const sy = y * Math.sqrt(1 - z * z / 2 - x * x / 2 + z * z * x * x / 3);
	const sz = z * Math.sqrt(1 - x * x / 2 - y * y / 2 + x * x * y * y / 3);
	const j = 0.04 * radius;
	return [center[0] + sx * radius + (r() - 0.5) * j, center[1] + sy * radius + (r() - 0.5) * j, center[2] + sz * radius + (r() - 0.5) * j];
}

