// Every non-anatomy form. Each one places an anchor per entry (note or chat);
// the view scatters that entry's paragraph/message dots around its anchor.
import type { Entry } from "./data";
import { Vec3, sphereCenter, spherePoint, rng } from "./shape";

export interface Ctx {
	entries: Entry[];
	gi: number[]; // group index per entry
	groups: { name: string; count: number; dots: number }[];
	u: Vec3[]; // per-group semantic coords in [0,1]^3
	g: Vec3[]; // global semantic coords (galaxy)
	tMin: number;
	tMax: number;
	deg?: number[]; // links per entry
	tagged?: boolean[]; // entry has at least one tag
	table?: TableSpec; // the table builder's choices
}

// the table builder: two properties on the axes, an optional filter on a third, drawn in one of six forms
export type Axis = "none" | "group" | "month" | "year" | "hour" | "weekday" | "monthOfYear" | "week" | "dayAdded" | "weekAdded" | "monthAdded" | "yearAdded";
export interface TableSpec { across: Axis; down: Axis; filter: string; form: "grid" | "bubbles" | "bars" | "heat" | "ribbon" | "waves"; smooth: number }
export const AXES: [Axis, string][] = [["none", "None"], ["group", "Group"], ["month", "Month"], ["year", "Year"], ["hour", "Hour of the day"], ["weekday", "Weekday"], ["monthOfYear", "Month of the year"], ["week", "Week"], ["dayAdded", "Day added"], ["weekAdded", "Week added"], ["monthAdded", "Month added"], ["yearAdded", "Year added"]];

export interface Label { text: string; p: Vec3; kind: "group" | "axis"; at?: Vec3 } // at: the spot the label points to, joined by a line

export interface LayoutResult {
	anchor: Float32Array; // entries * 3
	spread: Float32Array; // per entry: how far its dots scatter
	flat: boolean; // 2D chart: face the camera, no spinning
	labels: Label[];
	stat?: string;
}

export interface FormDef { id: string; name: string; hint: string; answer?: boolean }

export const FORMS: FormDef[] = [
	{ id: "anatomy", name: "Anatomy", hint: "brain, spine and nerves" },
	{ id: "galaxy", name: "Galaxy", hint: "free cloud, similar notes close" },
	{ id: "grid", name: "Grid", hint: "a square of dots per group, side by side" },
	{ id: "spheres", name: "Spheres", hint: "one ball per folder" },
	{ id: "clusters", name: "Clusters", hint: "balls by topic, not folder" },
	{ id: "shells", name: "Shells", hint: "one shell per folder" },
	{ id: "wheel", name: "Wheel", hint: "folder slices, older inside" },
	{ id: "ribbon", name: "Ribbon", hint: "folders × months" },
	{ id: "lifelines", name: "Lifelines", hint: "each folder over time", answer: true },
	{ id: "stream", name: "Stream", hint: "how much you wrote, stacked", answer: true },
	{ id: "waves", name: "Waves", hint: "a wave per area over time", answer: true },
	{ id: "bars", name: "Bars", hint: "notes per month, stacked by area", answer: true },
	{ id: "blocks", name: "Blocks", hint: "a row per area, similar notes in blocks" },
	{ id: "radial", name: "Radial", hint: "a spoke per area, newer further out" },
	{ id: "year", name: "Year", hint: "the last 12 months around a ring" },
	{ id: "share", name: "Share", hint: "where most of your thinking goes" },
	{ id: "folders", name: "Folders", hint: "boxes sized by folder" },
	{ id: "calendar", name: "Calendar", hint: "every day you wrote", answer: true },
	{ id: "clock", name: "Clock", hint: "what hour you write", answer: true },
	{ id: "chord", name: "Chord", hint: "areas round a ring, links across it", answer: true },
	{ id: "returns", name: "Returns", hint: "what you keep coming back to", answer: true },
	{ id: "balance", name: "Balance", hint: "last 90 days against the 90 before", answer: true },
	{ id: "ranks", name: "Ranks", hint: "each area's rank month by month", answer: true },
	{ id: "flow", name: "Flow", hint: "months flowing into the groups they fed", answer: true },
	{ id: "check", name: "Check", hint: "how much of each group is tagged", answer: true },
	{ id: "columns", name: "Columns", hint: "a column per group, oldest at the bottom", answer: true },
	{ id: "quad", name: "Quad", hint: "old or new against lonely or linked", answer: true },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const GOLDEN = Math.PI * (3 - Math.sqrt(5));

function result(n: number, flat: boolean): LayoutResult {
	return { anchor: new Float32Array(n * 3), spread: new Float32Array(n), flat, labels: [] };
}

function tNorm(ctx: Ctx, t: number) {
	return Math.min(1, Math.max(0, (t - ctx.tMin) / Math.max(1, ctx.tMax - ctx.tMin)));
}

function monthKey(t: number) { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth(); }

// pack items into a cell as a sunflower so cells read as dense blobs
function packCells(keys: (string | number)[], radiusOf: (k: string | number, n: number) => number) {
	const lists = new Map<string | number, number[]>();
	keys.forEach((k, i) => { if (!lists.has(k)) lists.set(k, []); lists.get(k)!.push(i); });
	const off: [number, number][] = keys.map(() => [0, 0]);
	for (const [k, idx] of lists) {
		const R = radiusOf(k, idx.length);
		idx.forEach((i, j) => {
			const r = R * Math.sqrt((j + 0.5) / idx.length);
			off[i] = [Math.cos(j * GOLDEN) * r, Math.sin(j * GOLDEN) * r];
		});
	}
	return off;
}

function groupLabels(ctx: Ctx, res: LayoutResult) {
	const sum = ctx.groups.map(() => [0, 0, 0, 0]);
	ctx.entries.forEach((_, i) => {
		const s = sum[ctx.gi[i]];
		s[0] += res.anchor[i * 3]; s[1] += res.anchor[i * 3 + 1]; s[2] += res.anchor[i * 3 + 2]; s[3]++;
	});
	ctx.groups.forEach((g, i) => {
		const s = sum[i];
		if (s[3]) res.labels.push({ text: g.name, p: [s[0] / s[3], s[1] / s[3], s[2] / s[3]], kind: "group" });
	});
}

function galaxy(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, false);
	ctx.g.forEach((p, i) => { res.anchor.set(p, i * 3); res.spread[i] = 0.05; });
	groupLabels(ctx, res);
	return res;
}

function spheres(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, false);
	const r = ctx.groups.map(g => 0.07 * Math.cbrt(g.count) + 0.05);
	const c = ctx.groups.map((_, i) => sphereCenter(i, ctx.groups.length));
	const rnd = rng(11);
	ctx.entries.forEach((_, i) => {
		const k = ctx.gi[i];
		res.anchor.set(spherePoint(c[k], r[k], ctx.u[i], rnd), i * 3);
		res.spread[i] = 0.05 * r[k] + 0.01;
	});
	groupLabels(ctx, res);
	return res;
}

