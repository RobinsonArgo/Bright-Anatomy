import { type App, Modal, Setting, TFolder } from "obsidian";
import { areaOf } from "./data";

// best first guess for a folder the rules don't place yet; the student picks the real answer
const GUESS: [RegExp, string][] = [
	[/class|course|lecture|exam|homework|study|school|semester|spanish|french|german|chinese|japanese|latin|calculus|physics|chemistry|biology|history/i, "Classes"],
	[/sport|team|rowing|soccer|football|basketball|baseball|lacrosse|rugby|hockey|volleyball|wrestling|crew|cheer|dance|running|gym|lift|workout|swim|tennis|golf|track|climb|yoga|health|diet|sleep|fitness/i, "Health & Fitness"],
	[/friend|family|people|contact|mentor|network|fraternity|sorority/i, "People"],
	[/club|lab|research|project|robot|build|code|app|startup|hackathon|github/i, "Projects"],
	[/job|work|intern|career|resume|money|budget|finance|invest|plan/i, "Plans & Money"],
	[/music|art|game|gaming|photo|film|movie|cook|recipe|travel|guitar|piano|draw|paint|craft|fashion|hobby/i, "Hobbies"],
	[/book|read|novel|poem|article/i, "Reading"],
	[/journal|diary|daily|life|home/i, "Daily Life"],
];
export function guessArea(name: string, areas: string[]) {
	const hit = GUESS.find(([re]) => re.test(name))?.[1];
	return hit && areas.includes(hit) ? hit : "Other";
}

/** Folders (two levels deep at most) whose notes would land in Other. A top folder with two or more subfolders already placed (like an
 * Argo-Link vault's wiki) is never offered whole, so a rule for it can't override them; its unplaced subfolders are offered instead. */
export function unsorted(folders: string[], rules: string, max = 15) {
	const of = areaOf(rules);
	const other = (f: string) => of(`${f}/note.md`) === "Other";
	const list = folders.filter((f) => f && !f.startsWith(".") && f.split("/").length <= 2).sort();
	const placed = new Map<string, number>();
	for (const f of list) if (f.includes("/") && !other(f)) placed.set(f.split("/")[0], (placed.get(f.split("/")[0]) ?? 0) + 1);
	const mixed = new Set([...placed].filter(([, n]) => n >= 2).map(([t]) => t)); // two or more placed subfolders: a vault section, not one activity
	const out: string[] = [];
	for (const f of list) {
		const top = f.split("/")[0];
		if (!other(f)) continue;
		if (!f.includes("/") ? mixed.has(f) : !mixed.has(top)) continue; // whole top folder, or its subfolders, never both
		out.push(f);
	}
	return out.slice(0, max);
}

/** First time the brain opens: place the student's own folders (clubs, sports, jobs, hobbies) in areas. */
export class WelcomeModal extends Modal {
	private picks = new Map<string, string>();
	constructor(app: App, private folders: string[], private areas: string[], private done: (rules: string[]) => Promise<void>) { super(app); }
	onOpen() {
		const { contentEl } = this;
		this.setTitle("Make Bright Anatomy yours");
		contentEl.createEl("p", { text: "These folders in your vault don't have an area yet. Pick where each belongs; the best guess is already chosen. You can change it any time in the settings." });
		for (const f of this.folders) {
			this.picks.set(f, guessArea(f, this.areas));
			new Setting(contentEl).setName(f).addDropdown((d) => {
				for (const a of this.areas) d.addOption(a, a);
				d.setValue(this.picks.get(f) ?? "Other").onChange((v) => this.picks.set(f, v));
			});
		}
		new Setting(contentEl)
			.addButton((b) => b.setButtonText("Skip").onClick(() => { void this.done([]); this.close(); }))
			.addButton((b) => b.setButtonText("Save").setCta().onClick(() => {
				void this.done([...this.picks].filter(([, a]) => a !== "Other").map(([f, a]) => `${f} => ${a}`));
				this.close();
			}));
	}
	onClose() { this.contentEl.empty(); }
}

export function vaultFolders(app: App) {
	return app.vault.getAllLoadedFiles().filter((f): f is TFolder => f instanceof TFolder).map((f) => f.path).filter((p) => p !== "/");
}
