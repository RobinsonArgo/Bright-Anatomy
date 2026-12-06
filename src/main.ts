import { App, Notice, PluginSettingTab, Setting, Plugin } from "obsidian";
import { STARTER, newStarter } from "./starter";
import { WelcomeModal, unsorted, vaultFolders } from "./welcome";
import { BrainView, VIEW_TYPE } from "./view";
import { BrainSettings, DEFAULT_SETTINGS } from "./data";

interface LayoutCache { engine: string; u: Record<string, number[]>; g?: Record<string, number[]>; grp?: Record<string, string> }

export default class BrainiacPlugin extends Plugin {
	settings: BrainSettings = { ...DEFAULT_SETTINGS };
	layoutCache: LayoutCache = { engine: "", u: {}, g: {} };

	async onload() {
		const data = ((await this.loadData()) ?? {}) as { settings?: Partial<BrainSettings>; layoutCache?: LayoutCache };
		this.settings = { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) };
		const old = data.settings as { showNerves?: boolean; linksOn?: boolean } | undefined;
		if (!old?.linksOn) { this.settings.links = true; (this.settings as { linksOn?: boolean }).linksOn = true; }
		if (old?.showNerves !== undefined) { this.settings.links = old.showNerves; delete (this.settings as { showNerves?: boolean }).showNerves; }
		if ((data.settings?.rulesVersion ?? 0) < DEFAULT_SETTINGS.rulesVersion) {
			this.settings.areaRules = DEFAULT_SETTINGS.areaRules;
			this.settings.areas = DEFAULT_SETTINGS.areas;
			this.settings.rulesVersion = DEFAULT_SETTINGS.rulesVersion;
		}
		this.layoutCache = data.layoutCache ?? { engine: "", u: {}, g: {} };
		await this.applyStarter();
		const fromSetup = (f: { path: string }) => { if (f.path === STARTER) void this.applyStarter(); };
		this.registerEvent(this.app.vault.on("create", fromSetup));
		this.registerEvent(this.app.vault.on("modify", fromSetup));
		this.addSettingTab(new AreasTab(this.app, this));
		this.registerView(VIEW_TYPE, leaf => new BrainView(leaf, this));
		this.addRibbonIcon("brain-circuit", "Open Bright Anatomy", () => { void this.activate(); });
		this.addCommand({ id: "open", name: "Open brain view", callback: () => { void this.activate(); } });
		this.addCommand({ id: "welcome", name: "Place my folders in areas", callback: () => { void this.welcome(true); } });
	}

	async activate() {
		await this.welcome();
		const ws = this.app.workspace;
		let leaf = ws.getLeavesOfType(VIEW_TYPE)[0];
		if (!leaf) {
			leaf = ws.getLeaf("tab");
			await leaf.setViewState({ type: VIEW_TYPE, active: true });
		}
		await ws.revealLeaf(leaf);
	}

	/** The first time the brain opens without Argo-Link setup: ask where the student's own folders belong. */
	async welcome(force = false) {
		if (!force && (this.settings.starterMade || this.settings.welcomed)) return;
		const areas = this.settings.areas.split("\n").map((l) => l.split("|")[0].trim()).filter(Boolean);
		const folders = unsorted(vaultFolders(this.app), this.settings.areaRules);
		this.settings.welcomed = true;
		if (!folders.length) { await this.saveSettings(); return; }
		await new Promise<void>((resolve) => {
			const m = new WelcomeModal(this.app, folders, areas, async (rules) => {
				if (rules.length) { // just above the catch-all, so the more specific rules already there still win
					const lines = this.settings.areaRules.split("\n"), end = lines.findIndex((l) => l.trim().startsWith("=>"));
					lines.splice(end < 0 ? lines.length : end, 0, ...rules);
					this.settings.areaRules = lines.join("\n");
				}
				await this.saveSettings();
				if (rules.length) new Notice(`Bright Anatomy: ${rules.length} of your folders placed.`);
			});
			m.onClose = () => { m.contentEl.empty(); resolve(); };
			m.open();
		});
	}

	/** Rules from Argo-Link setup (raw/Profile/Add-ons.json) that place the student's own classes and projects in areas; they go first, since the first match wins. */
	async applyStarter() {
		const st = await newStarter<{ areaRules?: string[] }>(this.app, "anatomy", this.settings.starterMade);
		if (!st?.data.areaRules?.length) return;
		const have = new Set(this.settings.areaRules.split("\n").map((l) => l.trim()));
		const add = st.data.areaRules.map((l) => l.trim()).filter((l) => l.includes("=>") && !have.has(l));
		this.settings.areaRules = [...add, this.settings.areaRules].join("\n");
		this.settings.starterMade = st.made;
		await this.saveSettings();
		if (add.length) new Notice(`Bright Anatomy: ${add.length} of your classes and projects placed from your Argo-Link setup.`);
	}

	async saveSettings() {
		await this.saveData({ settings: this.settings, layoutCache: this.layoutCache });
	}
}

// edit the areas of life and the rules that sort notes into them
class AreasTab extends PluginSettingTab {
	constructor(app: App, private plugin: BrainiacPlugin) { super(app, plugin); }
	display() {
		const el = this.containerEl;
		el.empty();
		new Setting(el).setName("Areas of your life").setHeading();
		const area = (name: string, desc: string, key: "areas" | "areaRules", rows: number) => {
			new Setting(el).setName(name).setDesc(desc).addTextArea(t => {
				t.setValue(this.plugin.settings[key]).onChange(async v => { this.plugin.settings[key] = v; await this.plugin.saveSettings(); });
				t.inputEl.rows = rows; t.inputEl.addClass("mb-settings-text");
			});
		};
		area("Areas", "One per line: Name | #colour | brain, body, spine or fill. The order here is the order in the brain and the side panel; the 20 most-connected notes of spine areas are the vertebrae and the rest spread over the body, body areas sit on the nerves branching from it, top to bottom, and fill areas spread over every nerve.", "areas", 12);
		area("Rules", "One per line: text in a note's path => Area. The first rule that matches wins; a rule with nothing before => catches everything else.", "areaRules", 16);
		new Setting(el).setName("Reset to the default areas").addButton(b => b.setButtonText("Reset").onClick(async () => {
			this.plugin.settings.areas = DEFAULT_SETTINGS.areas;
			this.plugin.settings.areaRules = DEFAULT_SETTINGS.areaRules;
			await this.plugin.saveSettings();
			this.display();
		}));
		el.createEl("p", { text: "Reopen the brain view, or press rebuild layout, after editing.", cls: "setting-item-description" });
	}
}