// k-means on galaxy coords; balls named by the most telling title word
function clusters(ctx: Ctx): LayoutResult {
	const n = ctx.entries.length;
	const k = Math.min(14, Math.max(2, Math.round(Math.sqrt(n / 12))));
	const rnd = rng(5);
	let cent: Vec3[] = Array.from({ length: k }, () => ctx.g[Math.floor(rnd() * n)]);
	const lab = new Int32Array(n);
	for (let it = 0; it < 25; it++) {
		for (let i = 0; i < n; i++) {
			let best = 0, bd = Infinity;
			for (let c = 0; c < k; c++) {
				const d = (ctx.g[i][0] - cent[c][0]) ** 2 + (ctx.g[i][1] - cent[c][1]) ** 2 + (ctx.g[i][2] - cent[c][2]) ** 2;
				if (d < bd) { bd = d; best = c; }
			}
			lab[i] = best;
		}
		const acc = Array.from({ length: k }, () => [0, 0, 0, 0]);
		for (let i = 0; i < n; i++) { const a = acc[lab[i]]; a[0] += ctx.g[i][0]; a[1] += ctx.g[i][1]; a[2] += ctx.g[i][2]; a[3]++; }
		cent = acc.map((a, c) => a[3] ? [a[0] / a[3], a[1] / a[3], a[2] / a[3]] as Vec3 : cent[c]);
	}
	const sizes = Array.from({ length: k }, (_, c) => ({ c, n: 0 }));
	for (let i = 0; i < n; i++) sizes[lab[i]].n++;
	const order = sizes.filter(s => s.n).sort((a, b) => b.n - a.n);
	const slot = new Map(order.map((s, i) => [s.c, i]));
	// per-cluster rank-normalised coords so each ball is filled
	const local: Vec3[] = ctx.g.map(() => [0.5, 0.5, 0.5]);
	for (const s of order) {
		const idx: number[] = [];
		for (let i = 0; i < n; i++) if (lab[i] === s.c) idx.push(i);
		for (let a = 0; a < 3; a++) [...idx].sort((x, y) => ctx.g[x][a] - ctx.g[y][a]).forEach((i, r) => { local[i][a] = (r + 0.5) / idx.length; });
	}
	// word that best separates each cluster's titles from the rest
	const words = ctx.entries.map(e => new Set((e.title.toLowerCase().match(/[a-z][a-z0-9]{3,}/g) ?? []).filter(w => !STOP.has(w))));
	const total = new Map<string, number>();
	words.forEach(ws => ws.forEach(w => total.set(w, (total.get(w) ?? 0) + 1)));
	const res = result(n, false);
	const rr = rng(12);
	for (const s of order) {
		const cnt = new Map<string, number>();
		for (let i = 0; i < n; i++) if (lab[i] === s.c) words[i].forEach(w => cnt.set(w, (cnt.get(w) ?? 0) + 1));
		let best = "", score = 0;
		for (const [w, c] of cnt) { if (c < 2) continue; const sc = c * Math.log(n / total.get(w)!); if (sc > score) { score = sc; best = w; } }
		const i0 = slot.get(s.c)!;
		const center = sphereCenter(i0, order.length);
		const rad = 0.07 * Math.cbrt(s.n) + 0.05;
		res.labels.push({ text: `${best || "misc"} · ${s.n}`, p: center, kind: "group" });
		for (let i = 0; i < n; i++) if (lab[i] === s.c) {
			res.anchor.set(spherePoint(center, rad, local[i], rr), i * 3);
			res.spread[i] = 0.05 * rad + 0.01;
		}
	}
	return res;
}

function shells(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, false);
	const G = ctx.groups.length;
	const rad = ctx.groups.map((_, i) => 0.45 + 2.0 * Math.sqrt((i + 0.5) / G));
	ctx.entries.forEach((_, i) => {
		const k = ctx.gi[i], u = ctx.u[i];
		const th = u[0] * Math.PI * 2, ph = Math.acos(2 * u[1] - 1);
		const r = rad[k] * (0.97 + u[2] * 0.06);
		res.anchor.set([Math.sin(ph) * Math.cos(th) * r, Math.cos(ph) * r, Math.sin(ph) * Math.sin(th) * r], i * 3);
		res.spread[i] = 0.025;
	});
	// spread labels around so shells don't stack them
	ctx.groups.forEach((g, i) => { const a = Math.PI / 2 + i * GOLDEN; res.labels.push({ text: g.name, p: [Math.cos(a) * rad[i], Math.sin(a) * rad[i], 0], kind: "group" }); });
	return res;
}

function wheel(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const total = ctx.groups.reduce((n, g) => n + Math.max(g.count, ctx.entries.length * 0.012), 0);
	let at = 0;
	const sector = ctx.groups.map(g => { const w = Math.max(g.count, ctx.entries.length * 0.012) / total * Math.PI * 2; const s = [at, w]; at += w; return s; });
	ctx.entries.forEach((e, i) => {
		const [a0, w] = sector[ctx.gi[i]];
		const ang = a0 + w * (0.05 + 0.9 * ctx.u[i][0]);
		const r = 0.35 + 2.2 * Math.sqrt(tNorm(ctx, e.time));
		res.anchor.set([Math.cos(ang) * r, Math.sin(ang) * r, (ctx.u[i][1] - 0.5) * 0.15], i * 3);
		res.spread[i] = 0.03;
	});
	ctx.groups.forEach((g, i) => {
		if (sector[i][1] < 0.14) return; // too thin to label
		const mid = sector[i][0] + sector[i][1] / 2;
		res.labels.push({ text: g.name, p: [Math.cos(mid) * 2.75, Math.sin(mid) * 2.75, 0], kind: "group" });
	});
	return res;
}

// rows = folders, columns = months
function ribbon(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const m0 = monthKey(ctx.tMin), m1 = monthKey(ctx.tMax);
	const M = Math.max(1, m1 - m0 + 1), G = ctx.groups.length;
	const W = 6, dx = W / M, dy = Math.min(0.32, 4 / G);
	const x0 = -W / 2, y0 = (G - 1) * dy / 2;
	const keys = ctx.entries.map((e, i) => `${ctx.gi[i]}:${Math.min(M - 1, Math.max(0, monthKey(e.time) - m0))}`);
	const cell = Math.min(dx, dy) * 0.46;
	const maxN = Math.max(...[...new Set(keys)].map(k => keys.filter(x => x === k).length));
	const off = packCells(keys, (_, n) => cell * Math.sqrt(n / maxN) + cell * 0.15);
	ctx.entries.forEach((e, i) => {
		const col = Math.min(M - 1, Math.max(0, monthKey(e.time) - m0));
		res.anchor.set([x0 + (col + 0.5) * dx + off[i][0], y0 - ctx.gi[i] * dy + off[i][1], 0], i * 3);
		res.spread[i] = cell * 0.25;
	});
	ctx.groups.forEach((g, i) => res.labels.push({ text: g.name, p: [x0 - 0.15, y0 - i * dy, 0], kind: "axis" }));
	const every = Math.max(1, Math.ceil(M / 12));
	for (let c = 0; c < M; c += every) {
		const mk = m0 + c;
		res.labels.push({ text: `${MONTHS[mk % 12]} ${String(Math.floor(mk / 12)).slice(2)}`, p: [x0 + (c + 0.5) * dx, y0 - G * dy - 0.05, 0], kind: "axis" });
	}
	return res;
}

