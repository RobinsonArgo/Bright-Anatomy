import { ItemView, Keymap, Notice, WorkspaceLeaf, TFile } from "obsidian";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type BrainiacPlugin from "./main";
import { FORMS, LAYOUTS, Ctx, Label } from "./layouts";
import { Entry, collectNotes, collectChats, tfidfVectors, ollamaVectors, layout, parseAreas } from "./data";
import { regionByName, outlinePoints, bodyPoints, rng, Vec3, Region, cortexPool, Snapper, partitionPool, TREE, nervePoint, nerveBack, rootT, ribPoint, bodySite, BODY_LEVELS, cordPoint, VERTEBRAE, BACKBONE, vertebraCenter, vertebraPoint, vertT, spinePoint, BRIDGE, bridgeCenter, bridgePoint } from "./shape";

export const VIEW_TYPE = "bright-anatomy-view";

// background colour themes, as in mindcorpus
const THEMES: Record<string, number> = { Original: 0x000000, Pine: 0x0a1810, Plum: 0x170c1c, Embers: 0x1a0b08, Ice: 0x06111f, Synthwave: 0x170a29, Aurora: 0x04161a, Classic: 0x0d0d10 };

const PALETTES: Record<string, string[]> = {
	Default: [],
	Lava: ["#3a0606", "#9e1b0f", "#e2401c", "#ff8a3d", "#ffd27a"],
	Ocean: ["#06264a", "#0f5c99", "#1fa3c9", "#6fe0e6", "#d8fbff"],
	Forest: ["#0b2d14", "#1d6b33", "#4fae4a", "#a6dc63", "#eaf7b0"],
	Aurora: ["#3b1c7a", "#6c3fd1", "#2fb5c9", "#4fe39a", "#e8ff8a"],
	Mono: ["#5a5f6b", "#8a909c", "#b9bec8", "#e2e5ea", "#ffffff"],
	Sunset: ["#3d0f4f", "#9c2a6b", "#e5585a", "#f99c4a", "#ffe08a"],
	Serum: ["#1b4d3e", "#2fa37c", "#7fe3b8", "#d6ffe9", "#ffffff"],
	Plasma: ["#0d0887", "#6a00a8", "#b12a90", "#e16462", "#fca636"],
	Steel: ["#2b3440", "#4d5b6c", "#7d8ea3", "#b4c3d4", "#e8eef5"],
	Chalk: ["#cfd2d8", "#e0d9cc", "#e9e4f2", "#d7e8e2", "#ffffff"],
	Ember: ["#2a0a05", "#6e1a08", "#c2410c", "#f97316", "#fde68a"],
};

// big folders get the big cortical lobes; the rest share the nerve tree
const EXTRA_REGIONS = ["cerebellum", "brainstem"];

const VERT = `
uniform float uMix, uTime, uSize, uPix, uFocus, uGrow;
attribute vec3 posA, posB, color;
// growth from the spine outward: how far a point is from the brainstem and spinal cord, so the body builds
// itself from the spine out and the brain fills in last, as uGrow runs from 0 to 1 when the view opens
float growAt(vec3 q) { return length(vec3(q.x, max(q.y + 0.15, 0.0) * 1.2, q.z + 0.25)) / 1.7; }
attribute float birth, size, sel;
varying vec3 vC; varying float vA;
void main() {
	vec3 p = mix(posA, posB, uMix);
	float age = uTime - birth;
	vA = age < 0.0 ? 0.0 : smoothstep(0.0, 0.015, age);
	vA *= mix(1.0, 0.08 + 0.92 * sel, uFocus);
	vA *= mix(smoothstep(uGrow + 0.06, uGrow - 0.02, growAt(posA)), 1.0, uMix);
	vC = color * (1.0 + 2.0 * exp(-age * 80.0));
	vec4 mv = modelViewMatrix * vec4(p, 1.0);
	gl_Position = projectionMatrix * mv;
	gl_PointSize = vA <= 0.0 ? 0.0 : uSize * size * uPix * (1.0 + sel * uFocus * 0.5) / -mv.z;
}`;
const FRAG = `
varying vec3 vC; varying float vA;
void main() {
	float d = length(gl_PointCoord - 0.5);
	float a = exp(-d * d * 18.0) * vA;
	if (a < 0.004) discard;
	gl_FragColor = vec4(vC * a, a);
}`;
// neurons firing: soft flashes on notes and sparks running along the nerves
const FIRE_VERT = `
attribute float aLife; attribute vec3 aColor;
uniform float uPix, uSize;
varying float vLife; varying vec3 vC;
void main() {
	vLife = aLife; vC = aColor;
	vec4 mv = modelViewMatrix * vec4(position, 1.0);
	gl_Position = projectionMatrix * mv;
	gl_PointSize = aLife <= 0.0 ? 0.0 : uSize * (0.35 + aLife) * uPix / -mv.z;
}`;
const FIRE_FRAG = `
varying float vLife; varying vec3 vC;
void main() {
	float d = length(gl_PointCoord - 0.5);
	float a = exp(-d * d * 14.0) * vLife;
	if (a < 0.01) discard;
	vec3 c = mix(vC, vec3(1.0, 0.97, 0.9), 0.55 * vLife);
	gl_FragColor = vec4(c * a, a);
}`;

const DUST_VERT = `
uniform float uMix, uPix, uSize, uGrow;
// growth from the spine outward: how far a point is from the brainstem and spinal cord, so the body builds
// itself from the spine out and the brain fills in last, as uGrow runs from 0 to 1 when the view opens
float growAt(vec3 q) { return length(vec3(q.x, max(q.y + 0.15, 0.0) * 1.2, q.z + 0.25)) / 1.7; }
void main() {
	vec4 mv = modelViewMatrix * vec4(position, 1.0);
	gl_Position = projectionMatrix * mv;
	// never smaller than about a pixel and a half, so the shape still reads with small dots and links off
	gl_PointSize = (1.0 - uMix) * max(1.6 * uPix, 6.0 * uSize * uPix / -mv.z) * step(growAt(position), uGrow + 0.04);
}`;
const DUST_FRAG = `
uniform float uMix, uAlpha; uniform vec3 uColor;
void main() {
	float d = length(gl_PointCoord - 0.5);
	float a = exp(-d * d * 18.0) * uAlpha * (1.0 - uMix);
	if (a < 0.003) discard;
	gl_FragColor = vec4(uColor * a, a);
}`;
const LINE_VERT = `
uniform float uMix, uTime;
attribute vec3 posA, posB; attribute float birth;
varying float vA;
void main() {
	vA = uTime >= birth ? 1.0 : 0.0;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(mix(posA, posB, uMix), 1.0);
}`;
const LINE_FRAG = `
varying float vA; uniform vec3 uColor; uniform float uBright;
void main() { if (vA < 0.5) discard; gl_FragColor = vec4(uColor * uBright, uBright); }`;

interface Group { name: string; count: number; dots: number; color: THREE.Color }

export class BrainView extends ItemView {
	plugin: BrainiacPlugin;
	private renderer?: THREE.WebGLRenderer;
	private composer?: EffectComposer;
	private bloom?: UnrealBloomPass;
	private scene = new THREE.Scene();
	private camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
	private controls?: OrbitControls;
	private world = new THREE.Group();
	private points?: THREE.Points;
	private dust?: THREE.Points;
	private body?: THREE.Points;
	private bodyMat?: THREE.ShaderMaterial;
	private lines?: THREE.LineSegments;
	private nerves?: THREE.LineSegments;
	private actTimer = 0;
	private deg = new Map<string, number>();
	private site: ({ kind: "spine"; v: number } | { kind: "bridge"; s: number } | { kind: "branch"; n: number; s: number } | { kind: "rib"; i: number; side: number; s: number } | { kind: "brain" | "other" })[] = [];
	private menuPanel!: HTMLElement;
	private nerveOf = new Map<number, [number, number][]>();
	private nerveHi?: THREE.LineSegments;
	private nervePos: number[] = [];
	private blendReady = false;
	// firing: each link's nerve segments, the links of each note, and the live flashes and sparks
	private linkSegs: { a: number; b: number; i: number; j: number }[] = [];
	private linksOf = new Map<number, number[]>();
	private fire?: THREE.Points;
	private flashes: { e: number; life: number }[] = [];
	private sparks: { l: number; fwd: boolean; t: number; speed: number; hops: number }[] = [];
	private fireOdds?: { n: number; notes: number[]; cum: number[]; total: number };
	private stars?: THREE.Points;
	private scanBtn!: HTMLElement;
	private bigMonth!: HTMLElement;
	private scan!: HTMLElement;
	private preview = new Map<string, string>();
	private pointMat?: THREE.ShaderMaterial;
	private dustMat?: THREE.ShaderMaterial;
	private lineMat?: THREE.ShaderMaterial;
	private raf = 0;
	private ro?: ResizeObserver;

	private entries: Entry[] = [];
	private groups: Group[] = [];
	private primaryIdx: number[] = []; // point index of each entry's primary particle
	private ownerOf: Int32Array = new Int32Array(0); // point -> entry
	private partDim = 1;
	private partOf: Int16Array = new Int16Array(0); // point -> paragraph/message index, -1 = the note itself
	private births: number[] = [];
	private linkEnds: number[] = []; // point index for each line vertex
	private tMin = 0;
	private tMax = 1;

	private mix = 0;
	private targetMix = 0;
	private time = 1;
	private playing = false;
	private dirty = 0;
	private down?: { x: number; y: number };
	private hover = -1;
	private targetCenter = new THREE.Vector3(0, -1, 0);
	private zoomTo: number | null = null;

	// dom
	private host!: HTMLElement;
	private statusEl!: HTMLElement;
	private tip!: HTMLElement;
	private labelLayer!: HTMLElement;
	private legend!: HTMLElement;
	private slider!: HTMLInputElement;
	private dateEl!: HTMLElement;
	private playBtn!: HTMLElement;
	private spinBtn!: HTMLElement;
	private spinCheck?: HTMLInputElement;
	private searchEl!: HTMLInputElement;
	private focusGroup: string | null = null;
	private focusMonth: number | null = null;
	private form = "anatomy";
	private anatomyPos?: Float32Array;
	private anatomyLabels: Label[] = [];
	private pointRand?: Float32Array;
	private uE: Vec3[] = [];
	private gE: Vec3[] = [];
	private gIdx: number[] = [];
	private rawBirth: number[] = [];
	private formLabels: { l: Label; el: HTMLElement }[] = [];
	private flat = false;
	private aimFront = false;
	private dustAmt = 1;
	private minimap?: HTMLCanvasElement;
	private grow = 0; // 0 when the body is rebuilt, then rises to 1: it grows out from the spine
	private trail?: THREE.Line;
	private statEl!: HTMLElement;
	private hubPanel!: HTMLElement;
	private tlPanel!: HTMLElement;
	private formBtns = new Map<string, HTMLElement>();
	private countText = "";

	constructor(leaf: WorkspaceLeaf, plugin: BrainiacPlugin) {
		super(leaf);
		this.plugin = plugin;
	}
	getViewType() { return VIEW_TYPE; }
	getDisplayText() { return "Brainiac"; }
	getIcon() { return "brain"; }

	async onOpen() {
		const root = this.contentEl;
		root.empty();
		root.addClass("mb-root");
		this.host = root.createDiv("mb-canvas");
		this.labelLayer = root.createDiv("mb-labels");
		this.tip = root.createDiv("mb-tip");
		this.bigMonth = root.createDiv("mb-bigmonth");

		const top = root.createDiv("mb-top");
		this.searchEl = top.createEl("input", { type: "search", placeholder: "Search your brain…", cls: "mb-search" });
		this.searchEl.addEventListener("input", () => { this.focusGroup = null; this.focusMonth = null; this.renderLegend(); this.drawTrail(); this.renderHub(); this.applyFocus(); });
		this.statusEl = top.createDiv("mb-status");
		this.statEl = top.createDiv("mb-stat");
		const btnRow = top.createDiv("mb-top-btns");
		this.scanBtn = btnRow.createEl("button", { text: "Brain scan", cls: "mb-tl-btn" });
		this.scanBtn.onclick = () => {
			const st = this.plugin.settings;
			st.showScan = !st.showScan; void this.plugin.saveSettings();
			if (st.showScan) this.menuPanel?.removeClass("is-open");
			this.renderScan();
		};
		const tlBtn = btnRow.createEl("button", { text: "When you wrote", cls: "mb-tl-btn" });
		tlBtn.onclick = () => { this.tlPanel.toggleClass("is-open", !this.tlPanel.hasClass("is-open")); this.renderTimeline(); };
		this.tlPanel = root.createDiv("mb-side mb-side-wrote");
		this.hubPanel = root.createDiv("mb-side mb-side-right");

		this.buildPanel(root);

		const bottom = root.createDiv("mb-bottom");
		const tl = bottom.createDiv("mb-timeline");
		this.playBtn = tl.createEl("button", { text: "▶", cls: "mb-play" });
		this.playBtn.onclick = () => this.togglePlay();
		this.spinBtn = tl.createEl("button", { cls: "mb-play" });
		this.spinBtn.onclick = () => { const st = this.plugin.settings; st.rotate = !st.rotate; void this.plugin.saveSettings(); this.syncSpin(); };
		this.syncSpin();
		this.slider = tl.createEl("input", { type: "range", cls: "mb-slider" });
		this.slider.min = "0"; this.slider.max = "1000"; this.slider.value = "1000";
		this.slider.oninput = () => { this.playing = false; this.playBtn.setText("▶"); this.setTime(+this.slider.value / 1000); };
		this.dateEl = tl.createDiv("mb-date");
		// the left column: areas on top (scrolls if long), then the minimap, then recent changes, never overlapping
		const col = root.createDiv("mb-leftcol");
		this.legend = col.createDiv("mb-areas");
		this.minimap = col.createEl("canvas", { cls: "mb-minimap" });
		this.activity = col.createDiv("mb-activity");
		this.scan = root.createDiv("mb-scan");

		this.initThree();
		this.applyTheme();
		this.registerEvent(this.app.vault.on("create", () => this.markDirty()));
		// "/" jumps to search; 1–9 switch forms
		this.registerDomEvent(this.containerEl, "keydown", (ev: KeyboardEvent) => {
			const tag = (ev.target as HTMLElement).tagName;
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || ev.metaKey || ev.ctrlKey || ev.altKey) return;
			if (ev.key === "/") { ev.preventDefault(); this.searchEl.focus(); return; }
			const n = Number(ev.key);
			if (n >= 1 && n <= 9 && FORMS[n - 1]) { this.plugin.settings.layout = FORMS[n - 1].id; void this.plugin.saveSettings(); this.applyForm(FORMS[n - 1].id); }
		});
		this.registerEvent(this.app.vault.on("modify", () => { window.clearTimeout(this.actTimer); this.actTimer = window.setTimeout(() => this.renderActivity(), 1500); }));
		this.registerEvent(this.app.vault.on("delete", () => this.markDirty()));
		this.registerEvent(this.app.vault.on("rename", () => this.markDirty()));

