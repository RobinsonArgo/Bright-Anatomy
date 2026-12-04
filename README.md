<p align="center"><img src="assets/logo.png" width="160" alt="Bright Anatomy logo"></p>

<h1 align="center">Bright Anatomy</h1>

<p align="center">Your Obsidian vault as a glowing 3D brain and body.</p>

Every note is a bright dot, and every paragraph inside it is a smaller dot next to it. The thinking parts of your life fill the brain. The most-connected notes of the areas you choose as your backbone are the vertebrae. The doing parts (people, health, hobbies) sit on the ribs and on nerves that grow like a tree's roots, and make up the body.

Part of the [Argo-Link](https://github.com/RobinsonArgo/Argo-Link) family: Argo-Link installs it, and its default areas fit an Argo-Link vault out of the box. It works in any vault.

A fork of [Brainiac](https://github.com/lukejacobsen7/brainiac) by Luke Jacobsen (MIT). Works on desktop and mobile; your Claude and Codex chats show only on the computer that has them.

## What's new in this fork

- **Areas of your life.** Notes are grouped by area instead of folder, from rules you write ("text in the path => Area"). Each area has its own colour and goes in the **brain**, the **spine** or the **body**, or is spread through the whole body (**fill**). Areas are listed in a side panel with counts; click one to highlight it.
- **A skeleton of light.** A dense spinal cord rises into the brain. Twelve ribs curve round from the chest vertebrae to a breastbone plate, the lower ones joined to it by cartilage, with collarbones, shoulder blades, arms and hands, a pelvis and thigh bones, all drawn as dotted light even with links off. Below the ribs, roots leave the lower spine on both sides, droop and split into long thin tips, with a horse's tail of nerves (the cauda equina) hanging below the cord.
- **Body areas on the bones.** Each body area gets whole levels from the top down: ribs first, then the roots below. A note's paragraphs line up along its rib or nerve, and its links run back along the rib to its vertebra.
- **A minimap.** A small front-on map of the whole body sits between the areas list and recent changes, in area colours; pick an area and the rest dims.
- **It grows.** When the view opens, the body builds itself from the spine outward and the brain fills in last.
- **Your backbone.** Mark any area as `spine` and the 20 most-linked notes in your whole vault (an index, a to-do list, a course hub, from any area) become the vertebrae, big and bone-shaped, the most linked at the top; the rest of the spine areas' notes spread through the body. Without spine areas, each area's most linked-to notes become 24 vertebrae instead (7 neck, 12 chest, 5 lower back), with areas taking turns so none crowds out the rest. Lists and indexes that mostly point out to other notes are left out.
- **A bridge from brain to spine.** Your next 40 most-connected notes form a corpus callosum: an arch between the hemispheres that narrows into a stalk down to the top of the spine. Nerves between the brain and the body run through it.
- **A nervous system.** Your real links are drawn as nerves: from the body they run back along their nerve to the spinal cord, travel the spinal cord, and branch out to the other note; brain links arc through the brain. Or switch to *Body outline*, where links swing out along the body's silhouette. Brightness slider included.
- **Link colours.** Keep each link in its two areas' colours, draw every link as a blood vessel (red artery fading to a blue vein), or as gold nerves.
- **Brain scan** (its own button in the top bar). Notes, links and average links; your 5 most-connected notes; insights (unlinked notes, busiest month, this month against last).
- **Area labels** with counts float beside each area.
- **Time travel.** Playing the timeline shows the month in big type as the brain grows.
- **Keyboard.** `/` jumps to search; `1`–`9` switch forms.
- **Camera.** Framing presets (whole body, upper body, brain) and a field-of-view slider.
- **Dots.** Brightness and saturation sliders; 5 more data colour themes (Serum, Plasma, Steel, Chalk, Ember) and 4 more backgrounds (Ice, Synthwave, Aurora, Classic). Picking a theme recolours the areas too.
- **Recent changes.** A live list of the notes you edited last, with their area colour. Click to open.
- **Hover preview.** Hovering a note shows its first couple of lines.
- **More ways to group.** By area, by folder, by *what it is* (the note's `type` property) or by month.
- **Neurons firing.** Notes flash and sparks with glowing tails run along the paths of their links to the notes they link to, which can fire on in a chain, like a living brain. Notes with more links fire more often, flash bigger and pass the signal on more often. A speed slider and an on/off switch.
- **Links are the nervous system.** One *Links* switch: in the body your links are nerves; in other forms, straight lines. Hover a note to light up all of its nerves.
- **Arrangement.** Slide between the body and any other form (*Blend into*), with every dot travelling between its two places.
- **Colour modes.** Areas, Spectrum or Quiet; a body glow colour; counts on labels on or off; a starfield behind it all.
- **Answers.** **Chord** (areas as arcs round a ring; turn on Links and they cross it as chords), **Returns** (a row per area, most-returned-to first, with how many weeks you came back), **Balance** (the last 90 days against the 90 before, per area) and **Ranks** (each area's rank month by month).
- **Four more forms.** **Blocks** (a row per area, similar notes in blocks), **Radial** (a spoke per area, newer further out), **Year** (the last 12 months around a ring) and **Share** (where most of your thinking goes, with percentages).
- **Brain scan extras.** Where most of your thinking goes, and a sparkline of the last 60 days.
- **Two new forms.** **Waves**: one smooth wave per area over time. **Bars**: notes per month, stacked by area.
- Keeps every Brainiac form: Galaxy, Spheres, Clusters, Shells, Wheel, Ribbon, Lifelines, Stream, Folders, Calendar, Clock, plus the timeline and search.

## Setting up your areas

**Settings → Bright Anatomy** has two boxes:

- **Areas**, one per line: `Name | #colour | brain, spine, body or fill`. A `fill` area has no nerves of its own: its notes spread over every rib and nerve, top to bottom, filling in around the body areas, which suits daily logs and journals. The order is the order in the brain, down the spine and in the side panel.
- **Rules**, one per line: `text in a note's path => Area`. The first match wins; `=> Other` catches the rest.

```
School | #3f7dff | brain
Projects | #5ee36a | spine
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

The defaults match the [Argo-Link](https://github.com/RobinsonArgo/Argo-Link) study vault (Classes, Concepts, Study Tools, Reading, Projects, Plans & Money, Daily Life in the brain; People, Health & Fitness, Hobbies on the body's nerves) and common folder names. Change them to match your vault.

## Install

Quit Obsidian first; the installer finds your vaults and asks which one.

**Mac, one line in Terminal:**
```
curl -fsSL https://raw.githubusercontent.com/RobinsonArgo/Bright-Anatomy/main/install.sh | zsh
```

**Windows, one line in PowerShell** (Start menu → type PowerShell → Enter):
```
irm https://raw.githubusercontent.com/RobinsonArgo/Bright-Anatomy/main/install.ps1 | iex
```

**Or double-click:** download this repo (**Code → Download ZIP**), unzip it, then double-click **Install Bright Anatomy.command** (Mac) or **Install Bright Anatomy.cmd** (Windows). If macOS says it can't verify the file: System Settings → Privacy & Security → **Open Anyway**. If Windows says it protected your PC: **More info → Run anyway**.

The installer downloads the latest release into your vault's plugins folder, turns it on, and, if you use [BRAT](https://github.com/TfTHacker/obsidian42-brat), adds it there so it updates itself every time Obsidian starts. Without BRAT, run the installer again to update. [Argo-Link](https://github.com/RobinsonArgo/Argo-Link) installs it for you.

Then open Obsidian and click the brain icon in the ribbon, or run **Open brain view** (Cmd/Ctrl+P). If community plugins are off: **Settings → Community plugins → Turn on community plugins**. View settings are in the ☰ panel inside the view.

**By hand:** download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/RobinsonArgo/Bright-Anatomy/releases/latest) into `<vault>/.obsidian/plugins/bright-anatomy/`, then turn on **Bright Anatomy** under Community plugins. Or in BRAT: **Add beta plugin** → `RobinsonArgo/Bright-Anatomy`.

## Privacy

- **No telemetry, no accounts, nothing sent anywhere** by default. Everything runs inside Obsidian.
- **Optional Ollama embeddings** (off by default) send note text to an Ollama server on your own computer (`localhost:11434`).
- **Optional Claude Code and Codex chats** (off by default) read `~/.claude/projects/*.jsonl` and `~/.codex/sessions` (plus `~/.codex/archived_sessions`) to draw your chats down the spine. Read only.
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
