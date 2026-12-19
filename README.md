<p align="center">
  <img src="https://www.buildathon.studio1hq.com/brand-kit/readme-banner.jpg" alt="Buildathon 2026 by Studio1" width="100%" />
</p>

<h1 align="center">Peep</h1>

<p align="center">A Windows tray app that remembers the errands and promises you make while you’re busy.</p>

<p align="center">
  <img src="https://img.shields.io/badge/Buildathon-2026-2f8cff?style=flat-square" alt="Buildathon 2026" />
  <img src="https://img.shields.io/badge/Problem%20statement-PS--06-f26a1b?style=flat-square" alt="Problem statement PS-06" />
  <img src="https://img.shields.io/badge/Memory-Geniffy-17b26a?style=flat-square" alt="Built with Geniffy" />
</p>

<p align="center">
  <a href="#demo">Demo</a> ·
  <a href="#the-problem">Problem</a> ·
  <a href="#how-geniffy-is-used">Geniffy</a> ·
  <a href="#run-it-locally">Run it</a> ·
  <a href="#team">Team</a>
</p>

---

## Demo

| | |
| --- | --- |
| Video (3 minutes) | Final recording pending. [Walkthrough](docs/demo.md) |
| Live app | Windows desktop app. [Run it locally](#run-it-locally) |
| Slides (PDF) | [Peep · Team Outflow](docs/slides.pdf) |
| Problem statement | PS-06 · Open Innovation ([all statements](https://www.buildathon.studio1hq.com/problem-statements)) |

Tell Peep “Remember to buy milk, eggs, and potatoes.” Then say “Next time I mention going to the market, remind me to pick up my watch.” After quitting and reopening Peep, ask “I’m heading out for groceries. What do I need?” Peep pulls up the list and brings up the watch while it’s relevant. Say “Add bread to that list,” review the edit, and ask again.

## The problem

I kept writing down small errands and forgetting to look them up. When I was already doing something else, even opening a notes app was enough friction to put it off. I wanted to say “remember this” in the moment and have it come back when it was useful.

## What we built

Peep lives in the Windows tray. Hold **Ctrl + Space** to speak, or press **Ctrl + Shift + Space** to type. I use it to save quick notes, ask what I need to do or buy, and set reminders. I can also say “Add bread to that list” or “Move the demo reminder to tomorrow” and check the edit before it takes effect.

<p align="center">
  <img src="docs/peep-quick-view.png" alt="Peep's quick view showing a saved shopping list" width="232">
</p>

## How Geniffy is used

The bit I wanted to get right was the second conversation. When I say “I’m heading out for groceries,” Geniffy brings back what I said about the market. Peep uses that context to bring up the watch without me asking for it. Switch memory off and the local timer still rings. The shopping list and the connection between groceries and the watch are gone.

| Step | What happens | Code |
| --- | --- | --- |
| Save | Peep saves the shopping note and the condition for the watch reminder. Geniffy learns from both. | [Save logic](src/assistant.ts) |
| Return | I quit and reopen Peep. My local profile reconnects to the same Geniffy space. | [Profile and space](src/memory.ts) |
| Retrieve | A question about groceries starts with a briefing and search. Peep uses the relevant learned facts to answer. | [Recall logic](src/memory.ts) |
| Continue | Peep shows why the watch reminder appeared. When I add bread, I review the change and Peep updates the saved list. | [Reminder and edit logic](src/assistant.ts) |

- **Spaces.** Each local profile gets its own Geniffy space by default.
- **Data.** The demo uses fictional notes. You can review, correct, and forget individual saved facts.
- **Built with Geniffy.** I used the Geniffy MCP connection in Codex to save and retrieve project decisions. [MCP evidence](docs/mcp.md)

### One memory across two PCs

Save a list on one PC, then ask for it on another. Both installs need a key with access to the **same Geniffy space** and must use the **same Peep profile ID**. Reusing a key by itself leaves fresh installs in separate spaces. Timed alerts and snoozes stay on the PC where you set them. [Link a second PC](docs/shared-memory.md)

## Impact

In the demo, one question brings up **two things** I need before leaving. I get the grocery list I asked for and the watch errand I might otherwise forget. I can then update the same list and come back to it later.

## How it works

~~~mermaid
flowchart LR
    Input["Typing or local Whisper speech"] --> Peep["Peep desktop app"]
    Peep <-->|Saved notes and retrieved facts| Geniffy["Geniffy profile space"]
    Peep <-->|Question and relevant context| Model["Language model"]
    Peep --> UI["Answer or reminder on screen"]
    Schedule["Local timer queue"] --> UI
~~~

Whisper runs on the PC. Peep sends the text to the configured services for memory and answers. The Windows app keeps track of the clock and delivers timed alerts even if cloud memory is off.

## Project structure

~~~text
.
├── README.md
├── .env.example
├── .gitignore
├── docs/           Demo walkthrough, second-PC setup, and MCP evidence
├── native/         Windows microphone helper
├── scripts/        Speech setup, installer, and packaging
├── src/            Desktop app, memory calls, and reminder queue
└── tests/          Runtime, Windows UI, and Geniffy integration checks
~~~

## Run it locally

You’ll need Windows x64, Node.js 24, a Geniffy API key, and an OpenAI API key.

~~~powershell
git clone https://github.com/sayan365/PEEP.git
cd PEEP
npm ci
node node_modules/electron/install.js
npm run setup:voice
Copy-Item -LiteralPath .env.example -Destination .env
~~~

Add your keys to the local `.env`, then run `npm start`. Look for Peep in the tray. Keep your keys in `.env` and out of Git.

**Let a coding agent set it up.** Paste this into Codex, Claude Code, or another coding agent with terminal access.

> Clone https://github.com/sayan365/PEEP on Windows and follow “Run it locally.” Install the dependencies, pause so I can add my keys to the local .env, then start Peep and verify it opens.

Long speech and language switching can slow down transcription in this prototype. Typing uses the same memory flow. Run `npm test` for runtime checks or `npm run proof` with your keys for the cross-session Geniffy check. [Build and demo notes](docs/buildathon.md)

## Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React and TypeScript |
| Backend | Electron main process and a local reminder queue |
| AI model | Configurable OpenAI chat model and local Whisper.cpp for speech |
| Memory | Geniffy TypeScript SDK |

[MIT License](LICENSE) for Peep’s code. Dependencies and speech models retain their own licenses.

## Team

| Name | Role | GitHub |
| --- | --- | --- |
| Sayan Das | I built and tested Peep | [@sayan365](https://github.com/sayan365) |

## Submission checklist

- [x] The walkthrough covers save, return, retrieve, and continue
- [x] Geniffy is part of the core flow, with code links and developer MCP evidence above
- [ ] Final three-minute video and slides PDF linked
- [x] `.env.example` is included and keys stay outside Git
- [ ] Developer feedback form submitted

[Rulebook and checklist](https://www.buildathon.studio1hq.com/rulebook#checklist) · [Official README template](https://www.buildathon.studio1hq.com/brand-kit#github)

---

<p align="center">Built at <a href="https://www.buildathon.studio1hq.com">Buildathon 2026</a> by Studio1 · Memory by <a href="https://geniffy.com">Geniffy</a></p>