function lifelines(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, W = 6, dy = Math.min(0.32, 4 / G);
	const x0 = -W / 2, y0 = (G - 1) * dy / 2;
	const first = ctx.groups.map(() => Infinity), last = ctx.groups.map(() => -Infinity);
	ctx.entries.forEach((e, i) => {
		const k = ctx.gi[i];
		first[k] = Math.min(first[k], e.time); last[k] = Math.max(last[k], e.time);
		res.anchor.set([x0 + tNorm(ctx, e.time) * W, y0 - k * dy + (ctx.u[i][1] - 0.5) * dy * 0.35, 0], i * 3);
		res.spread[i] = dy * 0.12;
	});
	const fmt = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", year: "2-digit" });
	ctx.groups.forEach((g, i) => res.labels.push({ text: `${g.name}  ${fmt(first[i])}–${fmt(last[i])}`, p: [x0 - 0.15, y0 - i * dy, 0], kind: "axis" }));
	return res;
}

// stacked, centred bands of dots per folder per month
function stream(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const m0 = monthKey(ctx.tMin), m1 = monthKey(ctx.tMax);
	const M = Math.max(1, m1 - m0 + 1), G = ctx.groups.length, W = 6, dx = W / M;
	const vol = Array.from({ length: M }, () => new Array<number>(G).fill(0));
	const col = ctx.entries.map(e => Math.min(M - 1, Math.max(0, monthKey(e.time) - m0)));
	ctx.entries.forEach((e, i) => { vol[col[i]][ctx.gi[i]] += e.parts.length + 1; });
	const maxT = Math.max(...vol.map(v => v.reduce((a, b) => a + b, 0))) || 1;
	const H = 3.2 / maxT;
	const band = vol.map(v => {
		let y = -v.reduce((a, b) => a + b, 0) * H / 2;
		return v.map(c => { const b = [y, y + c * H]; y += c * H; return b; });
	});
	ctx.entries.forEach((e, i) => {
		const [b0, b1] = band[col[i]][ctx.gi[i]];
		res.anchor.set([-W / 2 + (col[i] + ctx.u[i][0]) * dx, b0 + (b1 - b0) * ctx.u[i][1], 0], i * 3);
		res.spread[i] = Math.min(dx * 0.5, (b1 - b0) * 0.5);
	});
	// label each folder where its band is thickest
	ctx.groups.forEach((g, k) => {
		let best = 0, bm = 0;
		for (let m = 0; m < M; m++) if (vol[m][k] > best) { best = vol[m][k]; bm = m; }
		if (best * H > 0.08) res.labels.push({ text: g.name, p: [-W / 2 + (bm + 0.5) * dx, (band[bm][k][0] + band[bm][k][1]) / 2, 0], kind: "group" });
	});
	const every = Math.max(1, Math.ceil(M / 12));
	for (let c = 0; c < M; c += every) {
		const mk = m0 + c;
		res.labels.push({ text: `${MONTHS[mk % 12]} ${String(Math.floor(mk / 12)).slice(2)}`, p: [-W / 2 + (c + 0.5) * dx, -1.85, 0], kind: "axis" });
	}
	return res;
}

// squarified treemap of folders by dot count
function folders(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const items = ctx.groups.map((g, i) => ({ i, w: g.dots }));
	const rects = new Array<[number, number, number, number]>(items.length);
	const total = items.reduce((n, it) => n + it.w, 0);
	const W = 5.8, H = 3.6;
	let x = -W / 2, y = -H / 2, w = W, h = H;
	let row: typeof items = [];
	const scale = (W * H) / total;
	const worst = (r: typeof items, side: number) => {
		const s = r.reduce((n, it) => n + it.w * scale, 0);
		const mx = Math.max(...r.map(it => it.w * scale)), mn = Math.min(...r.map(it => it.w * scale));
		return Math.max(side * side * mx / (s * s), (s * s) / (side * side * mn));
	};
	const layoutRow = (r: typeof items) => {
		const s = r.reduce((n, it) => n + it.w * scale, 0);
		if (w >= h) { const cw = s / h; let yy = y; for (const it of r) { const ch = it.w * scale / cw; rects[it.i] = [x, yy, cw, ch]; yy += ch; } x += cw; w -= cw; }
		else { const ch = s / w; let xx = x; for (const it of r) { const cw = it.w * scale / ch; rects[it.i] = [xx, y, cw, ch]; xx += cw; } y += ch; h -= ch; }
	};
	for (const it of items) {
		const side = Math.min(w, h);
		if (!row.length || worst([...row, it], side) <= worst(row, side)) row.push(it);
		else { layoutRow(row); row = [it]; }
	}
	if (row.length) layoutRow(row);
	ctx.entries.forEach((_, i) => {
		const [rx, ry, rw, rh] = rects[ctx.gi[i]];
		const pad = Math.min(rw, rh) * 0.06;
		res.anchor.set([rx + pad + ctx.u[i][0] * (rw - 2 * pad), -(ry + pad + ctx.u[i][1] * (rh - 2 * pad)), 0], i * 3);
		res.spread[i] = Math.min(rw, rh) * 0.025;
	});
	ctx.groups.forEach((g, i) => { const [rx, ry, rw] = rects[i]; if (rw > 0.25) res.labels.push({ text: g.name, p: [rx + 0.08, -ry - 0.06, 0], kind: "axis" }); });
	return res;
}

