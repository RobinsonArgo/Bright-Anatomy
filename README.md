<p align="center"><img src="assets/logo.png" width="160" alt="Brainiac Anatomy logo"></p>

<h1 align="center">Brainiac Anatomy</h1>

<p align="center">Your Obsidian vault as a glowing 3D brain and body.</p>

Every note is a bright dot, and every paragraph inside it is a smaller dot next to it. The thinking parts of your life fill the brain. The doing parts (people, health, hobbies) sit on a ribcage of light. Your most-connected notes hold up the spine.

A fork of [Brainiac](https://github.com/lukejacobsen7/brainiac) by Luke Jacobsen (MIT). Desktop only.

## What's new in this fork

- **Areas of your life.** Notes are grouped by area instead of folder, from rules you write ("text in the path => Area"). Each area has its own colour and goes either in the **brain** or in the **body**. Areas are listed in a side panel with counts; click one to highlight it.
- **A skeleton.** A spine of stacked vertebrae, 12 ribs curving round to a breastbone, collarbones and a pelvis. Body areas each get whole ribs, top to bottom.
- **The spine holds your hubs.** Your 40 most-connected notes (links in and out) run down the spine, biggest at the top and drawn larger.
- **Nerves.** Faint connection lines for your real links, curving out along the outline of the brain and ribcage so together they fill the body. A slider sets how bright they are.
- **Camera.** Framing presets (whole body, upper body, brain) and a field-of-view slider.
- **Dots.** Brightness and saturation sliders; 5 more colour themes (Serum, Plasma, Steel, Chalk, Ember). Picking a theme recolours the areas too.
- **Recent changes.** A live list of the notes you edited last, with their area colour. Click to open.
- **Hover preview.** Hovering a note shows its first couple of lines.
- **More ways to group.** By area, by folder, by *what it is* (the note's `type` property) or by month.
- **Two new forms.** **Waves**: one smooth wave per area over time. **Bars**: notes per month, stacked by area.
- Keeps every Brainiac form: Galaxy, Spheres, Clusters, Shells, Wheel, Ribbon, Lifelines, Stream, Folders, Calendar, Clock, plus the timeline and search.

## Setting up your areas

**Settings → Brainiac Anatomy** has two boxes:

- **Areas**, one per line: `Name | #colour | brain or body`. The order is the order in the brain and in the side panel.
- **Rules**, one per line: `text in a note's path => Area`. The first match wins; `=> Other` catches the rest.

```
School | #3f7dff | brain
Projects | #5ee36a | brain
People | #ff6fae | body
Hobbies | #ff8c3a | body
```

```
Courses => School
Projects => Projects
People => People
Hobbies => Hobbies
=> Other
```

The defaults are generic (School, Reading, Learning, Projects, Plans & Money, Daily Life, People, Health & Fitness, Hobbies). Change them to match your vault.

## Install

With [BRAT](https://github.com/TfTHacker/obsidian42-brat): **Add beta plugin** → `RobinsonArgo/brainiac-anatomy`. BRAT installs it and keeps it updated.

Manually: download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/RobinsonArgo/brainiac-anatomy/releases/latest) into `<vault>/.obsidian/plugins/brainiac-anatomy/`, then enable **Brainiac Anatomy** under Community plugins.

Open it from the brain icon in the ribbon or with the **Open brain view** command. View settings are in the ☰ panel inside the view.

## Privacy

- **No telemetry, no accounts, nothing sent anywhere** by default. Everything runs inside Obsidian.
- **Optional Ollama embeddings** (off by default) send note text to an Ollama server on your own computer (`localhost:11434`).
- **Optional Claude Code chats** (off by default) read `~/.claude/projects/*.jsonl` to draw your chats down the spine. Read only.
- **Shown on screen:** titles, headings, areas, dates, and (in the hover preview) the first lines of a note. Files with names like "API key", "token", "password", "secret" or "credential" are skipped.

## Build

```
npm install
npm run build
```

Pushing a tag builds a release with GitHub Actions.

## Credits

- [Brainiac](https://github.com/lukejacobsen7/brainiac) by Luke Jacobsen (MIT): the original plugin, 3D engine and forms.
- [three.js](https://threejs.org) (MIT) and [umap-js](https://github.com/PAIR-code/umap-js) (Apache-2.0).
- Ideas from the [mindcorpus](https://www.mindcorpus.org) app and currentcycle.xyz. No code is shared with them.

## License

MIT. See [LICENSE](LICENSE).
