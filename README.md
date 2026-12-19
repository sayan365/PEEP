# Peep

**Tell Peep once. Ask again when you need it.**

A Windows tray app for shopping lists, errands, and little promises. Hold **Ctrl + Space** to talk, or press **Ctrl + Shift + Space** to type.

I built Peep because I kept writing things down and forgetting to look them up. I wanted to say “remember this” without leaving what I was doing, then ask in my own words later.

<p align="center">
  <img src="docs/peep-quick-view.png" alt="Peep's quick view showing a four-item shopping list" width="232">
</p>

## Try this

1. **Save.** “Remember to buy milk, eggs, and potatoes.” Then say “Next time I mention going to the market, remind me to pick up my watch.”
2. **Return.** Quit Peep and open it again.
3. **Retrieve.** “I’m heading out for groceries. What do I need?” Peep brings back the list and the watch reminder. You didn’t have to ask about the watch.
4. **Continue.** “Add bread to that list.” Review the edit and ask for the list again.

You can do this with the keyboard, too. [Three-minute walkthrough](docs/demo.md)

## Why Peep needs memory

The useful moment is the second conversation. “I’m heading out for groceries” gives Peep a reason to bring back something you said earlier about the market.

Geniffy saves and learns the note in your own space. Every time Peep needs to answer from memory, it asks Geniffy for a briefing and relevant facts first. The same space is there when you restart Peep. Turn memory off and Peep can still ring a timer, but it loses the list and the context that brings up the watch. [Save, recall and corrections](src/assistant.ts) · [Geniffy space and search](src/memory.ts)

I also used Geniffy through Codex during the build to save and retrieve project decisions. [Developer MCP evidence](docs/mcp.md)

### One memory across two PCs

You can link a second Windows PC to the same Geniffy space. Save a list on one PC, then ask for it on the other once Geniffy has learned it. Both installs need a Geniffy key with access to **the same space** and the **same Peep profile ID**. Reusing a key alone leaves each fresh install in its own space. Scheduled alarms, snoozes, and delivery status live on the PC where you set them. [Link a second PC](docs/shared-memory.md)

## Run it on Windows

You’ll need Windows x64, Node.js 24, a Geniffy API key, and an OpenAI API key. Audio stays on your PC. Peep sends text to the configured services for memory and answers.

~~~powershell
npm ci
node node_modules/electron/install.js
npm run setup:voice
Copy-Item -LiteralPath .env.example -Destination .env
~~~

Put your keys in the local `.env`, then run `npm start`. Look for Peep in the tray. For an installed Start menu app, quit Peep, run `npm run package:win`, then run `powershell.exe -NoProfile -File .\scripts\install-windows.ps1`.

### Let a coding agent set it up

Copy this into Claude Code, Codex, or another coding agent with terminal access.

> Clone https://github.com/sayan365/PEEP on Windows and follow “Run it on Windows” in the README. Run the setup for me, pause so I can add my keys to the local .env, then start Peep and verify it opens.

### The two shortcuts

- **Hold Ctrl + Space** to speak. Release to send. The transcript appears as Peep picks up phrases.
- **Ctrl + Shift + Space** opens the full view for typing, reviewing edits, and managing reminders.

This is the Buildathon prototype. Long speech and language switching can slow down local transcription. Typing runs the same memory flow. [Known limits and build details](docs/buildathon.md)

## Buildathon

Built and tested by me, **Sayan Das**, for **Studio1 Buildathon 2026 · PS-06 Open Innovation · Path 1**. The app code in this repo was built during the online round. It uses Electron and React for the desktop app, Whisper.cpp for local speech, Geniffy for memory, and a local queue for timed alerts. [Build rules and submission checklist](https://www.buildathon.studio1hq.com/rulebook#checklist)

`npm test` checks the runtime. With your local keys set, `npm run proof` saves a fictional note, starts a fresh process, and checks recall, isolation, correction, and deletion. [Proof test](tests/proof.ts)

[MIT License](LICENSE) for Peep’s code. Dependencies and speech models retain their own licenses.