// GitHub-style: a row of weeks per year, a cell per day
function calendar(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const day = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };
	const y0 = new Date(ctx.tMin).getFullYear(), y1 = new Date(ctx.tMax).getFullYear();
	const Y = y1 - y0 + 1, c = 0.06, blockH = 8 * c + 0.12;
	const top = (Y - 1) * blockH / 2 + 3.5 * c;
	const cellOf = (t: number) => {
		const d = day(t), jan1 = new Date(d.getFullYear(), 0, 1);
		const doy = Math.round((d.getTime() - jan1.getTime()) / 864e5);
		const week = Math.floor((doy + jan1.getDay()) / 7);
		return { x: -53 * c / 2 + (week + 0.5) * c, y: top - (d.getFullYear() - y0) * blockH - (d.getDay() + 0.5) * c };
	};
	const keys = ctx.entries.map(e => day(e.time).getTime());
	const off = packCells(keys, () => c * 0.42);
	ctx.entries.forEach((e, i) => {
		const p = cellOf(e.time);
		res.anchor.set([p.x + off[i][0], p.y + off[i][1], 0], i * 3);
		res.spread[i] = c * 0.18;
	});
	for (let yy = y0; yy <= y1; yy++) res.labels.push({ text: String(yy), p: [-53 * c / 2 - 0.12, top - (yy - y0) * blockH - 3.5 * c, 0], kind: "axis" });
	for (let m = 0; m < 12; m++) { const p = cellOf(new Date(y0, m, 1).getTime()); res.labels.push({ text: MONTHS[m], p: [p.x, top + 0.1, 0], kind: "axis" }); }
	// days written + longest run
	const days = [...new Set(keys)].sort((a, b) => a - b);
	let run = 1, best = 1, bestEnd = days[0];
	for (let i = 1; i < days.length; i++) {
		run = Math.round((days[i] - days[i - 1]) / 864e5) === 1 ? run + 1 : 1;
		if (run > best) { best = run; bestEnd = days[i]; }
	}
	res.stat = `Written on ${days.length.toLocaleString()} days. Longest run: ${best} days in a row, to ${new Date(bestEnd).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}.`;
	return res;
}

// angle = hour of day, distance = how recent
function clock(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const hours = new Array<number>(24).fill(0);
	ctx.entries.forEach((e, i) => {
		if (!e.clock) {
			// no real time of day: park in the hub so it doesn't fake a noon spike
			const a = ctx.u[i][0] * Math.PI * 2, r = 0.22 * Math.sqrt(ctx.u[i][1]);
			res.anchor.set([Math.cos(a) * r, Math.sin(a) * r, 0], i * 3);
			res.spread[i] = 0.02;
			return;
		}
		const d = new Date(e.time);
		const h = d.getHours() + d.getMinutes() / 60;
		hours[d.getHours()] += e.parts.length + 1;
		const ang = Math.PI / 2 - (h / 24) * Math.PI * 2;
		const r = 0.45 + 2.0 * tNorm(ctx, e.time);
		res.anchor.set([Math.cos(ang) * r, Math.sin(ang) * r, (ctx.u[i][2] - 0.5) * 0.1], i * 3);
		res.spread[i] = 0.035;
	});
	for (let h = 0; h < 24; h += 3) {
		const ang = Math.PI / 2 - (h / 24) * Math.PI * 2;
		res.labels.push({ text: `${String(h).padStart(2, "0")}:00`, p: [Math.cos(ang) * 2.7, Math.sin(ang) * 2.7, 0], kind: "axis" });
	}
	res.labels.push({ text: "no time", p: [0, -0.32, 0], kind: "axis" });
	const peak = hours.indexOf(Math.max(...hours));
	res.stat = `You write most around ${String(peak).padStart(2, "0")}:00. Older entries sit near the middle.`;
	return res;
}

const STOP = new Set("with that this from your have what when then than them there their about into also been were which would could should more some only other over such very each like does done make made need want used using claude session sessions video note notes".split(" "));

// one row per group; a smooth wave of how much it was written over time, filled with its notes
function waves(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, W = 6, rowH = Math.min(0.42, 4.2 / G), amp = rowH * 1.9;
	const x0 = -W / 2, y0 = (G - 1) * rowH / 2;
	const B = 120, dens = ctx.groups.map(() => new Float32Array(B));
	const bw = 3; // smoothing, in bins
	ctx.entries.forEach((e, i) => {
		const c = tNorm(ctx, e.time) * (B - 1);
		for (let k = Math.max(0, Math.floor(c - bw * 3)); k <= Math.min(B - 1, Math.ceil(c + bw * 3)); k++)
			dens[ctx.gi[i]][k] += Math.exp(-((k - c) ** 2) / (2 * bw * bw)) * (e.parts.length + 1);
	});
	const peak = Math.max(...dens.map(d => Math.max(...d))) || 1;
	ctx.entries.forEach((e, i) => {
		const g = ctx.gi[i], t = tNorm(ctx, e.time), k = Math.round(t * (B - 1));
		const h = dens[g][k] / peak * amp;
		res.anchor.set([x0 + t * W, y0 - g * rowH + ctx.u[i][1] * h, -g * 0.02], i * 3);
		res.spread[i] = Math.min(0.03, h * 0.2 + 0.005);
	});
	ctx.groups.forEach((gr, i) => res.labels.push({ text: gr.name, p: [x0 - 0.15, y0 - i * rowH, 0], kind: "axis" }));
	const m0 = monthKey(ctx.tMin), M = Math.max(1, monthKey(ctx.tMax) - m0 + 1), every = Math.max(1, Math.ceil(M / 12));
	for (let c = 0; c < M; c += every) {
		const mk = m0 + c, t = Math.min(1, c / Math.max(1, M - 1));
		res.labels.push({ text: `${MONTHS[mk % 12]} ${String(Math.floor(mk / 12)).slice(2)}`, p: [x0 + t * W, y0 - G * rowH - 0.05, 0], kind: "axis" });
	}
	return res;
}

// a bar per month, stacked by group, tallest month on top
function bars(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const m0 = monthKey(ctx.tMin), M = Math.max(1, monthKey(ctx.tMax) - m0 + 1), G = ctx.groups.length;
	const W = 6, dx = W / M, bw = dx * 0.7, x0 = -W / 2;
	const col = ctx.entries.map(e => Math.min(M - 1, Math.max(0, monthKey(e.time) - m0)));
	const cnt = Array.from({ length: M }, () => new Array<number>(G).fill(0));
	ctx.entries.forEach((_, i) => cnt[col[i]][ctx.gi[i]]++);
	const tallest = Math.max(...cnt.map(c => c.reduce((a, b) => a + b, 0))) || 1;
	const H = 3.4, per = H / tallest, yb = -1.7;
	const start = cnt.map(c => { let y = 0; return c.map(n => { const s0 = y; y += n; return s0; }); });
	const seen = cnt.map(c => c.map(() => 0));
	ctx.entries.forEach((_, i) => {
		const m = col[i], g = ctx.gi[i], j = seen[m][g]++;
		const n = start[m][g] + j + ctx.u[i][1] * 0.9;
		res.anchor.set([x0 + (m + 0.5) * dx + (ctx.u[i][0] - 0.5) * bw, yb + n * per, 0], i * 3);
		res.spread[i] = Math.min(bw * 0.15, per * 0.4);
	});
	for (let m = 0; m < M; m++) {
		const tot = cnt[m].reduce((a, b) => a + b, 0);
		if (tot) res.labels.push({ text: String(tot), p: [x0 + (m + 0.5) * dx, yb + tot * per + 0.08, 0], kind: "axis" });
	}
	const every = Math.max(1, Math.ceil(M / 12));
	for (let c = 0; c < M; c += every) {
		const mk = m0 + c;
		res.labels.push({ text: `${MONTHS[mk % 12]} ${String(Math.floor(mk / 12)).slice(2)}`, p: [x0 + (c + 0.5) * dx, yb - 0.12, 0], kind: "axis" });
	}
	res.stat = `Busiest month: ${tallest} notes.`;
	return res;
}

