// "Show a demo brain": an invented record so a new student sees a full body straight away.
// Every name and line here is made up; nothing is read from the vault.
import type { Entry } from "./data";
import { rng } from "./shape";

export const DEMO_AREAS = [
	"Studies | #6aa8ff | brain",
	"Ideas | #b48cff | brain",
	"Reading | #ffcf6a | brain",
	"Plans | #ff9fd0 | brain",
	"Projects | #2fe0c8 | spine",
	"Friends | #ff9f5a | body",
	"Running | #7ee36a | body",
	"Music | #19c3ff | body",
	"Cooking | #ff6f7d | body",
	"Journal | #c9ccd8 | fill",
].join("\n");

const TOPICS: Record<string, string[]> = {
	Studies: ["Limits", "Derivatives", "Vectors", "Momentum", "Energy", "Cells", "Genetics", "Statistics", "Proofs", "Essay plan", "Lab report", "Exam review"],
	Ideas: ["Habit tracker", "Better notes", "Learning faster", "Side project", "Open questions", "What I believe", "Startup idea", "Teaching others"],
	Reading: ["Meditations", "The Odyssey", "Thinking Fast and Slow", "Sapiens", "Walden", "Frankenstein", "Poetry", "Articles"],
	Plans: ["Semester plan", "Summer plan", "Budget", "Internships", "Goals", "Travel"],
	Projects: ["Website", "Robot arm", "Study app", "Podcast", "Garden", "Game jam", "Portfolio", "Research"],
	Friends: ["Birthday", "Road trip", "Game night", "Dinner", "Catch-up", "Movie night"],
	Running: ["Long run", "Intervals", "Race day", "Shoes", "Stretching", "Pace notes"],
	Music: ["Guitar chords", "Practice log", "Setlist", "Songwriting", "Concert"],
	Cooking: ["Pasta", "Curry", "Bread", "Meal prep", "Breakfast", "Soup"],
	Journal: ["Morning pages", "Weekly review", "Gratitude", "Day log", "Reflection"],
};
const WORDS = "light idea notes study plan week friend run music cook build read write think learn draft test review question answer start finish".split(" ");

export function demoEntries(): Entry[] {
	const r = rng(2024), out: Entry[] = [], now = Date.now(), span = 540 * 864e5;
	const ids: Record<string, string[]> = {};
	// hubs that link to a lot, like a real index or to-do list
	const hubs = ["demo/Home.md", "demo/To Do.md", "demo/Projects/Project Map.md"];
	for (const [area, topics] of Object.entries(TOPICS)) {
		ids[area] = [];
		const n = area === "Journal" ? 60 : area === "Studies" ? 70 : 34;
		for (let k = 0; k < n; k++) {
			const topic = topics[k % topics.length], title = k < topics.length ? topic : `${topic} ${Math.floor(k / topics.length) + 1}`;
			const id = `demo/${area}/${title}.md`;
			ids[area].push(id);
			const paras = 2 + Math.floor(r() * r() * 22);
			const text = Array.from({ length: 8 }, () => WORDS[Math.floor(r() * WORDS.length)]).join(" ");
			out.push({
				id, kind: "note", title, group: area, time: now - span * Math.pow(r(), 0.7), clock: true,
				parts: Array.from({ length: paras }, (_, j) => (j === 0 ? "" : j % 4 === 0 ? `Part ${j / 4}` : "")),
				links: [], tags: r() < 0.6 ? [`#${area.toLowerCase()}`] : [], text: `${title} ${title} ${area} ${topic} ${text}`,
			});
		}
	}
	// links: mostly inside an area, some across, and the hubs point everywhere
	for (const e of out) {
		const own = ids[e.group], m = 1 + Math.floor(r() * 4);
		for (let k = 0; k < m; k++) {
			const pool = r() < 0.75 ? own : ids[Object.keys(ids)[Math.floor(r() * Object.keys(ids).length)]];
			const to = pool[Math.floor(r() * pool.length)];
			if (to !== e.id && !e.links.includes(to)) e.links.push(to);
		}
		if (r() < 0.3) e.links.push(hubs[1]);
	}
	hubs.forEach((id, h) => out.push({
		id, kind: "note", title: id.split("/").pop()!.replace(/\.md$/, ""), group: h === 2 ? "Projects" : "Plans", time: now - span * 0.9, clock: true,
		parts: ["", "", "", ""], links: out.filter((_, i) => i % (h + 2) === 0).map(e => e.id), tags: ["#hub"], text: "home index list map",
	}));
	return out;
}
