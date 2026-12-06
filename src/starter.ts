import { type App, normalizePath } from "obsidian";

/** Argo-Link's /setup writes this file from what it learned about the student; each Bright add-on reads its own section. */
export const STARTER = normalizePath("raw/Profile/Add-ons.json");

/** This add-on's section of the starter file, if setup wrote one newer than the one already applied. */
export async function newStarter<T>(app: App, id: string, applied: string | undefined): Promise<{ made: string; data: T } | null> {
	if (!(await app.vault.adapter.exists(STARTER))) return null;
	try {
		const j = JSON.parse(await app.vault.adapter.read(STARTER)) as Record<string, unknown>;
		const made = typeof j.made === "string" ? j.made : "";
		return j[id] && made > (applied ?? "") ? { made, data: j[id] as T } : null;
	} catch { return null; }
}

/** Starter items first, then the add-on's own, without repeats. */
export function mergeList(first: string[] | undefined, rest: string[]) {
	return [...new Set([...(first ?? []), ...rest].map((s) => s.trim()).filter(Boolean))];
}