// a row per group; inside it, similar notes gather into blocks along the row
function blocks(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, W = 6, dy = Math.min(0.36, 4.2 / G), BINS = 10;
	const x0 = -W / 2, y0 = (G - 1) * dy / 2;
	const keys = ctx.entries.map((_, i) => `${ctx.gi[i]}:${Math.min(BINS - 1, Math.floor(ctx.u[i][0] * BINS))}`);
	const counts = new Map<string, number>(); keys.forEach(k => counts.set(k, (counts.get(k) ?? 0) + 1));
	const maxN = Math.max(...counts.values());
	const cell = Math.min(W / BINS, dy) * 0.46;
	const off = packCells(keys, (_, n) => cell * Math.sqrt(n / maxN) + cell * 0.12);
	ctx.entries.forEach((_, i) => {
		const b = Math.min(BINS - 1, Math.floor(ctx.u[i][0] * BINS));
		res.anchor.set([x0 + (b + 0.5) * W / BINS + off[i][0], y0 - ctx.gi[i] * dy + off[i][1], 0], i * 3);
		res.spread[i] = cell * 0.2;
	});
	ctx.groups.forEach((g, i) => res.labels.push({ text: g.name, p: [x0 - 0.15, y0 - i * dy, 0], kind: "axis" }));
	return res;
}

// a spoke per group; older notes near the centre, newer further out
function radial(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length;
	ctx.entries.forEach((e, i) => {
		const a = (ctx.gi[i] / G) * Math.PI * 2 - Math.PI / 2 + (ctx.u[i][0] - 0.5) * (Math.PI * 2 / G) * 0.35;
		const r = 0.35 + tNorm(ctx, e.time) * 1.75;
		res.anchor.set([Math.cos(a) * r, Math.sin(a) * r, 0], i * 3);
		res.spread[i] = 0.02;
	});
	ctx.groups.forEach((g, k) => {
		const a = (k / G) * Math.PI * 2 - Math.PI / 2;
		res.labels.push({ text: g.name, p: [Math.cos(a) * 2.3, Math.sin(a) * 2.3, 0], kind: "group" });
	});
	res.stat = "Older notes sit near the centre; the newest are on the outside.";
	return res;
}

// the last 12 months around a ring: one slice per month, day 1 inside to day 31 outside; anything older sits in the middle
function year(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const now = new Date(ctx.tMax), endKey = now.getFullYear() * 12 + now.getMonth();
	let inYear = 0;
	ctx.entries.forEach((e, i) => {
		const d = new Date(e.time), k = endKey - (d.getFullYear() * 12 + d.getMonth());
		if (k < 0 || k > 11) {
			const a = ctx.u[i][0] * Math.PI * 2, r = 0.45 * Math.sqrt(ctx.u[i][1]);
			res.anchor.set([Math.cos(a) * r, Math.sin(a) * r, 0], i * 3); res.spread[i] = 0.01; return;
		}
		inYear++;
		const slot = 11 - k, a = Math.PI / 2 - (slot + 0.15 + ctx.u[i][0] * 0.7) / 12 * Math.PI * 2;
		const r = 0.7 + (d.getDate() / 31) * 1.4;
		res.anchor.set([Math.cos(a) * r, Math.sin(a) * r, 0], i * 3);
		res.spread[i] = 0.025;
	});
	for (let slot = 0; slot < 12; slot++) {
		const mk = endKey - 11 + slot, a = Math.PI / 2 - (slot + 0.5) / 12 * Math.PI * 2;
		res.labels.push({ text: `${MONTHS[((mk % 12) + 12) % 12]} ${String(Math.floor(mk / 12)).slice(2)}`, p: [Math.cos(a) * 2.35, Math.sin(a) * 2.35, 0], kind: "axis" });
	}
	res.stat = `${inYear} notes in the last 12 months; older ones gather in the middle.`;
	return res;
}

// horizontal bars, biggest share first: where does most of your thinking go?
function share(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, tot = ctx.entries.length || 1;
	const order = ctx.groups.map((g, i) => i).sort((a, b) => ctx.groups[b].count - ctx.groups[a].count);
	const rowOf = new Map(order.map((g, r) => [g, r]));
	const W = 5.5, dy = Math.min(0.34, 4 / G), x0 = -W / 2 + 0.6, y0 = (G - 1) * dy / 2;
	const top = ctx.groups[order[0]]?.count || 1;
	ctx.entries.forEach((_, i) => {
		const g = ctx.gi[i], row = rowOf.get(g)!, len = ctx.groups[g].count / top * W;
		res.anchor.set([x0 + ctx.u[i][0] * len, y0 - row * dy + (ctx.u[i][1] - 0.5) * dy * 0.6, 0], i * 3);
		res.spread[i] = dy * 0.08;
	});
	let acc = 0, half = 0;
	order.forEach((g, r) => {
		const pct = Math.round(ctx.groups[g].count / tot * 100);
		acc += ctx.groups[g].count; if (!half && acc > tot / 2) half = r + 1;
		res.labels.push({ text: `${ctx.groups[g].name} · ${pct}%`, p: [x0 - 0.15, y0 - r * dy, 0], kind: "axis" });
	});
	res.stat = `More than half of what is shown is in the first ${half} of ${G}.`;
	return res;
}

// areas as arcs round a ring, sized by notes; turn Links on and the links cross the ring as chords
function chord(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, tot = ctx.entries.length || 1, gap = 0.04, R = 1.9;
	const free = Math.PI * 2 - gap * G, start: number[] = [];
	let a = -Math.PI / 2;
	ctx.groups.forEach(g => { start.push(a); a += free * g.count / tot + gap; });
	ctx.entries.forEach((_, i) => {
		const g = ctx.gi[i], span = free * ctx.groups[g].count / tot;
		const t = start[g] + ctx.u[i][0] * span, r = R + (ctx.u[i][1] - 0.5) * 0.18;
		res.anchor.set([Math.cos(t) * r, Math.sin(t) * r, 0], i * 3);
		res.spread[i] = 0.015;
	});
	ctx.groups.forEach((g, k) => {
		const m = start[k] + free * g.count / tot / 2;
		res.labels.push({ text: `${g.name} ${g.count}`, p: [Math.cos(m) * (R + 0.35), Math.sin(m) * (R + 0.35), 0], kind: "group" });
	});
	res.stat = "Turn on Links to see which areas connect across the ring.";
	return res;
}