		this.app.workspace.onLayoutReady(() => void this.build(false));
	}

	async onClose() {
		window.cancelAnimationFrame(this.raf);
		this.ro?.disconnect();
		this.controls?.dispose();
		this.disposeScene();
		this.composer?.dispose();
		this.renderer?.dispose();
		this.renderer?.forceContextLoss();
		this.renderer?.domElement.remove();
	}

	// ---------- ui ----------
	private buildPanel(root: HTMLElement) {
		const s = this.plugin.settings;
		const toggle = root.createEl("button", { text: "☰", cls: "mb-panel-toggle" });
		const panel = root.createDiv("mb-panel");
		this.menuPanel = panel;
		toggle.onclick = () => {
			panel.toggleClass("is-open", !panel.hasClass("is-open"));
			if (panel.hasClass("is-open") && this.plugin.settings.showScan) { this.plugin.settings.showScan = false; void this.plugin.saveSettings(); this.renderScan(); }
		};

		const section = (t: string) => panel.createDiv({ text: t, cls: "mb-sec" });
		const row = (label: string) => { const r = panel.createDiv("mb-row"); r.createSpan({ text: label }); return r; };
		const check = (label: string, get: () => boolean, set: (v: boolean) => void) => {
			const r = row(label);
			const c = r.createEl("input", { type: "checkbox" });
			c.checked = get();
			c.onchange = () => { set(c.checked); void this.plugin.saveSettings(); };
		};
		const range = (label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void) => {
			const r = row(label);
			const c = r.createEl("input", { type: "range" });
			c.min = String(min); c.max = String(max); c.step = String(step); c.value = String(get());
			c.oninput = () => { set(+c.value); void this.plugin.saveSettings(); };
		};

		section("FORM");
		const grid = panel.createDiv("mb-forms");
		for (const f of FORMS) {
			const btn = grid.createEl("button", { text: f.name, cls: "mb-seg" });
			btn.setAttr("title", f.hint);
			if (s.layout === f.id) btn.addClass("is-on");
			btn.onclick = () => { s.layout = f.id; void this.plugin.saveSettings(); this.applyForm(f.id); };
			this.formBtns.set(f.id, btn);
		}
		const bf = row("Blend into").createEl("select");
		for (const f of FORMS) if (f.id !== "anatomy") bf.createEl("option", { text: f.name, value: f.id });
		bf.value = s.blendForm;
		bf.onchange = () => { s.blendForm = bf.value; void this.plugin.saveSettings(); this.blendReady = false; };
		range("Arrangement", 0, 1, 0.01, () => 0, v => this.blend(v));
		const ord = row("Order").createEl("select");
		ord.createEl("option", { text: "Oldest first", value: "old" });
		ord.createEl("option", { text: "Newest first", value: "new" });
		ord.value = s.newestFirst ? "new" : "old";
		ord.onchange = () => { s.newestFirst = ord.value === "new"; void this.plugin.saveSettings(); this.applyBirths(); };

		section("GROUPS");
		const cb = row("Clusters by").createEl("select");
		cb.createEl("option", { text: "Area of life", value: "area" });
		cb.createEl("option", { text: "Folder", value: "folder" });
		cb.createEl("option", { text: "What it is", value: "type" });
		cb.createEl("option", { text: "Month", value: "month" });
		cb.value = s.groupBy;
		cb.onchange = () => { s.groupBy = cb.value as "area" | "folder" | "type" | "month"; this.focusGroup = null; void this.plugin.saveSettings(); void this.build(false); };

		section("SHOW");
		check("Body", () => s.showBody, v => { s.showBody = v; if (this.body) this.body.visible = v; });
		check("Notes", () => true, v => { if (this.points) this.points.visible = v; });
		check("Labels", () => s.showLabels, v => { s.showLabels = v; this.labelLayer.toggleClass("is-hidden", !v); });
		const ns = row("Connections look like").createEl("select");
		ns.createEl("option", { text: "Nerves", value: "nerves" });
		ns.createEl("option", { text: "Body outline", value: "outline" });
		ns.value = s.nerveStyle;
		ns.onchange = () => { s.nerveStyle = ns.value as "nerves" | "outline"; void this.plugin.saveSettings(); void this.build(false); };
		const lc = row("Link colours").createEl("select");
		lc.createEl("option", { text: "Area colours", value: "area" });
		lc.createEl("option", { text: "Blood (arteries to veins)", value: "blood" });
		lc.createEl("option", { text: "Nerves (gold)", value: "nerve" });
		lc.value = s.linkColors;
		lc.onchange = () => { s.linkColors = lc.value as "area" | "blood" | "nerve"; void this.plugin.saveSettings(); void this.build(false); };

		section("CAMERA");
		const fr = row("Framing").createEl("select");
		fr.createEl("option", { text: "Whole body", value: "body" });
		fr.createEl("option", { text: "Upper body", value: "upper" });
		fr.createEl("option", { text: "Brain", value: "brain" });
		fr.value = s.framing;
		fr.onchange = () => { s.framing = fr.value as "body" | "upper" | "brain"; void this.plugin.saveSettings(); this.reframe(); };
		range("Field of view", 20, 80, 1, () => s.fov, v => { s.fov = v; this.camera.fov = v; this.camera.updateProjectionMatrix(); this.reframe(); });
		check("Recent changes", () => s.showActivity, v => { s.showActivity = v; this.renderActivity(); });

		section("APPEARANCE");
		const th = row("Colour theme").createEl("select");
		for (const k of Object.keys(THEMES)) th.createEl("option", { text: k, value: k });
		th.value = s.theme;
		th.onchange = () => { s.theme = th.value; void this.plugin.saveSettings(); this.applyTheme(); };
		const pal = row("Data colours").createEl("select");
		for (const k of Object.keys(PALETTES)) pal.createEl("option", { text: k, value: k });
		pal.value = s.palette;
		pal.onchange = () => { s.palette = pal.value; void this.plugin.saveSettings(); this.recolor(); };
		range("Point size", 0.3, 5, 0.05, () => s.pointSize, v => { s.pointSize = v; if (this.pointMat) this.pointMat.uniforms.uSize.value = v * 22; if (this.dustMat) this.dustMat.uniforms.uSize.value = v; if (this.bodyMat) this.bodyMat.uniforms.uSize.value = v * 1.15; });
		const cm = row("Colour mode").createEl("select");
		for (const [t, v] of [["Areas", "areas"], ["Spectrum", "spectrum"], ["Quiet", "quiet"]]) cm.createEl("option", { text: t, value: v });
		cm.value = s.colorMode;
		cm.onchange = () => { s.colorMode = cm.value as "areas" | "spectrum" | "quiet"; void this.plugin.saveSettings(); this.recolor(); };
		check("Counts on labels", () => s.showCounts, v => { s.showCounts = v; this.reframe(); });
		const sw = row("Body glow").createDiv("mb-swatches");
		for (const c of ["#b9e6ff", "#ffffff", "#ffd98a", "#ff8fb1", "#a78bfa", "#5eead4", "#86efac", "#fda4af"]) {
			const b = sw.createEl("button", { cls: "mb-swatch" });
			b.setCssProps({ "--sw": c });
			if (c === s.bodyColor) b.addClass("is-on");
			b.onclick = () => { s.bodyColor = c; void this.plugin.saveSettings(); (this.bodyMat?.uniforms.uColor.value as THREE.Color | undefined)?.set(c); sw.findAll(".mb-swatch").forEach(x => x.toggleClass("is-on", x === b)); };
		}
		range("Dot brightness", 0.3, 2, 0.05, () => s.dotBrightness, v => { s.dotBrightness = v; this.recolor(); });
		range("Dot saturation", 0, 1.6, 0.05, () => s.dotSaturation, v => { s.dotSaturation = v; this.recolor(); });
		check("Links", () => s.links, v => { s.links = v; this.syncNerves(); });
		range("Link brightness", 0.005, 0.6, 0.005, () => s.nerveBrightness, v => {
			s.nerveBrightness = v;
			if (this.nerves) (this.nerves.material as THREE.LineBasicMaterial).opacity = v;
			if (this.lineMat) this.lineMat.uniforms.uBright.value = Math.min(0.5, v * 1.6);
		});
		check("Neurons firing", () => s.firing, v => { s.firing = v; });
		range("Firing speed", 0.2, 3, 0.1, () => s.firingRate, v => { s.firingRate = v; });
		check("Starfield", () => s.starfield, v => { s.starfield = v; });
		check("Glow", () => s.bloom, v => { s.bloom = v; });
		check("Brain outline", () => s.outline, v => { s.outline = v; if (this.dust) this.dust.visible = v; });

		section("MOTION");
		check("Turning", () => s.rotate, v => { s.rotate = v; this.syncSpin(); });
		this.spinCheck = panel.findAll("input[type=checkbox]").pop() as HTMLInputElement;
		range("Speed", 0.1, 4, 0.1, () => s.rotateSpeed, v => { s.rotateSpeed = v; });

		section("DATA");
		check("Claude Code and Codex chats", () => s.includeChats, v => { s.includeChats = v; void this.build(false); });
		const eng = row("Similarity").createEl("select");
		eng.createEl("option", { text: "Words (built-in)", value: "tfidf" });
		eng.createEl("option", { text: "Ollama embeddings", value: "ollama" });
		eng.value = s.engine;
		eng.onchange = () => { s.engine = eng.value as "tfidf" | "ollama"; void this.plugin.saveSettings(); void this.build(true); };
		const rb = panel.createEl("button", { text: "Rebuild layout", cls: "mb-rebuild" });
		rb.onclick = () => void this.build(true);
	}

	private syncSpin() {
		const on = this.plugin.settings.rotate;
		this.spinBtn.setText(on ? "⟳ Spinning" : "⟳ Still");
		this.spinBtn.toggleClass("is-on", on);
		this.spinBtn.setAttr("aria-label", on ? "Stop spinning" : "Start spinning");
		if (this.spinCheck) this.spinCheck.checked = on;
	}

	private status(t: string) { this.statusEl.setText(t); }

	private markDirty() {
		this.dirty++;
		this.statusEl.empty();
		const a = this.statusEl.createEl("a", { text: `${this.dirty} change${this.dirty > 1 ? "s" : ""}, refresh to show` });
		a.onclick = () => void this.build(false);
	}

	// ---------- three ----------
	private initThree() {
		const r = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
		r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
		r.setClearColor(THEMES[this.plugin.settings.theme] ?? 0, 1);
		this.host.appendChild(r.domElement);
		this.renderer = r;
		this.scene.add(this.world);
		{
			const r = rng(99), N = 1800, sp = new Float32Array(N * 3);
			for (let i = 0; i < N; i++) {
				const u = r() * 2 - 1, a = r() * Math.PI * 2, d = 18 + r() * 22, q = Math.sqrt(1 - u * u);
				sp.set([Math.cos(a) * q * d, u * d, Math.sin(a) * q * d], i * 3);
			}
			const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.Float32BufferAttribute(sp, 3));
			this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xbcd4ff, size: 0.07, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false }));
			this.scene.add(this.stars);
		}
		this.camera.fov = this.plugin.settings.fov; this.camera.updateProjectionMatrix();
		this.camera.position.set(0, 0.3, 6.2);
		const c = new OrbitControls(this.camera, r.domElement);
		c.enableDamping = true;
		c.dampingFactor = 0.08;
		c.minDistance = 0.8;
		c.maxDistance = 20;
		c.target.copy(this.targetCenter);
		this.controls = c;

		this.composer = new EffectComposer(r);
		this.composer.addPass(new RenderPass(this.scene, this.camera));
		this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.35, 0.12);
		this.composer.addPass(this.bloom);

		r.domElement.addEventListener("webglcontextlost", e => e.preventDefault());
		r.domElement.addEventListener("pointerdown", e => { this.down = { x: e.clientX, y: e.clientY }; });
		r.domElement.addEventListener("pointerup", e => { void this.onClick(e); this.down = undefined; });
		r.domElement.addEventListener("pointermove", e => this.onMove(e));
		r.domElement.addEventListener("pointerleave", () => { this.hover = -1; this.tip.removeClass("is-on"); });

		this.ro = new ResizeObserver(() => this.resize());
		this.ro.observe(this.host);
		this.resize();
		const loop = () => { this.raf = window.requestAnimationFrame(loop); this.frame(); };
		loop();
	}

	private resize() {
		if (!this.renderer) return;
		const w = this.host.clientWidth, h = this.host.clientHeight;
		if (!w || !h) return;
		this.renderer.setSize(w, h, false);
		this.composer?.setSize(w, h);
		this.bloom?.resolution.set(w / 2, h / 2);
		this.camera.aspect = w / h;
		this.camera.updateProjectionMatrix();
		const pix = h * this.renderer.getPixelRatio() / 900;
		if (this.pointMat) this.pointMat.uniforms.uPix.value = pix;
		if (this.dustMat) this.dustMat.uniforms.uPix.value = pix;
		if (this.bodyMat) this.bodyMat.uniforms.uPix.value = pix;
	}

	private frame() {
		if (!this.renderer || !this.host.isShown() || document.hidden) return;
		const s = this.plugin.settings;
		if (this.flat) {
			const r = this.world.rotation.y, goal = Math.round(r / (Math.PI * 2)) * Math.PI * 2;
			this.world.rotation.y += (goal - r) * 0.08;
		} else if (s.rotate && !this.down && this.hover < 0) this.world.rotation.y += 0.0018 * s.rotateSpeed;
		this.dustAmt += ((this.form === "anatomy" ? 1 : 0) - this.dustAmt) * 0.08;
		if (this.dustMat) this.dustMat.uniforms.uMix.value = 1 - this.dustAmt;
		if (this.bodyMat) this.bodyMat.uniforms.uMix.value = 1 - this.dustAmt;
		if (this.grow < 1.2) {
			this.grow = Math.min(1.2, this.grow + 0.009);
			for (const m of [this.pointMat, this.dustMat, this.bodyMat]) if (m) m.uniforms.uGrow.value = this.grow;
		}
		this.mix += (this.targetMix - this.mix) * 0.07;
		if (Math.abs(this.targetMix - this.mix) < 0.001) this.mix = this.targetMix;
		if (this.playing) {
			this.setTime(Math.min(1, this.time + 0.0022));
			this.slider.value = String(Math.round(this.time * 1000));
			if (this.time >= 1) this.togglePlay();
		}
		for (const m of [this.pointMat, this.lineMat]) if (m) m.uniforms.uMix.value = this.mix;
		this.updateFiring();
		if (this.stars) { this.stars.visible = s.starfield; this.stars.rotation.y += 0.00015; }
		this.controls!.target.lerp(this.targetCenter, 0.06);
		if (this.aimFront && this.zoomTo !== null) {
			// swing the camera to look straight at a flat chart
			const goal = this.controls!.target.clone().add(new THREE.Vector3(0, 0, this.zoomTo));
			this.camera.position.lerp(goal, 0.08);
			if (this.camera.position.distanceTo(goal) < 0.01) { this.aimFront = false; this.zoomTo = null; }
		} else
		if (this.zoomTo !== null) {
			const off = this.camera.position.clone().sub(this.controls!.target);
			const d = off.length();
			const nd = d + (this.zoomTo - d) * 0.06;
			this.camera.position.copy(this.controls!.target).add(off.setLength(nd));
			if (Math.abs(this.zoomTo - nd) < 0.01) this.zoomTo = null;
		}
		this.controls!.update();
		this.updateLabels();
		this.syncClear(s.bloom);
		if (s.bloom) this.composer!.render(); else this.renderer.render(this.scene, this.camera);
	}

	// ---------- data -> geometry ----------
	private async build(recompute: boolean) {
		this.dirty = 0;
		const s = this.plugin.settings;
		this.status("Reading vault…");
		let entries = await collectNotes(this.app, s);
		if (s.includeChats) {
			this.status("Reading Claude Code and Codex history…");
			await sleep(20);
			try { entries = entries.concat(collectChats()); } catch (e) { console.error("brainiac chats", e); }
		}
		if (!entries.length) { this.status("No notes found"); return; }

		const cache = this.plugin.layoutCache;
		const engineChanged = cache.engine !== s.engine;
		const missing = entries.filter(e => !cache.u[e.id]);
		cache.g = cache.g ?? {};
		// positions are ranked inside each group, so if many notes changed group (new areas), lay everything out again
		const moved = cache.grp ? entries.filter(e => cache.u[e.id] && cache.grp![e.id] !== e.group).length : entries.length;
		if (recompute || engineChanged || Object.keys(cache.u).length === 0 || Object.keys(cache.g).length === 0 || missing.length > entries.length * 0.25 || moved > entries.length * 0.1) {
			let vecs: number[][];
			if (s.engine === "ollama") {
				try {
					vecs = await ollamaVectors(entries, s.ollamaModel, f => this.status(`Embedding with Ollama… ${Math.round(f * 100)}%`));
				} catch {
					new Notice("Brainiac: Ollama not reachable, using built-in word similarity");
					vecs = tfidfVectors(entries);
				}
			} else {
				this.status("Comparing notes…");
				await sleep(10);
				vecs = tfidfVectors(entries);
			}
			const { u, g } = await layout(vecs, entries, f => this.status(`Arranging the brain… ${Math.round(f * 100)}%`));
			cache.u = {};
			cache.g = {};
			cache.grp = {};
			entries.forEach((e, i) => { cache.u[e.id] = u[i]; cache.g![e.id] = g[i]; cache.grp![e.id] = e.group; });
			cache.engine = s.engine;
			await this.plugin.saveSettings();
		}
		// notes added since the last layout get a stable spot in their folder's region
		for (const e of entries) {
			const r = rng(hashCode(e.id));
			if (!cache.u[e.id]) cache.u[e.id] = [r(), r(), r()];
			if (!cache.g[e.id]) cache.g[e.id] = [(r() - 0.5) * 3, (r() - 0.5) * 3, (r() - 0.5) * 3];
		}

		this.entries = entries;
		this.grow = 0; // a freshly loaded vault grows from the spine out
		this.makeGeometry();
		const nNotes = entries.filter(e => e.kind === "note").length;
		const nChats = entries.length - nNotes;
		this.countText = `${nNotes.toLocaleString()} notes${nChats ? ` · ${nChats} chats` : ""} · ${(this.ownerOf.length - entries.length).toLocaleString()} paragraphs/messages`;
		this.status(this.countText);
	}

	private disposeScene() {
		for (const o of [this.points, this.dust, this.body, this.lines, this.nerves, this.nerveHi, this.fire]) {
			if (!o) continue;
			this.world.remove(o);
			o.geometry.dispose();
			(o.material as THREE.Material).dispose();
		}
		this.points = this.dust = this.body = this.lines = this.nerves = this.nerveHi = this.fire = undefined;
		this.bodyMat = undefined;
	}

	private makeGeometry() {
		this.disposeScene();
		const s = this.plugin.settings;
		const cache = this.plugin.layoutCache.u;
		const entries = this.entries;

		// groups sorted by size
		const counts = new Map<string, number>();
		for (const e of entries) counts.set(e.group, (counts.get(e.group) ?? 0) + 1);
		const AR = parseAreas(s.areas);
		const rank = (n: string) => { const i = AR.order.indexOf(n); return i < 0 ? 99 : i; };
		const names = [...counts.keys()].sort((a, b) =>
			s.groupBy === "area" ? rank(a) - rank(b) || counts.get(b)! - counts.get(a)! : counts.get(b)! - counts.get(a)!);
		const dotCount = new Map<string, number>();
		for (const e of entries) dotCount.set(e.group, (dotCount.get(e.group) ?? 0) + e.parts.length + 1);
		this.groups = names.map(n => ({ name: n, count: counts.get(n)!, dots: dotCount.get(n)!, color: new THREE.Color() }));
		const gIndex = new Map(names.map((n, i) => [n, i]));

		// anatomy: folders split the cortex in proportion to their dots, then cerebellum/brainstem,
		// the rest share the nerve tree in slices
		type Slot = { snap?: Snapper; region?: Region; slice: number; of: number; lo?: number; hi?: number };
		const assign = new Map<string, Slot>();
		const folders = names.filter(n => n !== "AI chats");
		// dots per group decide how much brain each one gets
		const dots = new Map<string, number>();
		for (const e of entries) dots.set(e.group, (dots.get(e.group) ?? 0) + e.parts.length + 1);
		const totalDots = folders.reduce((n, f) => n + dots.get(f)!, 0);
		// cortex: every folder with at least 0.4% of the dots; the rest go below
		// grouped by area of life: the "doing" areas live in the body, each in its own band; the thinking ones in the brain
		// the backbone areas' most-connected notes are the vertebrae; the rest of their notes, like fill areas, spread over
		// every nerve in the body instead of taking nerves of their own
		const bodyGroups = s.groupBy === "area" ? folders.filter(f => AR.body.includes(f)) : [];
		const spineGroups = s.groupBy === "area" ? folders.filter(f => AR.spine.includes(f)) : [];
		const fillGroups = s.groupBy === "area" ? folders.filter(f => AR.fill.includes(f)) : [];
		[...spineGroups, ...fillGroups].forEach(f => assign.set(f, { region: regionByName("branches"), slice: 0, of: 1 }));
		const placed = (f: string) => bodyGroups.includes(f) || spineGroups.includes(f) || fillGroups.includes(f);
		const cortexGroups = folders.filter((f, i) => !placed(f) && i < 10 && dots.get(f)! >= totalDots * 0.004);
		const rest = folders.filter(f => !cortexGroups.includes(f) && !placed(f));
		// each body area gets whole levels (at least one) from the top down, ribs first, then the roots below, in proportion to its notes
		bodyGroups.sort((a, b) => AR.body.indexOf(a) - AR.body.indexOf(b));
		const bodyDots = bodyGroups.reduce((n, f) => n + dots.get(f)!, 0);
		let nerveAt = 0;
		bodyGroups.forEach((f, j) => {
			const left = bodyGroups.length - j - 1;
			const n = j === bodyGroups.length - 1 ? BODY_LEVELS - nerveAt : Math.max(1, Math.min(BODY_LEVELS - nerveAt - left, Math.round(BODY_LEVELS * dots.get(f)! / bodyDots)));
			assign.set(f, { region: regionByName("branches"), slice: 0, of: 1, lo: nerveAt / BODY_LEVELS, hi: (nerveAt + n) / BODY_LEVELS - 0.001 });
			nerveAt += n;
		});

		// the spine: each area's core notes (the ones most linked to), in area order from the top; lists and indexes, which mostly
		// point out to other notes, don't count
		const spineRank = new Map<string, number>();
		const spineSize = new Map<string, number>();
		// the next most-connected notes are the bridge (corpus callosum) from the brain to the spine: the biggest nearest the spine
		const bridgeAt = new Map<string, number>();
		this.deg = new Map();
		if (s.groupBy === "area") {
			const deg = this.deg, back = new Map<string, number>();
			const resolved = this.app.metadataCache.resolvedLinks;
			for (const src in resolved) for (const dst in resolved[src]) {
				if (dst === src) continue;
				back.set(dst, (back.get(dst) ?? 0) + 1);
				deg.set(dst, (deg.get(dst) ?? 0) + 1);
				deg.set(src, (deg.get(src) ?? 0) + 1);
			}
			const core = entries.filter(e => e.kind === "note" && (deg.get(e.id) ?? 0) >= 6 && deg.get(e.id)! <= 3 * (back.get(e.id) ?? 0))
				.sort((a, b) => (deg.get(b.id) ?? 0) - (deg.get(a.id) ?? 0));
			const byArea = names.map(n => core.filter(e => e.group === n).sort((a, b) => (back.get(b.id) ?? 0) - (back.get(a.id) ?? 0)));
			// areas take turns until the 24 vertebrae are filled; with spine areas, the vertebrae are only their
			// BACKBONE most-connected notes (core notes first), in area order from the top, spread over the whole spine
			const seats = byArea.map(() => 0);
			for (let left = spineGroups.length ? 0 : VERTEBRAE, k = 0; left > 0 && byArea.some(l => l.length > k); k++)
				byArea.forEach((l, i) => { if (left > 0 && l.length > k) { seats[i]++; left--; } });
			const backbone = entries.filter(e => e.kind === "note" && spineGroups.includes(e.group))
				.sort((a, b) => Number(core.includes(b)) - Number(core.includes(a)) || (deg.get(b.id) ?? 0) - (deg.get(a.id) ?? 0))
				.slice(0, BACKBONE)
				.sort((a, b) => AR.spine.indexOf(a.group) - AR.spine.indexOf(b.group) || (deg.get(b.id) ?? 0) - (deg.get(a.id) ?? 0));
			const spine = spineGroups.length ? backbone : byArea.flatMap((l, i) => l.slice(0, seats[i]));
			const bridge = core.filter(e => !spine.includes(e) && !spineGroups.includes(e.group)).slice(0, BRIDGE);
			const top = deg.get(core[0]?.id ?? "") ?? 1;
			spine.forEach((e, i) => spineRank.set(e.id, Math.round((i + 0.5) * VERTEBRAE / spine.length - 0.5)));
			bridge.forEach((e, i) => bridgeAt.set(e.id, 1 - (i + 0.5) / bridge.length));
			[...spine, ...bridge].forEach(e => {
				spineSize.set(e.id, 1.2 + 1.6 * Math.sqrt((deg.get(e.id) ?? 0) / top));
			});
		}
		const cortexDots = cortexGroups.reduce((n, f) => n + dots.get(f)!, 0);
		const pool = cortexPool(Math.round(cortexDots * 1.25) + 2000);
		const parts = partitionPool(pool.pts, cortexGroups.map(f => dots.get(f)!));
		cortexGroups.forEach((f, i) => assign.set(f, { snap: new Snapper(pool.pts, parts[i]), slice: 0, of: 1 }));
		const extras = EXTRA_REGIONS.filter(r => !(s.includeChats && r === "brainstem"));
		const shared: string[] = [];
		rest.forEach((f, i) => {
			if (i < extras.length) assign.set(f, { region: regionByName(extras[i]), slice: 0, of: 1 });
			else shared.push(f);
		});
		shared.forEach((n, j) => assign.set(n, { region: regionByName("nerves"), slice: j, of: shared.length }));
		if (counts.has("AI chats")) assign.set("AI chats", { region: regionByName("spine"), slice: 0, of: 1 });

		// chats run down the spine in time order
		const chatRank = new Map<string, number>();
		const chats = entries.filter(e => e.kind === "chat").sort((a, b) => a.time - b.time);
		chats.forEach((e, i) => chatRank.set(e.id, (i + 0.5) / chats.length));

		// time normalization, ignore silly early ctimes
		const times = entries.map(e => e.time).filter(t => t > Date.UTC(2015, 0, 1)).sort((a, b) => a - b);
		this.tMin = times[Math.floor(times.length * 0.01)] ?? 0;
		this.tMax = times[times.length - 1] ?? 1;
		const span = Math.max(1, this.tMax - this.tMin);


		const posA: number[] = [], birth: number[] = [], size: number[] = [], owner: number[] = [], part: number[] = [], rand: number[] = [];
		this.primaryIdx = [];
		this.uE = []; this.gE = []; this.gIdx = []; this.site = [];

		entries.forEach((e, ei) => {
			const gi = gIndex.get(e.group)!;
			const a = assign.get(e.group)!;
			const base = cache[e.id] as Vec3;
			this.uE.push(base); this.gE.push(this.plugin.layoutCache.g![e.id] as Vec3); this.gIdx.push(gi);
			let u: Vec3 = [base[0], base[1], base[2]];
			if (e.kind === "chat") u = [base[0], chatRank.get(e.id)!, base[2]];
			if (a.hi !== undefined) u = [u[0], a.lo! + u[1] * (a.hi - a.lo!), u[2]];
			else if (a.of > 1) u = [u[0], (a.slice + u[1]) / a.of, u[2]];
			const onSpine = spineRank.get(e.id);
			const onBridge = bridgeAt.get(e.id);
			if (onSpine !== undefined) this.site[ei] = { kind: "spine", v: onSpine };
			else if (onBridge !== undefined) this.site[ei] = { kind: "bridge", s: onBridge };
			else if (a.region?.name === "branches") this.site[ei] = bodySite(u);
			else this.site[ei] = { kind: a.snap ? "brain" : "other" };
			const site = this.site[ei];
			// the body is thin, so its dots are drawn bigger to fill it out, shrinking toward the thin tips of the roots;
			// with spine areas the vertebrae are bigger still
			const grow = site.kind === "branch" ? 1.6 * [1, 0.85, 0.7, 0.6][TREE[site.n].depth] : site.kind === "rib" ? 1.4 : site.kind === "spine" && spineGroups.length ? 1.8 : 1;
			const r = rng(hashCode(e.id));
			const b = Math.min(1, Math.max(0, (e.time - this.tMin) / span));
			const sats = e.parts.length;
			let anchor: Vec3 = [0, 0, 0];
			for (let k = 0; k <= sats; k++) {
				const j = k === 0 ? 0 : 0.035;
				const uk: Vec3 = [clamp01(u[0] + (r() - 0.5) * j), clamp01(u[1] + (r() - 0.5) * j), clamp01(u[2] + (r() - 0.5) * j)];
				let pa: Vec3;
				if (onSpine !== undefined) {
					// this note is a vertebra: its own dot at the bone's centre, its paragraphs fill the bone; with spine areas
					// half of them fill the cord around it, so the cord reads as one thick bright line
					pa = k === 0 ? vertebraCenter(onSpine) : spineGroups.length && k % 2 ? cordPoint(vertT(onSpine) + gauss(r) * 0.018, r) : vertebraPoint(onSpine, r);
				} else if (onBridge !== undefined) {
					// this note is a slice of the bridge: its paragraphs reach across to both hemispheres
					pa = k === 0 ? bridgeCenter(onBridge) : bridgePoint(onBridge, r);
				} else if (site.kind === "rib") {
					// a stretch of its rib: the paragraphs line up along the bone on both sides of the note
					const q = ribPoint(site.i, k === 0 ? site.s : Math.min(1, Math.max(0, site.s + gauss(r) * 0.05)), site.side);
					pa = k === 0 ? q : [q[0] + gauss(r) * 0.008, q[1] + gauss(r) * 0.008, q[2] + gauss(r) * 0.008];
				} else if (site.kind === "branch") {
					// a stretch of its nerve: the paragraphs line up along the nerve on both sides of the note
					const q = nervePoint(site.n, k === 0 ? site.s : site.s + gauss(r) * 0.07 / TREE[site.n].len);
					pa = k === 0 ? q : [q[0] + gauss(r) * 0.01, q[1] + gauss(r) * 0.01, q[2] + gauss(r) * 0.01];
				} else if (a.snap) {
					if (k === 0) anchor = a.snap.at(u);
					const t = k === 0 ? anchor : [anchor[0] + gauss(r) * 0.035, anchor[1] + gauss(r) * 0.035, anchor[2] + gauss(r) * 0.035] as Vec3;
					pa = a.snap.take(t[0], t[1], t[2]);
					if (k === 0) anchor = pa;
				} else pa = a.region!.sample(uk, r);
				if (k === 0) this.primaryIdx.push(owner.length);
				posA.push(...pa);
				// random offset inside a unit ball: where this dot sits around its note in other forms
				let ox = 0, oy = 0, oz = 0;
				if (k > 0) do { ox = r() * 2 - 1; oy = r() * 2 - 1; oz = r() * 2 - 1; } while (ox * ox + oy * oy + oz * oz > 1);
				rand.push(ox, oy, oz);
				birth.push(b + (k === 0 ? 0 : r() * 0.004));
				size.push((k === 0 ? (spineSize.get(e.id) ?? 1.0) : 0.2 + r() * 0.12) * grow);
				owner.push(ei);
				part.push(k - 1);
			}
		});
		this.ownerOf = Int32Array.from(owner);
		this.partOf = Int16Array.from(part);
		this.partDim = Math.min(1, Math.max(0.1, 12000 / Math.max(1, part.length)));
		if (this.bloom) this.bloom.strength = part.length > 50000 ? 0.45 : 0.6;
		this.rawBirth = birth;
		this.births = birth.slice();
		this.anatomyPos = Float32Array.from(posA);
		// floating area labels with counts: brain areas just outside their patch, body areas beside their nerves, spine areas beside the cord
		this.anatomyLabels = this.groups.map((g, gi2): Label | null => {
			let x = 0, y = 0, z = 0, n = 0, xr = 0, nr = 0;
			entries.forEach((e, ei) => {
				if (this.gIdx[ei] !== gi2 || this.site[ei]?.kind === "spine" || this.site[ei]?.kind === "bridge") return;
				const p = this.primaryIdx[ei];
				x += posA[p * 3]; y += posA[p * 3 + 1]; z += posA[p * 3 + 2]; n++;
				if (posA[p * 3] > 0) { xr = Math.max(xr, posA[p * 3]); nr++; }
			});
			if (!n) return null;
			x /= n; y /= n; z /= n;
			const inBody = y < -0.6;
			const p: Vec3 = AR.spine.includes(g.name) && s.groupBy === "area" ? [-0.3, y, z] : inBody ? [xr + 0.12, y, z] : [x * 1.35, 0.12 + (y - 0.12) * 1.3, z * 1.35];
			return { text: `${g.name} ${g.count}`, p, kind: "group" };
		}).filter((l): l is Label => l !== null);
		// keep labels from piling up: brain areas in a column on each side, body areas in a column on the right
		const column = (ls: Label[], x: number, gap: number) => {
			ls.sort((a, b) => b.p[1] - a.p[1]);
			let prev = Infinity;
			for (const l of ls) { const y = Math.min(l.p[1], prev - gap); l.p = [x, y, 0]; prev = y; }
		};
		const brainL = this.anatomyLabels.filter(l => l.p[1] >= -0.6), bodyL = this.anatomyLabels.filter(l => l.p[1] < -0.6);
		column(brainL.filter(l => l.p[0] < 0), -1.15, 0.17);
		column(brainL.filter(l => l.p[0] >= 0), 1.15, 0.17);
		column(bodyL.filter(l => l.p[0] >= 0), 1.7, 0.2);
		column(bodyL.filter(l => l.p[0] < 0), -1.7, 0.2);
		this.pointRand = Float32Array.from(rand);

		const n = owner.length;
		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.Float32BufferAttribute(posA, 3));
		geo.setAttribute("posA", new THREE.Float32BufferAttribute(posA, 3));
		geo.setAttribute("posB", new THREE.Float32BufferAttribute(posA, 3));
		geo.setAttribute("birth", new THREE.Float32BufferAttribute(birth, 1));
		geo.setAttribute("size", new THREE.Float32BufferAttribute(size, 1));
		geo.setAttribute("sel", new THREE.Float32BufferAttribute(new Float32Array(n), 1));
		geo.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
		this.pointMat = new THREE.ShaderMaterial({
			vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
			uniforms: { uMix: { value: this.mix }, uTime: { value: this.time + 0.001 }, uSize: { value: s.pointSize * 22 }, uPix: { value: 1 }, uFocus: { value: 0 }, uGrow: { value: this.grow } },
		});
		this.points = new THREE.Points(geo, this.pointMat);
		this.points.frustumCulled = false;
		this.world.add(this.points);

		// outline dust
		const dgeo = new THREE.BufferGeometry();
		dgeo.setAttribute("position", new THREE.BufferAttribute(outlinePoints(20000), 3));
		this.dustMat = new THREE.ShaderMaterial({
			vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
			uniforms: { uMix: { value: this.mix }, uPix: { value: 1 }, uSize: { value: s.pointSize }, uAlpha: { value: 0.6 }, uGrow: { value: this.grow }, uColor: { value: new THREE.Color(0xb4c4e6) } },
		});
		this.dust = new THREE.Points(dgeo, this.dustMat);
		this.dust.frustumCulled = false;
		this.dust.visible = s.outline;
		this.world.add(this.dust);

		// the body: a glowing tree of nerve roots around the spine (anatomy form)
		const bgeo = new THREE.BufferGeometry();
		bgeo.setAttribute("position", new THREE.BufferAttribute(bodyPoints(40000), 3));
		this.bodyMat = new THREE.ShaderMaterial({
			vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
			uniforms: { uMix: { value: this.mix }, uPix: { value: 1 }, uSize: { value: s.pointSize * 1.15 }, uAlpha: { value: 0.5 }, uGrow: { value: this.grow }, uColor: { value: new THREE.Color(s.bodyColor) } },
		});
		this.body = new THREE.Points(bgeo, this.bodyMat);
		this.body.frustumCulled = false;
		this.body.visible = s.showBody;
		this.world.add(this.body);

		// links between primaries
		const idIndex = new Map(entries.map((e, i) => [e.id, i]));
		const lA: number[] = [], lB: number[] = [], lBirth: number[] = [];
		this.linkEnds = [];
		entries.forEach((e, i) => {
			for (const l of e.links) {
				const j = idIndex.get(l);
				if (j === undefined || j === i) continue;
				for (const k of [i, j]) {
					const p = this.primaryIdx[k];
					this.linkEnds.push(p);
					lA.push(posA[p * 3], posA[p * 3 + 1], posA[p * 3 + 2]);
					lB.push(posA[p * 3], posA[p * 3 + 1], posA[p * 3 + 2]);
				}
				const bb = Math.max(birth[this.primaryIdx[i]], birth[this.primaryIdx[j]]);
				lBirth.push(bb, bb);
			}
		});
		const lgeo = new THREE.BufferGeometry();
		lgeo.setAttribute("position", new THREE.Float32BufferAttribute(lA, 3));
		lgeo.setAttribute("posA", new THREE.Float32BufferAttribute(lA, 3));
		lgeo.setAttribute("posB", new THREE.Float32BufferAttribute(lB, 3));
		lgeo.setAttribute("birth", new THREE.Float32BufferAttribute(lBirth, 1));
		this.lineMat = new THREE.ShaderMaterial({
			vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
			uniforms: { uMix: { value: this.mix }, uTime: { value: this.time + 0.001 }, uColor: { value: new THREE.Color(0xbfd4ff) }, uBright: { value: Math.min(0.5, s.nerveBrightness * 1.6) } },
		});
		this.lines = new THREE.LineSegments(lgeo, this.lineMat);
		this.lines.frustumCulled = false;
		this.lines.visible = s.links && this.form !== "anatomy";
		this.world.add(this.lines);

		this.recolor();

		// connections drawn as nerves: real links that swing out along the body's outline (brain surface, ribcage),
		// so together they fill the silhouette instead of piling up down the middle
		{
			const prim = this.primaryIdx;
			// the outline: for each height, how far out notes reach from the body's axis
			const BINS = 48, yMin = -3.7, yMax = 1.3;
			const reach = new Float32Array(BINS), axisZ = new Float32Array(BINS), nz = new Float32Array(BINS);
			for (const p of prim) {
				const y = posA[p * 3 + 1], bi = Math.max(0, Math.min(BINS - 1, Math.floor((y - yMin) / (yMax - yMin) * BINS)));
				axisZ[bi] += posA[p * 3 + 2]; nz[bi]++;
			}
			for (let i = 0; i < BINS; i++) axisZ[i] = nz[i] ? axisZ[i] / nz[i] : -0.3;
			for (const p of prim) {
				const y = posA[p * 3 + 1], bi = Math.max(0, Math.min(BINS - 1, Math.floor((y - yMin) / (yMax - yMin) * BINS)));
				reach[bi] = Math.max(reach[bi], Math.hypot(posA[p * 3], (posA[p * 3 + 2] - axisZ[bi]) * 1.4));
			}
			// smooth the outline so curves don't kink
			const sm = reach.map((_, i) => { let t = 0, n = 0; for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < BINS && reach[j] > 0) { t += reach[j]; n++; } } return n ? t / n : 0.3; });
			const binOf = (y: number) => Math.max(0, Math.min(BINS - 1, Math.floor((y - yMin) / (yMax - yMin) * BINS)));
			// push a point out to the outline at its height, in direction (dx, dz) around the axis
			const toSkin = (p: number[], dx: number, dz: number, f: number) => {
				const bi = binOf(p[1]), len = Math.hypot(dx, dz) || 1;
				return [dx / len * sm[bi] * f, p[1], axisZ[bi] + dz / len * sm[bi] * f / 1.4];
			};
			const nP: number[] = [], nC: number[] = [];
			const seen = new Set<string>();
			const SEG = 14;
			// nervous system: a note's nerve runs back along its branch, or leaves from its stretch of cord or its vertebra,
			// or down from the brain through the bridge; it runs the spinal cord and branches out at the other end
			const alongBridge = (s0: number, s1: number, ox: number) => {
				const n = Math.max(2, Math.round(Math.abs(s1 - s0) / 0.1)), o: number[][] = [];
				for (let k = 1; k < n; k++) { const c = bridgeCenter(s0 + (s1 - s0) * k / n); o.push([c[0] + ox, c[1], c[2]]); }
				return o;
			};
			// where a brain or bridge note's nerve meets the bridge (a brain note's: the part of the arch at its depth)
			const bridgeS = (i: number, p: number[]) => {
				const st = this.site[i];
				return st.kind === "bridge" ? st.s : st.kind === "brain" ? 0.2 + 0.3 * clamp01((0.4 - p[2]) / 0.8) : -1;
			};
			const out = (i: number, p: number[], rr: () => number): { pts: number[][]; t: number } => {
				const st = this.site[i];
				if (st.kind === "rib") {
					// along its rib (like the nerves that run under each rib) back to its vertebra
					const pts: number[][] = [p];
					for (let k = 1; k <= 4; k++) { const q = ribPoint(st.i, st.s * (1 - k / 4.4), st.side); pts.push([q[0], q[1] - 0.012, q[2]]); }
					const t = vertT(7 + st.i), c = spinePoint(t);
					pts.push([st.side * 0.05, c[1], c[2] - 0.005]);
					return { pts, t };
				}
				if (st.kind === "branch") {
					// back along its own nerve, through each fork, to where its root leaves the cord
					const back = nerveBack(st.n, st.s), t = rootT(TREE[st.n].root);
					return { pts: [p, ...back.filter((_, k) => k % 2 === 0 || k === back.length - 1)], t };
				}
				if (st.kind === "spine") { const c = spinePoint(vertT(st.v)); return { pts: [p, [0, c[1], c[2]]], t: vertT(st.v) }; }
				if (st.kind === "brain" || st.kind === "bridge") {
					const s0 = bridgeS(i, p);
					return { pts: [p, ...alongBridge(s0, 1, (rr() - 0.5) * 0.06), spinePoint(0.17)], t: 0.17 };
				}
				return { pts: [p], t: -1 };
			};
			const nervePath = (i: number, j: number, p: number[], q: number[], rr: () => number): number[][] | null => {
				const si = this.site[i], sj = this.site[j];
				if (si.kind === "brain" && sj.kind === "brain") return null; // brain-to-brain keeps the surface arc
				const bi = bridgeS(i, p), bj = bridgeS(j, q);
				if (bi >= 0 && bj >= 0) return [p, ...alongBridge(bi, bj, (rr() - 0.5) * 0.06), q]; // meets on the bridge, no trip down the cord
				const A = out(i, p, rr), B = out(j, q, rr);
				if (A.t < 0 || B.t < 0) return null;
				const ox = (rr() - 0.5) * 0.05, oz = (rr() - 0.5) * 0.03;
				const cord: number[][] = [];
				const n = Math.max(2, Math.round(Math.abs(B.t - A.t) / 0.05));
				for (let k = 1; k < n; k++) { const c = spinePoint(A.t + (B.t - A.t) * k / n); cord.push([c[0] + ox, c[1], c[2] + oz]); }
				return [...A.pts, ...cord, ...B.pts.slice().reverse()];
			};
			this.nerveOf = new Map(); this.linkSegs = []; this.linksOf = new Map(); this.flashes = []; this.sparks = []; this.fireOdds = undefined;
			const tmpCurve = new THREE.CatmullRomCurve3();
			const ARTERY = new THREE.Color("#ff3048"), VEIN = new THREE.Color("#3a6dff"), NERVE = new THREE.Color("#ffd98a");
			entries.forEach((e, i) => {
				for (const l of e.links) {
					const j = idIndex.get(l);
					if (j === undefined || j === i) continue;
					const key = i < j ? i + ":" + j : j + ":" + i;
					if (seen.has(key) || seen.size > 7000) continue;
					seen.add(key);
					const pi = prim[i], pj = prim[j];
					const p = [posA[pi * 3], posA[pi * 3 + 1], posA[pi * 3 + 2]], q = [posA[pj * 3], posA[pj * 3 + 1], posA[pj * 3 + 2]];
					const rr = rng(hashCode(key));
					// area colours, or every link as a blood vessel (red artery fading to a blue vein), or a gold nerve
					const ca = s.linkColors === "blood" ? ARTERY : s.linkColors === "nerve" ? NERVE : this.groups[this.gIdx[i]].color;
					const cb = s.linkColors === "blood" ? VEIN : s.linkColors === "nerve" ? NERVE : this.groups[this.gIdx[j]].color;
					const route = s.nerveStyle === "nerves" ? nervePath(i, j, p, q, rr) : null;
					let pts: number[][];
					if (route) {
						tmpCurve.points = route.map(v => new THREE.Vector3(v[0], v[1], v[2]));
						pts = tmpCurve.getPoints(Math.min(48, 6 + route.length * 2)).map(v => [v.x, v.y, v.z]);
					} else {
						// outline style: swing out along the outline of the brain and ribcage
						const side = (v: number[]) => [v[0], v[2] - axisZ[binOf(v[1])]];
						let dp = side(p), dq = side(q);
						if (Math.hypot(dp[0], dp[1]) < 0.12) dp = dq;
						if (Math.hypot(dq[0], dq[1]) < 0.12) dq = dp;
						if (Math.hypot(dp[0], dp[1]) < 0.12) { const an = rr() * Math.PI * 2; dp = dq = [Math.cos(an), Math.sin(an)]; }
						const bb = bridgeS(i, p) >= 0 && bridgeS(j, q) >= 0;
						const f1 = bb ? 0.45 + rr() * 0.35 : 0.7 + rr() * 0.3, f2 = bb ? 0.45 + rr() * 0.35 : 0.7 + rr() * 0.3;
						const m1 = [p[0] + (q[0] - p[0]) / 3, p[1] + (q[1] - p[1]) / 3, 0], m2 = [p[0] + (q[0] - p[0]) * 2 / 3, p[1] + (q[1] - p[1]) * 2 / 3, 0];
						const c1 = toSkin(m1, dp[0] * 0.7 + dq[0] * 0.3, dp[1] * 0.7 + dq[1] * 0.3, f1);
						const c2 = toSkin(m2, dp[0] * 0.3 + dq[0] * 0.7, dp[1] * 0.3 + dq[1] * 0.7, f2);
						pts = [];
						for (let k = 0; k <= SEG; k++) {
							const t = k / SEG, uu = 1 - t;
							pts.push([0, 1, 2].map(d => uu * uu * uu * p[d] + 3 * uu * uu * t * c1[d] + 3 * uu * t * t * c2[d] + t * t * t * q[d]));
						}
					}
					const segStart = nP.length / 6;
					for (const end of [i, j]) { if (!this.nerveOf.has(end)) this.nerveOf.set(end, []); this.nerveOf.get(end)!.push([segStart, segStart + pts.length - 1]); }
					const li = this.linkSegs.push({ a: segStart, b: segStart + pts.length - 1, i, j }) - 1;
					for (const end of [i, j]) { if (!this.linksOf.has(end)) this.linksOf.set(end, []); this.linksOf.get(end)!.push(li); }
					for (let k = 1; k < pts.length; k++) {
						const t0 = (k - 1) / (pts.length - 1), t1 = k / (pts.length - 1);
						nP.push(...pts[k - 1], ...pts[k]);
						nC.push(ca.r + (cb.r - ca.r) * t0, ca.g + (cb.g - ca.g) * t0, ca.b + (cb.b - ca.b) * t0,
							ca.r + (cb.r - ca.r) * t1, ca.g + (cb.g - ca.g) * t1, ca.b + (cb.b - ca.b) * t1);
					}
				}
			});
			const ngeo = new THREE.BufferGeometry();
			ngeo.setAttribute("position", new THREE.Float32BufferAttribute(nP, 3));
			ngeo.setAttribute("color", new THREE.Float32BufferAttribute(nC, 3));
			const nmat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: s.nerveBrightness, depthWrite: false, blending: THREE.AdditiveBlending });
			this.nerves = new THREE.LineSegments(ngeo, nmat);
			this.nervePos = nP;
			this.nerveHi = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xfff3d6, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
			this.nerveHi.frustumCulled = false; this.nerveHi.visible = false;
			this.world.add(this.nerveHi);

			const MAXF = 1600, fgeo = new THREE.BufferGeometry();
			fgeo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(MAXF * 3), 3));
			fgeo.setAttribute("aLife", new THREE.Float32BufferAttribute(new Float32Array(MAXF), 1));
			fgeo.setAttribute("aColor", new THREE.Float32BufferAttribute(new Float32Array(MAXF * 3), 3));
			this.fire = new THREE.Points(fgeo, new THREE.ShaderMaterial({
				vertexShader: FIRE_VERT, fragmentShader: FIRE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
				uniforms: { uPix: { value: this.renderer?.getPixelRatio() ?? 1 }, uSize: { value: 120 } },
			}));
			this.fire.frustumCulled = false;
			this.world.add(this.fire);
			this.nerves.frustumCulled = false;
			this.nerves.visible = false;
			this.world.add(this.nerves);

		}
		this.form = "";
		this.applyForm(s.layout in LAYOUTS || s.layout === "anatomy" ? s.layout : "anatomy", true);
		this.applyBirths();
		this.applyFocus();
		this.setTime(this.time);
		if (this.tlPanel.hasClass("is-open")) this.renderTimeline();
	}

	private recolor() {
		if (!this.points) return;
		const pal = PALETTES[this.plugin.settings.palette] ?? [];
		const n = this.groups.length;
		const byArea = this.plugin.settings.groupBy === "area";
		const areaColors = parseAreas(this.plugin.settings.areas).colors;
		const usePal = this.plugin.settings.palette !== "Default";
		const mode = this.plugin.settings.colorMode;
		this.groups.forEach((g, i) => {
			if (mode === "spectrum") g.color.setHSL(0.66 - 0.66 * (n === 1 ? 0 : i / (n - 1)), 0.85, 0.6);
			else if (mode === "quiet") g.color.setHSL(0.6, 0.08, 0.55 + 0.1 * ((i % 3) / 2));
			else if (byArea && !usePal && areaColors[g.name]) g.color.set(areaColors[g.name]);
			else if (!pal.length) g.color.setHSL((i * 0.618 + 0.02) % 1, 0.75, 0.6);
			else {
				const t = n === 1 ? 0.5 : 0.15 + 0.85 * (i / (n - 1));
				const x = t * (pal.length - 1), k = Math.floor(x);
				g.color.set(pal[k]).lerp(new THREE.Color(pal[Math.min(k + 1, pal.length - 1)]), x - k);
			}
		});
		const st = this.plugin.settings, hsl = { h: 0, s: 0, l: 0 };
		for (const g of this.groups) {
			g.color.getHSL(hsl);
			g.color.setHSL(hsl.h, Math.min(1, hsl.s * st.dotSaturation), hsl.l);
			g.color.multiplyScalar(st.dotBrightness);
		}
		const gi = new Map(this.groups.map((g, i) => [g.name, i]));
		const col = this.points.geometry.getAttribute("color") as THREE.BufferAttribute;
		const tmp = new THREE.Color();
		for (let p = 0; p < this.ownerOf.length; p++) {
			const g = this.groups[gi.get(this.entries[this.ownerOf[p]].group)!];
			const jitter = 0.75 + ((p * 2654435761) % 1000) / 1000 * 0.5;
			tmp.copy(g.color).multiplyScalar(jitter);
			col.setXYZ(p, tmp.r, tmp.g, tmp.b);
		}
		col.needsUpdate = true;
		this.renderLegend();
		this.renderActivity();
		this.renderScan();
	}

	private renderLegend() {
		this.legend.empty();
		const byArea = this.plugin.settings.groupBy === "area";
		this.legend.createDiv({ text: byArea ? "AREAS OF YOUR LIFE" : "BY FOLDER", cls: "mb-legend-title" });
		const wrap = this.legend.createDiv("mb-legend-items");
		for (const g of this.groups) {
			const it = wrap.createDiv("mb-legend-item");
			if (this.focusGroup === g.name) it.addClass("is-on");
			const dot = it.createSpan("mb-dot");
			dot.style.background = `#${g.color.getHexString()}`;
			it.createSpan({ text: g.name });
			it.createSpan({ text: ` ${g.count}`, cls: "mb-count" });
			it.onclick = () => this.focusFolder(this.focusGroup === g.name ? null : g.name);
		}
		this.legend.setAttr("title", "Hover a speck to see the note · Click to open it · Drag to turn · Scroll to zoom");
		if (this.focusGroup || this.searchEl.value) {
			const all = this.legend.createEl("button", { text: "Show everything", cls: "mb-show-all" });
			all.onclick = () => { this.searchEl.value = ""; this.focusFolder(null); };
		}
		if (this.minimap) this.drawMinimap(this.minimap);
	}

	// a small map of the whole body, front on, in area colours (like mindcorpus's corner brain); the focused area stays bright
	private drawMinimap(cv: HTMLCanvasElement) {
		const pos = this.anatomyPos, col = this.points?.geometry.getAttribute("color");
		if (!pos || !col) return;
		const W = 120, H = 150, dpr = window.devicePixelRatio || 1;
		cv.width = W * dpr; cv.height = H * dpr;
		const g = cv.getContext("2d");
		if (!g) return;
		g.scale(dpr, dpr);
		g.globalCompositeOperation = "lighter";
		const sc = 25, cx = W / 2, top = 24, step = Math.max(1, Math.floor(pos.length / 3 / 6000));
		const focus = this.focusGroup ? this.groups.findIndex(x => x.name === this.focusGroup) : -1;
		for (let i = 0; i < pos.length / 3; i += step) {
			const dim = focus >= 0 && this.gIdx[this.ownerOf[i]] !== focus ? 0.12 : 0.7;
			const c = (k: number) => Math.round(Math.min(1, col.getComponent(i, k)) * 255);
			g.fillStyle = `rgba(${c(0)},${c(1)},${c(2)},${dim})`;
			g.fillRect(cx + pos[i * 3] * sc, top - pos[i * 3 + 1] * sc, 1.2, 1.2);
		}
	}

	// ---------- forms ----------
	private ctx(): Ctx {
		return { entries: this.entries, gi: this.gIdx, groups: this.groups, u: this.uE, g: this.gE, tMin: this.tMin, tMax: this.tMax };
	}

	// per-point positions for a form: anatomy is precomputed, the rest scatter
	// each note's dots around the note's anchor
	private formPositions(form: string): { pos: Float32Array; labels: Label[]; flat: boolean; stat?: string } {
		if (form === "anatomy" || !LAYOUTS[form]) return { pos: this.anatomyPos!, labels: this.plugin.settings.showCounts ? this.anatomyLabels : this.anatomyLabels.map(l => ({ ...l, text: l.text.replace(/ \d+$/, "") })), flat: false };
		const res = LAYOUTS[form](this.ctx());
		const n = this.ownerOf.length, pos = new Float32Array(n * 3), rnd = this.pointRand!;
		const zf = res.flat ? 0.15 : 1;
		for (let p = 0; p < n; p++) {
			const e = this.ownerOf[p], sp = res.spread[e];
			pos[p * 3] = res.anchor[e * 3] + rnd[p * 3] * sp;
			pos[p * 3 + 1] = res.anchor[e * 3 + 1] + rnd[p * 3 + 1] * sp;
			pos[p * 3 + 2] = res.anchor[e * 3 + 2] + rnd[p * 3 + 2] * sp * zf;
		}
		return { pos, labels: res.labels, flat: res.flat, stat: res.stat };
	}

	// nerves only make sense on the body, so they show in the anatomy form only
	private syncNerves() {
		const on = this.plugin.settings.links, body = this.form === "anatomy";
		if (this.nerves) this.nerves.visible = on && body;
		if (this.lines) this.lines.visible = on && !body;
		if (this.nerveHi && !(on && body)) this.nerveHi.visible = false;
		void this.plugin.saveSettings();
	}

	// re-aim the camera after a framing or field-of-view change
	private reframe() {
		const f = this.form; this.form = "";
		this.applyForm(f || this.plugin.settings.layout);
	}

	// brain scan: totals, the most-connected notes and a few insights
	private renderScan() {
		if (!this.scan) return;
		this.scan.empty();
		const st = this.plugin.settings;
		this.scan.toggleClass("is-hidden", !st.showScan);
		this.scanBtn?.toggleClass("is-on", st.showScan);
		if (!st.showScan || !this.entries.length) return;
		const notes = this.entries.filter(e => e.kind === "note");
		const resolved = this.app.metadataCache.resolvedLinks;
		const deg = new Map<string, number>();
		let links = 0;
		for (const src in resolved) for (const dst in resolved[src]) {
			if (dst === src) continue;
			links++; deg.set(dst, (deg.get(dst) ?? 0) + 1); deg.set(src, (deg.get(src) ?? 0) + 1);
		}
		this.scan.createDiv({ text: "BRAIN SCAN", cls: "mb-legend-title" });
		const stats = this.scan.createDiv("mb-scan-stats");
		for (const [n, l] of [[notes.length, "notes"], [links, "links"], [(2 * links / Math.max(1, notes.length)).toFixed(1), "avg links"]] as [number | string, string][]) {
			const c = stats.createDiv("mb-scan-stat");
			c.createDiv({ text: String(n), cls: "mb-scan-num" }); c.createDiv({ text: l, cls: "mb-scan-lab" });
		}
		this.scan.createDiv({ text: "MOST CONNECTED", cls: "mb-legend-title mb-scan-sub" });
		notes.slice().sort((a, b) => (deg.get(b.id) ?? 0) - (deg.get(a.id) ?? 0)).slice(0, 5).forEach((e, i) => {
			const it = this.scan.createDiv("mb-act-item");
			it.createSpan({ text: String(i + 1), cls: "mb-scan-rank" });
			it.createSpan({ text: e.title, cls: "mb-act-name" });
			it.createSpan({ text: String(deg.get(e.id) ?? 0), cls: "mb-count" });
			it.onclick = () => void this.app.workspace.openLinkText(e.id, "", false);
		});
		this.scan.createDiv({ text: "LAST 60 DAYS", cls: "mb-legend-title mb-scan-sub" });
		const spark = this.scan.createDiv("mb-spark");
		const day = 86400000, today = Math.floor(Date.now() / day), perDay = new Array<number>(60).fill(0);
		for (const e of notes) { const k = 59 - (today - Math.floor(e.time / day)); if (k >= 0 && k < 60) perDay[k]++; }
		const peak = Math.max(1, ...perDay);
		for (const n of perDay) spark.createDiv("mb-spark-bar").setCssProps({ height: `${Math.max(2, n / peak * 100)}%` });
		this.scan.createDiv({ text: "INSIGHTS", cls: "mb-legend-title mb-scan-sub" });
		const lonely = notes.filter(e => !deg.get(e.id)).length;
		const months = new Map<string, number>();
		for (const e of notes) { const d = new Date(e.time); const k = d.toLocaleDateString(undefined, { year: "numeric", month: "short" }); months.set(k, (months.get(k) ?? 0) + 1); }
		const busiest = [...months.entries()].sort((a, b) => b[1] - a[1])[0];
		const now = new Date(), key = (d: Date) => d.toLocaleDateString(undefined, { year: "numeric", month: "short" });
		const thisM = months.get(key(now)) ?? 0, lastM = months.get(key(new Date(now.getFullYear(), now.getMonth() - 1, 1))) ?? 0;
		const sizes = this.groups.map(g => g.count).sort((a, b) => b - a), all = sizes.reduce((a, b) => a + b, 0) || 1;
		let acc = 0, half = 0; for (const c of sizes) { acc += c; half++; if (acc > all / 2) break; }
		const topG = this.groups.slice().sort((a, b) => b.count - a.count)[0];
		for (const line of [
			topG ? `Most of your thinking goes to ${topG.name} (${Math.round(topG.count / all * 100)}%). Half of everything is in ${half} of ${this.groups.length} areas.` : "",
			lonely ? `${lonely} note${lonely === 1 ? "" : "s"} with no links` : "Every note is connected.",
			busiest ? `Busiest month: ${busiest[0]} · ${busiest[1]} notes` : "",
			`This month: ${thisM} new notes (${thisM >= lastM ? "▲" : "▼"} vs ${lastM} last month)`,
		]) if (line) this.scan.createDiv({ text: line, cls: "mb-scan-line" });
	}

	// newest edits, like a live log: what changed, when, and its area colour
	private activity!: HTMLElement;
	private renderActivity() {
		if (!this.activity) return;
		this.activity.empty();
		this.activity.toggleClass("is-hidden", !this.plugin.settings.showActivity);
		if (!this.plugin.settings.showActivity) return;
		this.activity.createDiv({ text: "RECENT CHANGES", cls: "mb-legend-title" });
		const byId = new Map(this.entries.map(e => [e.id, e]));
		const files = this.app.vault.getMarkdownFiles().sort((a, b) => b.stat.mtime - a.stat.mtime).slice(0, 6);
		for (const f of files) {
			const it = this.activity.createDiv("mb-act-item");
			const g = this.groups.find(x => x.name === byId.get(f.path)?.group);
			const dot = it.createSpan("mb-dot");
			dot.style.background = g ? "#" + g.color.getHexString() : "#888";
			it.createSpan({ text: f.basename, cls: "mb-act-name" });
			const d = new Date(f.stat.mtime), today = new Date().toDateString() === d.toDateString();
			it.createSpan({ text: today ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" }), cls: "mb-count" });
			it.onclick = () => void this.app.workspace.openLinkText(f.path, "", false);
		}
	}

	// slide between the body (0) and another form (1), with every dot travelling between its two places
	private blend(v: number) {
		if (!this.points || !this.anatomyPos) return;
		const A = this.points.geometry.getAttribute("posA") as THREE.BufferAttribute;
		const B = this.points.geometry.getAttribute("posB") as THREE.BufferAttribute;
		if (!this.blendReady) {
			(A.array as Float32Array).set(this.anatomyPos);
			(B.array as Float32Array).set(this.formPositions(this.plugin.settings.blendForm).pos);
			A.needsUpdate = B.needsUpdate = true;
			for (const fl of this.formLabels) fl.el.remove();
			this.formLabels = [];
			this.blendReady = true;
		}
		this.form = v < 0.02 ? "anatomy" : "blend";
		this.syncNerves();
		this.mix = this.targetMix = v;
	}

	private applyForm(form: string, instant = false) {
		if (!this.points || form === this.form) return;
		this.blendReady = false;
		this.form = form;
		this.syncNerves();
		this.formBtns.forEach((b, id) => b.toggleClass("is-on", id === form));
		const { pos, labels, flat, stat } = this.formPositions(form);
		const A = this.points.geometry.getAttribute("posA") as THREE.BufferAttribute;
		const B = this.points.geometry.getAttribute("posB") as THREE.BufferAttribute;
		const a = A.array as Float32Array, b = B.array as Float32Array, t = this.mix;
		// morph from wherever the dots are right now
		for (let i = 0; i < a.length; i++) a[i] = instant ? pos[i] : a[i] + (b[i] - a[i]) * t;
		b.set(pos);
		A.needsUpdate = B.needsUpdate = true;
		if (this.lines) {
			const LA = this.lines.geometry.getAttribute("posA") as THREE.BufferAttribute;
			const LB = this.lines.geometry.getAttribute("posB") as THREE.BufferAttribute;
			const la = LA.array as Float32Array, lb = LB.array as Float32Array;
			const ends = this.linkEnds;
			for (let i = 0; i < ends.length; i++) {
				const p = ends[i];
				for (let k = 0; k < 3; k++) {
					la[i * 3 + k] = instant ? pos[p * 3 + k] : la[i * 3 + k] + (lb[i * 3 + k] - la[i * 3 + k]) * t;
					lb[i * 3 + k] = pos[p * 3 + k];
				}
			}
			LA.needsUpdate = LB.needsUpdate = true;
		}
		this.mix = instant ? 1 : 0;
		this.targetMix = 1;
		this.flat = flat;
		this.statEl.setText(stat ?? "");

		// labels
		for (const fl of this.formLabels) fl.el.remove();
		this.formLabels = labels.map(l => {
			const el = this.labelLayer.createDiv({ text: l.text, cls: `mb-label mb-label-${l.kind}` });
			if (l.kind === "group" && this.groups.some(g => g.name === l.text)) el.onclick = () => this.focusFolder(l.text);
			return { l, el };
		});

		// frame the camera on the new form
		let mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
		for (const p of this.primaryIdx) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[p * 3 + k]); mx[k] = Math.max(mx[k], pos[p * 3 + k]); }
		for (const fl of labels) for (let k = 0; k < 2; k++) { mn[k] = Math.min(mn[k], fl.p[k]); mx[k] = Math.max(mx[k], fl.p[k]); }
		// right-aligned row labels hang off the left edge; leave room for their text
		const longest = Math.max(0, ...labels.filter(l => l.kind === "axis" && l.text.length > 6).map(l => l.text.length));
		if (flat && longest && form !== "folders") mn[0] -= longest * 0.05;
		if (form === "anatomy") {
			const fm = this.plugin.settings.framing;
			if (fm === "brain") { mn = [-1, -0.7, -1]; mx = [1, 0.9, 1]; }
			else if (fm === "upper") { mn = [-1.1, -2.1, -1]; mx = [1.1, 0.9, 1]; }
			else { mn = [-1.5, -4.85, -1]; mx = [1.5, 0.9, 1]; }
		}
		this.targetCenter.set((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2 + (flat ? (mx[1] - mn[1]) * 0.04 : 0), flat ? 0 : (mn[2] + mx[2]) / 2);
		const halfH = (mx[1] - mn[1]) / 2, halfW = (mx[0] - mn[0]) / 2;
		const fit = Math.max(halfH, halfW / Math.max(0.5, this.camera.aspect)) / Math.tan((this.camera.fov / 2) * Math.PI / 180);
		this.zoomTo = Math.min(18, Math.max(2.5, fit * (flat ? 1.32 : 1.25) + (flat ? 0 : (mx[2] - mn[2]) / 2)));
		this.aimFront = flat;
		if (instant) {
			this.controls?.target.copy(this.targetCenter);
			this.camera.position.copy(this.targetCenter).add(new THREE.Vector3(0, flat ? 0 : 0.3, this.zoomTo));
			this.zoomTo = null; this.aimFront = false;
		}
		if (this.focusGroup) this.drawTrail();
	}

	private updateLabels() {
		if (!this.formLabels.length || !this.renderer) return;
		const w = this.host.clientWidth, h = this.host.clientHeight;
		const v = new THREE.Vector3();
		const op = String(Math.max(0, (this.mix - 0.6) / 0.4));
		for (const { l, el } of this.formLabels) {
			v.set(l.p[0], l.p[1], l.p[2]).applyMatrix4(this.world.matrixWorld).project(this.camera);
			const vis = v.z < 1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15;
			el.style.opacity = vis ? op : "0";
			const x = (v.x * 0.5 + 0.5) * w, y = (-v.y * 0.5 + 0.5) * h;
			el.style.transform = l.kind === "axis" && l.text.length > 6 && this.form !== "folders"
				? `translate(${x}px, ${y}px) translate(-100%, -50%)`
				: `translate(${x}px, ${y}px) translate(-50%, ${l.kind === "group" ? "-150%" : "-50%"})`;
		}
	}

	private applyBirths() {
		if (!this.points) return;
		const nf = this.plugin.settings.newestFirst;
		const attr = this.points.geometry.getAttribute("birth") as THREE.BufferAttribute;
		for (let p = 0; p < this.rawBirth.length; p++) {
			const b = nf ? 1 - this.rawBirth[p] : this.rawBirth[p];
			this.births[p] = b;
			attr.setX(p, b);
		}
		attr.needsUpdate = true;
		if (this.lines) {
			const la = this.lines.geometry.getAttribute("birth") as THREE.BufferAttribute;
			for (let i = 0; i < this.linkEnds.length; i += 2) {
				const bb = Math.max(this.births[this.linkEnds[i]], this.births[this.linkEnds[i + 1]]);
				la.setX(i, bb); la.setX(i + 1, bb);
			}
			la.needsUpdate = true;
		}
	}

	private applyTheme() {
		const c = THEMES[this.plugin.settings.theme] ?? 0;
		this.contentEl.style.background = `#${c.toString(16).padStart(6, "0")}`;
		this.clearFor = -1; // re-set on next frame for the current glow mode
	}

	// the glow pipeline sRGB-encodes the background once more, so pre-compensate
	private clearFor = -1;
	private syncClear(bloom: boolean) {
		const key = (bloom ? 1 : 0) + (THEMES[this.plugin.settings.theme] ?? 0) * 2;
		if (key === this.clearFor || !this.renderer) return;
		this.clearFor = key;
		const col = new THREE.Color(THEMES[this.plugin.settings.theme] ?? 0);
		if (bloom) col.convertSRGBToLinear();
		this.renderer.setClearColor(col, 1);
	}

	// ---------- folder hub: trail through its notes in time order + list ----------
	private focusFolder(name: string | null) {
		this.focusGroup = name;
		this.focusMonth = null;
		this.searchEl.value = "";
		this.applyFocus();
		this.renderLegend();
		this.drawTrail();
		this.renderHub();
	}

	private drawTrail() {
		if (this.trail) { this.world.remove(this.trail); this.trail.geometry.dispose(); (this.trail.material as THREE.Material).dispose(); this.trail = undefined; }
		if (!this.focusGroup || !this.points) return;
		const idx = this.entries.map((e, i) => i).filter(i => this.entries[i].group === this.focusGroup).sort((a, b) => this.entries[a].time - this.entries[b].time);
		if (idx.length < 2) return;
		// thin the path on huge folders so it stays readable
		const step = Math.max(1, Math.floor(idx.length / 400));
		const B = (this.points.geometry.getAttribute("posB") as THREE.BufferAttribute).array as Float32Array;
		const pts: number[] = [], cols: number[] = [];
		const c = new THREE.Color();
		for (let j = 0; j < idx.length; j += step) {
			const p = this.primaryIdx[idx[j]];
			pts.push(B[p * 3], B[p * 3 + 1], B[p * 3 + 2]);
			c.setHSL(0.62 - 0.62 * (j / idx.length), 0.9, 0.6);
			cols.push(c.r, c.g, c.b);
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
		geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
		this.trail = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
		this.trail.frustumCulled = false;
		this.world.add(this.trail);
	}

	private renderHub() {
		this.hubPanel.empty();
		if (!this.focusGroup) { this.hubPanel.removeClass("is-open"); return; }
		this.hubPanel.addClass("is-open");
		const list = this.entries.filter(e => e.group === this.focusGroup).sort((a, b) => b.time - a.time);
		const head = this.hubPanel.createDiv("mb-hub-head");
		head.createDiv({ text: this.focusGroup, cls: "mb-hub-title" });
		const close = head.createEl("button", { text: "×", cls: "mb-hub-close" });
		close.onclick = () => this.focusFolder(null);
		const first = list[list.length - 1], last = list[0];
		const dots = list.reduce((n, e) => n + e.parts.length + 1, 0);
		this.hubPanel.createDiv({ text: `${list.length} ${list[0]?.kind === "chat" ? "chats" : "notes"} · ${dots.toLocaleString()} dots · ${new Date(first.time).toLocaleDateString()} – ${new Date(last.time).toLocaleDateString()}`, cls: "mb-hub-meta" });
		this.hubPanel.createDiv({ text: "The trail runs oldest (blue) to newest (red). Newest first:", cls: "mb-hub-meta" });
		const ul = this.hubPanel.createDiv("mb-hub-list");
		for (const e of list.slice(0, 300)) {
			const it = ul.createDiv("mb-hub-item");
			it.createDiv({ text: e.title, cls: "mb-hub-name" });
			it.createDiv({ text: `${new Date(e.time).toLocaleDateString()} · ${e.parts.length} ${e.kind === "chat" ? "messages" : "paragraphs"}`, cls: "mb-hub-sub" });
			it.onclick = async () => {
				if (e.kind === "chat") { await navigator.clipboard.writeText(e.resume!); new Notice(`Copied: ${e.resume}`); return; }
				const f = this.app.vault.getAbstractFileByPath(e.id);
				if (f instanceof TFile) await this.app.workspace.getLeaf("tab").openFile(f);
			};
		}
		if (list.length > 300) ul.createDiv({ text: `+ ${list.length - 300} more`, cls: "mb-hub-sub" });
	}

	// ---------- "When you wrote": dots per month, click a bar to light it up ----------
	private renderTimeline() {
		const el = this.tlPanel;
		el.empty();
		if (!el.hasClass("is-open") || !this.entries.length) return;
		const head = el.createDiv("mb-hub-head");
		head.createDiv({ text: "When you wrote", cls: "mb-hub-title" });
		const close = head.createEl("button", { text: "×", cls: "mb-hub-close" });
		close.onclick = () => { el.removeClass("is-open"); };
		el.createDiv({ text: "Dots per month: notes and their paragraphs vs. messages you typed to Claude Code or Codex. Click a month to light it up in the brain.", cls: "mb-hub-meta" });
		const mk = (t: number) => { const d = new Date(t); return d.getFullYear() * 12 + d.getMonth(); };
		const m0 = mk(this.tMin), m1 = mk(this.tMax), M = Math.max(1, m1 - m0 + 1);
		const notes = new Array<number>(M).fill(0), chats = new Array<number>(M).fill(0);
		for (const e of this.entries) {
			const m = mk(e.time) - m0;
			if (m < 0 || m >= M) continue;
			(e.kind === "chat" ? chats : notes)[m] += e.parts.length + 1;
		}
		const max = Math.max(1, ...notes.map((v, i) => v + chats[i]));
		const W = 300, H = 140;
		const cv = el.createEl("canvas", { cls: "mb-tl-canvas" });
		cv.width = W * 2; cv.height = H * 2; cv.style.width = W + "px"; cv.style.height = H + "px";
		const g = cv.getContext("2d")!;
		g.scale(2, 2);
		const bw = W / M;
		const noteC = "#7fd1a0", chatC = "#8fa8ff";
		for (let m = 0; m < M; m++) {
			const hn = notes[m] / max * (H - 16), hc = chats[m] / max * (H - 16);
			const on = this.focusMonth === null || this.focusMonth === m0 + m;
			g.globalAlpha = on ? 1 : 0.3;
			g.fillStyle = noteC; g.fillRect(m * bw + 0.5, H - 14 - hn, Math.max(1, bw - 1), hn);
			g.fillStyle = chatC; g.fillRect(m * bw + 0.5, H - 14 - hn - hc, Math.max(1, bw - 1), hc);
		}
		g.globalAlpha = 1; g.fillStyle = "#8b93a5"; g.font = "10px sans-serif";
		const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
		const every = Math.max(1, Math.ceil(M / 6));
		for (let m = 0; m < M; m += every) { const k = m0 + m; g.fillText(`${MON[k % 12]} ${String(Math.floor(k / 12)).slice(2)}`, m * bw, H - 2); }
		cv.onclick = ev => {
			const m = Math.floor((ev.offsetX / W) * M);
			this.focusMonth = this.focusMonth === m0 + m ? null : m0 + m;
			this.focusGroup = null; this.searchEl.value = "";
			this.applyFocus(); this.renderLegend(); this.drawTrail(); this.renderHub(); this.renderTimeline();
		};
		const key = el.createDiv("mb-tl-key");
		key.createSpan({ text: "■ notes + paragraphs  ", attr: { style: `color:${noteC}` } });
		key.createSpan({ text: "■ chat messages", attr: { style: `color:${chatC}` } });
		if (this.focusMonth !== null) {
			const k = this.focusMonth, n = notes[k - m0] + chats[k - m0];
			const sel = el.createDiv("mb-hub-meta");
			sel.setText(`${n.toLocaleString()} dots in ${MON[k % 12]} ${Math.floor(k / 12)} · `);
			const clr = sel.createEl("a", { text: "Clear" });
			clr.onclick = () => { this.focusMonth = null; this.applyFocus(); this.renderTimeline(); };
		}
		// days written + longest run
		const days = [...new Set(this.entries.map(e => { const d = new Date(e.time); d.setHours(0, 0, 0, 0); return d.getTime(); }))].sort((a, b) => a - b);
		let run = 1, best = 1;
		for (let i = 1; i < days.length; i++) { run = Math.round((days[i] - days[i - 1]) / 864e5) === 1 ? run + 1 : 1; best = Math.max(best, run); }
		el.createDiv({ text: `Written on ${days.length} days · longest run ${best} days in a row`, cls: "mb-hub-meta" });
	}

	private applyFocus() {
		if (!this.points || !this.pointMat) return;
		const q = this.searchEl.value.trim().toLowerCase();
		const sel = this.points.geometry.getAttribute("sel") as THREE.BufferAttribute;
		const active = !!q || !!this.focusGroup || this.focusMonth !== null;
		const fm = this.focusMonth;
		const match = this.entries.map(e => {
			if (q) return e.title.toLowerCase().includes(q);
			if (fm !== null) { const d = new Date(e.time); return d.getFullYear() * 12 + d.getMonth() === fm; }
			return e.group === this.focusGroup;
		});
		for (let p = 0; p < this.ownerOf.length; p++) sel.setX(p, active && match[this.ownerOf[p]] ? 1 : 0);
		sel.needsUpdate = true;
		this.pointMat.uniforms.uFocus.value = active ? 1 : 0;
		const hits = match.filter(Boolean).length;
		this.status(q ? `${hits} match${hits === 1 ? "" : "es"}` : this.countText);
	}

	private setTime(t: number) {
		this.time = t;
		const eps = t >= 1 ? 0.01 : 0;
		if (this.pointMat) this.pointMat.uniforms.uTime.value = t + eps;
		if (this.lineMat) this.lineMat.uniforms.uTime.value = t + eps;
		const d = new Date(this.tMin + (this.tMax - this.tMin) * t);
		this.dateEl.setText(d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }));
		if (this.bigMonth) {
			this.bigMonth.setText(d.toLocaleDateString(undefined, { year: "numeric", month: "long" }));
			this.bigMonth.toggleClass("is-on", this.playing || t < 0.999);
		}
	}

	private togglePlay() {
		this.playing = !this.playing;
		if (this.playing && this.time >= 1) this.setTime(0);
		this.playBtn.setText(this.playing ? "❚❚" : "▶");
	}

	// ---------- picking ----------
	// returns a point index; every point is a real note, paragraph or message
	private pick(e: PointerEvent): number {
		if (!this.points || !this.pointMat) return -1;
		const rect = this.host.getBoundingClientRect();
		const mx = e.clientX - rect.left, my = e.clientY - rect.top;
		const posA = (this.points.geometry.getAttribute("posA") as THREE.BufferAttribute).array;
		const posB = (this.points.geometry.getAttribute("posB") as THREE.BufferAttribute).array;
		const sel = (this.points.geometry.getAttribute("sel") as THREE.BufferAttribute).array;
		const focus = this.pointMat.uniforms.uFocus.value > 0;
		const m = new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).multiply(this.world.matrixWorld);
		const me = m.elements, t = this.mix;
		let best = -1, bestD = 10 * 10, bestW = Infinity;
		for (let p = 0; p < this.ownerOf.length; p++) {
			if (this.births[p] > this.time + 0.001) continue;
			if (focus && sel[p] < 0.5) continue;
			const x = posA[p * 3] + (posB[p * 3] - posA[p * 3]) * t;
			const y = posA[p * 3 + 1] + (posB[p * 3 + 1] - posA[p * 3 + 1]) * t;
			const z = posA[p * 3 + 2] + (posB[p * 3 + 2] - posA[p * 3 + 2]) * t;
			const w = me[3] * x + me[7] * y + me[11] * z + me[15];
			if (w <= 0) continue;
			const sx = ((me[0] * x + me[4] * y + me[8] * z + me[12]) / w * 0.5 + 0.5) * rect.width;
			const sy = (-(me[1] * x + me[5] * y + me[9] * z + me[13]) / w * 0.5 + 0.5) * rect.height;
			// main dots are bigger, so give them a larger hit radius
			const d = ((sx - mx) ** 2 + (sy - my) ** 2) / (this.partOf[p] < 0 ? 2.2 : 1);
			if (d < bestD || (d < bestD + 6 && w < bestW)) { best = p; bestD = d; bestW = w; }
		}
		return best;
	}

	private moveQueued?: PointerEvent;
	private onMove(e: PointerEvent) {
		if (e.buttons) { this.tip.removeClass("is-on"); return; }
		if (!this.moveQueued) window.requestAnimationFrame(() => { const ev = this.moveQueued!; this.moveQueued = undefined; this.hoverAt(ev); });
		this.moveQueued = e;
	}

	// neurons firing: a note flashes, a spark runs along one of its nerves, the note at the other end flashes and may fire on
	private updateFiring() {
		const fire = this.fire, s = this.plugin.settings;
		if (!fire) return;
		const on = s.firing && this.form === "anatomy" && this.linkSegs.length > 0 && this.anatomyPos;
		fire.visible = !!on;
		if (!on) return;
		const pos = this.anatomyPos!, P = this.nervePos;
		const startAt = (e: number, hops: number) => {
			this.flashes.push({ e, life: 1 });
			const ls = this.linksOf.get(e);
			if (ls?.length && this.sparks.length < 380) {
				const l = ls[Math.floor(Math.random() * ls.length)];
				this.sparks.push({ l, fwd: this.linkSegs[l].i === e, t: 0, speed: (0.012 + Math.random() * 0.012) * s.firingRate, hops });
			}
		};
		// new firings start at linked notes, picked in proportion to how many links each has (squared, so hubs
		// clearly fire most); about one a frame at the default rate, more at higher rates
		if (!this.fireOdds || this.fireOdds.n !== this.linkSegs.length) {
			const notes = [...this.linksOf.keys()], cum: number[] = [];
			let acc = 0;
			for (const e of notes) { const d = this.linksOf.get(e)!.length; acc += d * d; cum.push(acc); }
			this.fireOdds = { n: this.linkSegs.length, notes, cum, total: acc };
		}
		const fo = this.fireOdds;
		let starts = 1.1 * s.firingRate;
		while (starts > 0 && fo.total > 0) {
			if (Math.random() < starts) {
				const x = Math.random() * fo.total;
				let lo = 0, hi = fo.cum.length - 1;
				while (lo < hi) { const m = (lo + hi) >> 1; if (fo.cum[m] < x) lo = m + 1; else hi = m; }
				startAt(fo.notes[lo], 0);
			}
			starts -= 1;
		}
		const next: typeof this.sparks = [];
		for (const sp of this.sparks) {
			sp.t += sp.speed;
			if (sp.t >= 1) {
				const L = this.linkSegs[sp.l], end = sp.fwd ? L.j : L.i;
				const deg = this.linksOf.get(end)?.length ?? 0; // busier notes pass the signal on more often
				if (sp.hops < 5 && Math.random() < Math.min(0.85, 0.4 + 0.05 * deg)) startAt(end, sp.hops + 1);
				else this.flashes.push({ e: end, life: 1 });
			} else next.push(sp);
		}
		this.sparks = next;
		this.flashes = this.flashes.map(f => ({ e: f.e, life: f.life - 0.03 * Math.max(0.5, s.firingRate) })).filter(f => f.life > 0).slice(-300);
		const g = fire.geometry, PA = g.getAttribute("position") as THREE.BufferAttribute, LA = g.getAttribute("aLife") as THREE.BufferAttribute, CA = g.getAttribute("aColor") as THREE.BufferAttribute;
		const pa = PA.array as Float32Array, la = LA.array as Float32Array, ca = CA.array as Float32Array;
		let n = 0;
		const MAX = la.length;
		for (const f of this.flashes) {
			if (n >= MAX) break;
			const p = this.primaryIdx[f.e], c = this.groups[this.gIdx[f.e]].color;
			pa[n * 3] = pos[p * 3]; pa[n * 3 + 1] = pos[p * 3 + 1]; pa[n * 3 + 2] = pos[p * 3 + 2];
			const deg = this.linksOf.get(f.e)?.length ?? 1; // hubs flash bigger
			la[n] = f.life * (1.1 + 0.35 * Math.log2(1 + deg)); ca[n * 3] = c.r; ca[n * 3 + 1] = c.g; ca[n * 3 + 2] = c.b; n++;
		}
		// each spark is a bright head with a fading tail behind it, drawn along the link's own path
		for (const sp of this.sparks) {
			const L = this.linkSegs[sp.l], segs = L.b - L.a;
			for (let q = 0; q < 4; q++) {
				if (n >= MAX) break;
				const back = sp.t - q * 0.035;
				if (back < 0) break;
				const tt = sp.fwd ? back : 1 - back;
				const x = tt * segs, k = Math.min(segs - 1, Math.floor(x)), f = x - k, o = (L.a + k) * 6;
				for (let d = 0; d < 3; d++) pa[n * 3 + d] = P[o + d] + (P[o + 3 + d] - P[o + d]) * f;
				la[n] = 0.9 * (1 - q * 0.22); ca[n * 3] = 1; ca[n * 3 + 1] = 0.92; ca[n * 3 + 2] = 0.75; n++;
			}
		}
		for (let k = n; k < MAX; k++) la[k] = 0;
		PA.needsUpdate = LA.needsUpdate = CA.needsUpdate = true;
	}

	// light up every nerve (link) of the note under the cursor
	private lightNerves(entry: number) {
		if (!this.nerveHi) return;
		const segs = entry >= 0 && this.form === "anatomy" && this.plugin.settings.links ? this.nerveOf.get(entry) : undefined;
		if (!segs) { this.nerveHi.visible = false; return; }
		const out: number[] = [];
		for (const [a, b] of segs) for (let k = a; k < b; k++) for (let d = 0; d < 6; d++) out.push(this.nervePos[k * 6 + d]);
		this.nerveHi.geometry.dispose();
		this.nerveHi.geometry = new THREE.BufferGeometry();
		this.nerveHi.geometry.setAttribute("position", new THREE.Float32BufferAttribute(out, 3));
		this.nerveHi.visible = true;
	}

	private hoverAt(e: PointerEvent) {
		const p = this.pick(e);
		this.hover = p;
		this.lightNerves(p < 0 ? -1 : this.ownerOf[p]);
		if (p < 0) { this.tip.removeClass("is-on"); this.renderer!.domElement.removeClass("is-pointer"); return; }
		const en = this.entries[this.ownerOf[p]];
		const part = this.partOf[p];
		const rect = this.host.getBoundingClientRect();
		this.tip.empty();
		this.tip.createDiv({ text: en.title, cls: "mb-tip-title" });
		if (part >= 0) {
			const label = en.kind === "chat" ? en.parts[part] : `paragraph ${part + 1} of ${en.parts.length}${en.parts[part] ? ` · § ${en.parts[part]}` : ""}`;
			this.tip.createDiv({ text: label, cls: "mb-tip-meta" });
		} else {
			this.tip.createDiv({ text: `${en.parts.length} ${en.kind === "chat" ? "messages" : "paragraphs"}`, cls: "mb-tip-meta" });
		}
		this.tip.createDiv({ text: `${en.group} · ${new Date(en.time).toLocaleDateString()}`, cls: "mb-tip-meta" });
		if (en.kind === "note") {
			const pv = this.tip.createDiv({ cls: "mb-tip-preview" });
			const cached = this.preview.get(en.id);
			if (cached !== undefined) pv.setText(cached);
			else {
				const f = this.app.vault.getAbstractFileByPath(en.id);
				if (f instanceof TFile) void this.app.vault.cachedRead(f).then(t => {
					const txt = t.replace(/^---[\s\S]*?---/, "").split("\n")
						.filter(l => l.trim() && !/^(#|!\[|\||<|- \[\[|←|---)/.test(l.trim())).join(" ")
						.replace(/\[\[([^\]|]+)\|?([^\]]*)\]\]/g, (_, a: string, b: string) => b || a).replace(/[*_`>]/g, "").slice(0, 220);
					const short = txt.length >= 220 ? txt.replace(/\s+\S*$/, "") + "…" : txt;
					this.preview.set(en.id, short);
					pv.setText(short);
				});
			}
		}
		if (en.kind === "chat") this.tip.createDiv({ text: "click to copy resume command", cls: "mb-tip-meta" });
		this.tip.style.transform = `translate(${e.clientX - rect.left + 14}px, ${e.clientY - rect.top + 14}px)`;
		this.tip.addClass("is-on");
		this.renderer!.domElement.addClass("is-pointer");
	}

	private async onClick(e: PointerEvent) {
		if (!this.down || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return;
		const p = this.pick(e);
		if (p < 0) return;
		const en = this.entries[this.ownerOf[p]];
		if (en.kind === "chat") {
			await navigator.clipboard.writeText(en.resume!);
			new Notice(`Copied: ${en.resume}`);
			return;
		}
		const f = this.app.vault.getAbstractFileByPath(en.id);
		if (!(f instanceof TFile)) return;
		const leaf = this.app.workspace.getLeaf(Keymap.isModEvent(e) || "tab");
		await leaf.openFile(f);
		// jump to the paragraph's heading when there is one
		const h = this.partOf[p] >= 0 ? en.parts[this.partOf[p]] : "";
		if (h) await this.app.workspace.openLinkText(`${f.path}#${h}`, "", false);
	}
}

function gauss(r: () => number) { return Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r()); }
function clamp01(x: number) { return Math.min(0.999, Math.max(0.001, x)); }
function hashCode(s: string) { let h = 7; for (let i = 0; i < s.length; i++) h = Math.imul(h, 31) + s.charCodeAt(i) | 0; return h >>> 0; }
function sleep(ms: number) { return new Promise(r => window.setTimeout(r, ms)); }