// a row per area, most-returned-to first: dots by week across time, and how many weeks you came back to it
function returns(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, WEEK = 7 * 864e5;
	const weeks = ctx.groups.map(() => new Set<number>());
	ctx.entries.forEach((e, i) => weeks[ctx.gi[i]].add(Math.floor(e.time / WEEK)));
	const order = ctx.groups.map((_, i) => i).sort((a, b) => weeks[b].size - weeks[a].size);
	const rowOf = new Map(order.map((g, r) => [g, r]));
	const W = 6, dy = Math.min(0.36, 4.2 / G), x0 = -W / 2 + 0.4, y0 = (G - 1) * dy / 2;
	ctx.entries.forEach((e, i) => {
		const row = rowOf.get(ctx.gi[i])!;
		res.anchor.set([x0 + tNorm(ctx, e.time) * W, y0 - row * dy + (ctx.u[i][1] - 0.5) * dy * 0.5, 0], i * 3);
		res.spread[i] = dy * 0.06;
	});
	order.forEach((g, r) => res.labels.push({ text: `${ctx.groups[g].name} · ${weeks[g].size} wk`, p: [x0 - 0.15, y0 - r * dy, 0], kind: "axis" }));
	const top = order[0];
	if (top !== undefined) res.stat = `You came back to ${ctx.groups[top].name} in ${weeks[top].size} different weeks.`;
	return res;
}

// a see-saw per area: the 90 days before on the left, the last 90 days on the right, so you see where attention moved
function balance(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, P = 90 * 864e5, now = ctx.tMax;
	const side = ctx.entries.map(e => (e.time > now - P ? 1 : e.time > now - 2 * P ? -1 : 0));
	const cnt = ctx.groups.map(() => [0, 0]);
	ctx.entries.forEach((_, i) => { if (side[i]) cnt[ctx.gi[i]][side[i] > 0 ? 1 : 0]++; });
	const most = Math.max(1, ...cnt.flat()), W = 2.6;
	const order = ctx.groups.map((_, i) => i).sort((a, b) => (cnt[b][1] - cnt[b][0]) - (cnt[a][1] - cnt[a][0]));
	const rowOf = new Map(order.map((g, r) => [g, r]));
	const dy = Math.min(0.34, 4 / G), y0 = (G - 1) * dy / 2;
	ctx.entries.forEach((_, i) => {
		const g = ctx.gi[i], y = y0 - rowOf.get(g)! * dy + (ctx.u[i][1] - 0.5) * dy * 0.5;
		if (!side[i]) { res.anchor.set([(ctx.u[i][0] - 0.5) * 0.08, y, -3], i * 3); res.spread[i] = 0; return; } // older: tucked away behind
		const len = cnt[g][side[i] > 0 ? 1 : 0] / most * W;
		res.anchor.set([side[i] * (0.08 + ctx.u[i][0] * len), y, 0], i * 3);
		res.spread[i] = dy * 0.06;
	});
	order.forEach((g, r) => {
		const d = cnt[g][1] - cnt[g][0];
		res.labels.push({ text: `${ctx.groups[g].name} ${d > 0 ? "+" : ""}${d}`, p: [-W - 0.35, y0 - r * dy, 0], kind: "axis" });
	});
	res.labels.push({ text: "90 days before", p: [-W / 2, y0 + dy * 0.9, 0], kind: "axis" }, { text: "last 90 days", p: [W / 2, y0 + dy * 0.9, 0], kind: "axis" });
	const up = order[0];
	if (up !== undefined) res.stat = `Growing most: ${ctx.groups[up].name}. Older notes are hidden.`;
	return res;
}

// a bump chart: each month, areas ranked by notes written, so you see which one led when
function ranks(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const m0 = monthKey(ctx.tMin), M = Math.max(1, monthKey(ctx.tMax) - m0 + 1), G = ctx.groups.length;
	const cnt = Array.from({ length: M }, () => new Array<number>(G).fill(0));
	const col = ctx.entries.map(e => Math.min(M - 1, Math.max(0, monthKey(e.time) - m0)));
	ctx.entries.forEach((_, i) => cnt[col[i]][ctx.gi[i]]++);
	const rank = cnt.map(c => { const o = c.map((_, g) => g).sort((a, b) => c[b] - c[a]); const r = new Array<number>(G); o.forEach((g, k) => r[g] = k); return r; });
	const W = 6, dx = W / M, x0 = -W / 2, dy = Math.min(0.36, 4.2 / G), y0 = (G - 1) * dy / 2;
	ctx.entries.forEach((_, i) => {
		const m = col[i];
		res.anchor.set([x0 + (m + 0.5) * dx + (ctx.u[i][0] - 0.5) * dx * 0.5, y0 - rank[m][ctx.gi[i]] * dy, 0], i * 3);
		res.spread[i] = Math.min(dx, dy) * 0.12;
	});
	const last = rank[M - 1];
	ctx.groups.forEach((g, k) => res.labels.push({ text: `${last[k] + 1}. ${g.name}`, p: [x0 + W + 0.2, y0 - last[k] * dy, 0], kind: "axis" }));
	const every = Math.max(1, Math.ceil(M / 12));
	for (let c = 0; c < M; c += every) {
		const mk = m0 + c;
		res.labels.push({ text: `${MONTHS[mk % 12]} ${String(Math.floor(mk / 12)).slice(2)}`, p: [x0 + (c + 0.5) * dx, y0 - G * dy, 0], kind: "axis" });
	}
	res.stat = "Areas ranked by notes each month; the latest ranks are on the right.";
	return res;
}

// a square block of dots per group, laid out in rows like a contact sheet
function grid(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, cols = Math.ceil(Math.sqrt(G * 1.6)), rows = Math.ceil(G / cols);
	const cw = 6 / cols, ch = Math.min(cw, 4.2 / rows), most = Math.max(1, ...ctx.groups.map(g => g.count));
	const seen = ctx.groups.map(() => 0);
	const order = ctx.entries.map((_, i) => i).sort((a, b) => ctx.entries[a].time - ctx.entries[b].time);
	for (const i of order) {
		const g = ctx.gi[i], n = ctx.groups[g].count, side = Math.ceil(Math.sqrt(n)), k = seen[g]++;
		const size = Math.min(cw, ch) * 0.78 * Math.sqrt(n / most) + 0.05, step = size / side;
		const cx = -3 + (g % cols + 0.5) * cw, cy = (rows / 2 - Math.floor(g / cols) - 0.5) * ch;
		res.anchor.set([cx - size / 2 + (k % side + 0.5) * step, cy + size / 2 - (Math.floor(k / side) + 0.5) * step, 0], i * 3);
		res.spread[i] = step * 0.3;
	}
	ctx.groups.forEach((g, k) => res.labels.push({ text: `${g.name} ${g.count}`, p: [-3 + (k % cols + 0.5) * cw, (rows / 2 - Math.floor(k / cols)) * ch - 0.06, 0], kind: "group" }));
	return res;
}

// each note travels a curve from its month (left) to its group (right), so you see which months fed which groups
function flow(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const m0 = monthKey(ctx.tMin), M = Math.max(1, monthKey(ctx.tMax) - m0 + 1), G = ctx.groups.length;
	const H = 4, xL = -2.6, xR = 2.6;
	const yM = (m: number) => H / 2 - (m + 0.5) * H / M, yG = (g: number) => H / 2 - (g + 0.5) * H / G;
	ctx.entries.forEach((e, i) => {
		const m = Math.min(M - 1, Math.max(0, monthKey(e.time) - m0)), g = ctx.gi[i], t = ctx.u[i][0];
		const s = t * t * (3 - 2 * t); // ease, so the bands bend like a sankey
		res.anchor.set([xL + (xR - xL) * t, yM(m) + (yG(g) - yM(m)) * s + (ctx.u[i][1] - 0.5) * 0.04, 0], i * 3);
		res.spread[i] = 0.012;
	});
	const every = Math.max(1, Math.ceil(M / 14));
	for (let m = 0; m < M; m += every) { const mk = m0 + m; res.labels.push({ text: `${MONTHS[mk % 12]} ${String(Math.floor(mk / 12)).slice(2)}`, p: [xL - 0.2, yM(m), 0], kind: "axis" }); }
	ctx.groups.forEach((g, k) => res.labels.push({ text: `${g.name} ${g.count}`, p: [xR + 0.2, yG(k), 0], kind: "axis" }));
	res.stat = "Each note runs from the month it was written to the group it belongs to.";
	return res;
}

// a bar per group: tagged notes on the left, untagged on the right, so you can check what still needs sorting
function check(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, dy = Math.min(0.34, 4 / G), y0 = (G - 1) * dy / 2, W = 5, x0 = -W / 2 + 0.8;
	const most = Math.max(1, ...ctx.groups.map(g => g.count)), tagged = ctx.groups.map(() => 0), seen = ctx.groups.map(() => [0, 0]);
	ctx.entries.forEach((_, i) => { if (ctx.tagged?.[i]) tagged[ctx.gi[i]]++; });
	ctx.entries.forEach((_, i) => {
		const g = ctx.gi[i], on = ctx.tagged?.[i] ? 0 : 1, k = seen[g][on]++;
		const x = on === 0 ? k : tagged[g] + k;
		res.anchor.set([x0 + (x + 0.5) / most * W, y0 - g * dy + (ctx.u[i][1] - 0.5) * dy * 0.5, on ? -0.4 : 0], i * 3);
		res.spread[i] = dy * 0.05;
	});
	ctx.groups.forEach((g, k) => res.labels.push({ text: `${g.name} · ${Math.round(tagged[k] / Math.max(1, g.count) * 100)}% tagged`, p: [x0 - 0.15, y0 - k * dy, 0], kind: "axis" }));
	const all = tagged.reduce((a, b) => a + b, 0);
	res.stat = `${Math.round(all / Math.max(1, ctx.entries.length) * 100)}% of everything shown has a tag; the dim end of each bar still needs one.`;
	return res;
}

// a column per group, as tall as it is big, its notes stacked oldest at the bottom
function columns(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const G = ctx.groups.length, W = 6, dx = W / G, bw = dx * 0.6, most = Math.max(1, ...ctx.groups.map(g => g.count));
	const cols = Math.max(1, Math.floor(bw / 0.05)), seen = ctx.groups.map(() => 0);
	const order = ctx.entries.map((_, i) => i).sort((a, b) => ctx.entries[a].time - ctx.entries[b].time);
	const H = 3.6, yb = -1.8;
	for (const i of order) {
		const g = ctx.gi[i], k = seen[g]++;
		res.anchor.set([-W / 2 + g * dx + (dx - bw) / 2 + ((k % cols) + 0.5) * bw / cols, yb + Math.floor(k / cols) / Math.ceil(most / cols) * H, 0], i * 3);
		res.spread[i] = bw / cols * 0.3;
	}
	ctx.groups.forEach((g, k) => {
		res.labels.push({ text: g.name, p: [-W / 2 + (k + 0.5) * dx, yb - 0.12, 0], kind: "axis" });
		res.labels.push({ text: String(g.count), p: [-W / 2 + (k + 0.5) * dx, yb + g.count / most * H + 0.1, 0], kind: "axis" });
	});
	return res;
}

// four quarters: old against new across, few links against many up, so the busy hubs and the forgotten notes stand out
function quad(ctx: Ctx): LayoutResult {
	const res = result(ctx.entries.length, true);
	const d = ctx.deg ?? ctx.entries.map(e => e.links.length), top = Math.log1p(Math.max(1, ...d));
	ctx.entries.forEach((e, i) => {
		res.anchor.set([-2.6 + tNorm(ctx, e.time) * 5.2, -1.8 + Math.log1p(d[i]) / top * 3.6 + (ctx.u[i][1] - 0.5) * 0.08, 0], i * 3);
		res.spread[i] = 0.02;
	});
	res.labels.push(
		{ text: "old and linked", p: [-1.6, 1.95, 0], kind: "axis" }, { text: "new and linked", p: [1.6, 1.95, 0], kind: "axis" },
		{ text: "old and alone", p: [-1.6, -1.95, 0], kind: "axis" }, { text: "new and alone", p: [1.6, -1.95, 0], kind: "axis" });
	res.stat = "Across: older to newer. Up: more links.";
	return res;
}

// ---------- the table builder ----------
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function axisKeys(ctx: Ctx, a: Axis): { key: (i: number) => number; names: string[] } {
	// "… added" axes use when the file was created instead of the note's own date
	if (a.endsWith("Added")) {
		const T = (i: number) => ctx.entries[i].added ?? ctx.entries[i].time;
		const ts = ctx.entries.map((_, i) => T(i)), lo = Math.min(...ts), hi = Math.max(...ts);
		const sub: Ctx = { ...ctx, tMin: lo, tMax: hi, entries: ctx.entries.map(e => ({ ...e, time: e.added ?? e.time })) };
		if (a === "dayAdded") { const D0 = Math.floor(lo / 864e5), N = Math.min(400, Math.floor(hi / 864e5) - D0 + 1); return { key: i => Math.min(N - 1, Math.max(0, Math.floor(T(i) / 864e5) - D0)), names: Array.from({ length: N }, (_, k) => new Date((D0 + k) * 864e5).toLocaleDateString(undefined, { month: "short", day: "numeric" })) }; }
		return axisKeys(sub, a === "weekAdded" ? "week" : a === "monthAdded" ? "month" : "year");
	}
	const d = (i: number) => new Date(ctx.entries[i].time);
	if (a === "group") return { key: i => ctx.gi[i], names: ctx.groups.map(g => g.name) };
	if (a === "hour") return { key: i => d(i).getHours(), names: Array.from({ length: 24 }, (_, h) => `${h}:00`) };
	if (a === "weekday") return { key: i => d(i).getDay(), names: WEEKDAYS };
	if (a === "monthOfYear") return { key: i => d(i).getMonth(), names: MONTHS };
	if (a === "year") { const y0 = new Date(ctx.tMin).getFullYear(), y1 = new Date(ctx.tMax).getFullYear(); return { key: i => Math.min(y1, Math.max(y0, d(i).getFullYear())) - y0, names: Array.from({ length: y1 - y0 + 1 }, (_, k) => String(y0 + k)) }; }
	if (a === "month") { const m0 = monthKey(ctx.tMin), M = Math.max(1, monthKey(ctx.tMax) - m0 + 1); return { key: i => Math.min(M - 1, Math.max(0, monthKey(ctx.entries[i].time) - m0)), names: Array.from({ length: M }, (_, k) => `${MONTHS[(m0 + k) % 12]} ${String(Math.floor((m0 + k) / 12)).slice(2)}`) }; }
	if (a === "week") { const W0 = Math.floor(ctx.tMin / 6048e5), N = Math.max(1, Math.floor(ctx.tMax / 6048e5) - W0 + 1); return { key: i => Math.min(N - 1, Math.max(0, Math.floor(ctx.entries[i].time / 6048e5) - W0)), names: Array.from({ length: N }, (_, k) => new Date((W0 + k) * 6048e5).toLocaleDateString(undefined, { month: "short", day: "numeric" })) }; }
	return { key: () => 0, names: [""] };
}
function table(ctx: Ctx): LayoutResult {
	const spec = ctx.table ?? { across: "month", down: "group", filter: "", form: "grid", smooth: 3 };
	const res = result(ctx.entries.length, true);
	const A = axisKeys(ctx, spec.across), D = axisKeys(ctx, spec.down), nx = A.names.length, ny = D.names.length;
	const W = 6, H = 4, dx = W / nx, dy = H / ny, x0 = -W / 2, y0 = H / 2;
	const keep = (i: number) => !spec.filter || ctx.groups[ctx.gi[i]].name === spec.filter;
	const cnt = Array.from({ length: nx }, () => new Array<number>(ny).fill(0));
	ctx.entries.forEach((_, i) => { if (keep(i)) cnt[A.key(i)][D.key(i)]++; });
	const most = Math.max(1, ...cnt.flat()), seen = cnt.map(c => c.map(() => 0));
	const rowTot = D.names.map((_, y) => cnt.reduce((n, c) => n + c[y], 0)), colTot = cnt.map(c => c.reduce((a, b) => a + b, 0));
	const mostCol = Math.max(1, ...colTot);
	// waves: a smoothed line per row across the columns
	const sm = Math.max(0, spec.smooth), wave = D.names.map((_, y) => A.names.map((__, x) => {
		let s = 0, w = 0;
		for (let k = Math.max(0, x - 3 * sm); k <= Math.min(nx - 1, x + 3 * sm); k++) { const g = sm ? Math.exp(-((k - x) ** 2) / (2 * sm * sm)) : k === x ? 1 : 0; s += g * cnt[k][y]; w += g; }
		return w ? s / w : 0;
	}));
	const mostWave = Math.max(1e-6, ...wave.flat());
	ctx.entries.forEach((_, i) => {
		if (!keep(i)) { res.anchor.set([0, 0, -6], i * 3); res.spread[i] = 0; return; } // filtered out: tucked far behind
		const x = A.key(i), y = D.key(i), n = cnt[x][y], k = seen[x][y]++;
		const cx = x0 + (x + 0.5) * dx, cy = y0 - (y + 0.5) * dy;
		const u = ctx.u[i];
		let p: [number, number];
		if (spec.form === "bars") { // stacked bars across, one colour band per row
			const below = cnt[x].slice(0, y).reduce((a, b) => a + b, 0);
			p = [cx + (u[0] - 0.5) * dx * 0.6, -H / 2 + (below + k + 0.5) / mostCol * H];
		} else if (spec.form === "heat") { // the cell filled evenly, brighter where there is more
			const side = Math.ceil(Math.sqrt(n));
			p = [cx - dx * 0.45 + ((k % side) + 0.5) / side * dx * 0.9, cy + dy * 0.45 - (Math.floor(k / side) + 0.5) / side * dy * 0.9];
		} else if (spec.form === "ribbon") { // each row a band, as thick as its share of that column
			const th = n / most * dy * 0.95;
			p = [cx + (u[0] - 0.5) * dx * 0.95, cy + (u[1] - 0.5) * th];
		} else if (spec.form === "waves") { // each row a wave: its smoothed count over the columns
			const h = wave[y][x] / mostWave * dy * 1.8;
			p = [cx + (u[0] - 0.5) * dx, cy - dy * 0.45 + u[1] * h];
		} else { // grid and bubbles: a sunflower in the cell, bubbles sized by count
			const R = Math.min(dx, dy) * 0.46 * (spec.form === "bubbles" ? Math.sqrt(n / most) : 1);
			const r = R * Math.sqrt((k + 0.5) / n), a = k * GOLDEN;
			p = [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
		}
		res.anchor.set([p[0], p[1], 0], i * 3);
		res.spread[i] = Math.min(dx, dy) * 0.04;
	});
	const everyX = Math.max(1, Math.ceil(nx / 14)), everyY = Math.max(1, Math.ceil(ny / 16));
	A.names.forEach((n, x) => { if (x % everyX === 0 && n) res.labels.push({ text: n, p: [x0 + (x + 0.5) * dx, -H / 2 - 0.12, 0], kind: "axis" }); });
	D.names.forEach((n, y) => { if (y % everyY === 0 && n && spec.form !== "bars") res.labels.push({ text: `${n} ${rowTot[y]}`, p: [x0 - 0.15, y0 - (y + 0.5) * dy, 0], kind: "axis" }); });
	// waves get a scale: what a full-height wave means
	if (spec.form === "waves") res.labels.push({ text: `scale: full height = ${Math.round(mostWave * 10) / 10} per ${AXES.find(a => a[0] === spec.across)?.[1].toLowerCase() ?? "column"}`, p: [x0 + W / 2, y0 + 0.25, 0], kind: "axis" });
	res.stat = `${spec.form[0].toUpperCase()}${spec.form.slice(1)} of ${AXES.find(a => a[0] === spec.down)?.[1]} by ${AXES.find(a => a[0] === spec.across)?.[1]}${spec.filter ? `, only ${spec.filter}` : ""}.`;
	return res;
}

export const LAYOUTS: Record<string, (ctx: Ctx) => LayoutResult> = {
	galaxy, spheres, clusters, shells, wheel, ribbon, lifelines, stream, waves, bars, blocks, radial, year, share, folders, calendar, clock, chord, returns, balance, ranks, grid, flow, check, columns, quad, table,
};
