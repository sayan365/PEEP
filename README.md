# PEEP

![Studio1 Buildathon 2026](https://www.buildathon.studio1hq.com/brand-kit/readme-banner.jpg)

PEEP is a Windows tray assistant that captures errands and brings them back when they matter. Save “Pick up my repaired watch next time I go to the market.” Later, ask what you need to buy before heading out. PEEP recalls the shopping list and surfaces the watch reminder.

**Studio1 Buildathon 2026 · Path 1 · PS-06 Open Innovation**

## Demo

The three-minute walkthrough uses a fresh profile, fictional errands, and live Geniffy calls. It shows **save → return → retrieve → continue**. The app learns a shopping note and a contextual reminder, restarts, recalls both, then updates the list. The demo uses typed input so the memory flow is reproducible. [Demo and judging walkthrough](docs/demo.md)

## Problem and user

People capture errands while working and forget to look them up when plans change. Sayan Das built and tested PEEP to handle his shopping lists and reminders from a keyboard shortcut while working at his computer. The demo tests whether PEEP can surface a relevant reminder in a later conversation without the user remembering its exact wording.

## Built on and with Geniffy

The app saves real interactions through the TypeScript SDK and gives each local profile its own Geniffy space. On a later turn, it retrieves a briefing and relevant learned facts before answering. The context reminder depends on those learned facts, and the local queue records whether it has already appeared. [Memory and profile code](src/memory.ts) · [Save, recall and edit code](src/assistant.ts)

Codex used Geniffy MCP during development to save and retrieve project decisions. [MCP verification and Dev workflow](docs/mcp.md)

## Buildathon scope

The Git history records the project build on December 18–19 during the online round. PEEP uses Electron, Whisper.cpp and Geniffy’s SDK as dependencies. Shortcuts, typed memory, context reminders, correction and local timers are demo-ready. Microphone quality and latency vary by language, clip length and hardware. The current build is a Windows prototype.

## How it works

```mermaid
flowchart LR
    Input["Keyboard or local speech"] --> App["Electron main process"]
    App <-->|Save and retrieve| Memory["Geniffy user space"]
    App -->|Grounded request| Model["Configured language model"]
    Model --> App
    Queue["Local reminder queue"] <--> App
    App --> Overlay["Answer or reminder"]
```

| Directory | Contents |
| --- | --- |
| [`src/`](src/) | App, local queue, speech and Geniffy integration |
| [`native/`](native/) | Windows microphone helper |
| [`scripts/`](scripts/) | Build, model setup and Windows packaging |
| [`tests/`](tests/) | Runtime, Windows UI and live integration checks |
| [`docs/`](docs/) | Demo walkthrough and MCP evidence |

## Team and submission materials

Sayan Das is the project creator and hands-on tester. The cross-session example and hands-on tests cover the initial use case. Broader adoption and voice latency measurements are pending.

 - [x] Source code, local setup and `.env.example`
 - [x] Geniffy integration and developer MCP evidence linked above
 - [x] Four-step [demo walkthrough](docs/demo.md)
 - [ ] Video and presentation for the final submission
 - [ ] Organizer submission and [developer feedback form](https://forms.gle/mLqomeCAViCzQPEN7)

See the [official rulebook](https://www.buildathon.studio1hq.com/rulebook#checklist) and [brand kit](https://www.buildathon.studio1hq.com/brand-kit#github).

## Try it on Windows x64

For everyday use, build with `npm run package:win` after setup and run `powershell.exe -NoProfile -File .\scripts\install-windows.ps1`. Quit other PEEP instances first. The installer places PEEP under your local Programs folder, adds **PEEP** to Start and registers a per-user Windows task. It starts quietly on sign-in, unlock and resume, including on battery. It never wakes the computer. Quit ends the current session. Disable the **PEEP -** task for your account in Task Scheduler to stop automatic starts.

The installed app uses your existing profile and points to the original project .env. Keep that file in place. To update, quit PEEP from the tray, rebuild and rerun the installer. Use Start to open the full composer manually.

With the project already built, double-click **Open PEEP.cmd**. For a fresh checkout use Node 24, npm and Windows with the .NET Framework 4.x desktop speech components. Voice uses the local multilingual Whisper small model and a BengaliAI fine-tuned medium model for Bengali. In Settings, choose Auto-detect, English, Bengali, or Hindi. The setup step downloads the model and the Windows x64 CPU runtime and checks their hashes.

```powershell
npm ci
node node_modules/electron/install.js
npm run setup:voice
Copy-Item .env.example .env
# Fill in the local .env before launching
npm start
```

Use your own Geniffy key and an OpenAI key for the configured model. A compatible HTTPS endpoint must support strict JSON schema, chat completions and temperature zero. API usage may cost money. Restart after changing credentials. Without credentials, local typed timers still work. The app normally launches in the tray. Use the tray menu to quit fully.

| Gesture | Result |
| --- | --- |
| Hold Ctrl + Space | Speak once the top-center mascot appears. Release either key to process. A clear new note saves automatically. “Okay, done, bye” dismisses. |
| Ctrl + Shift + Space | Open the full composer. Press Enter to send. The microphone button asks you to review before sending. |
| Escape | Hide the full view. Pending confirmations remain available. |
| Tray | Open PEEP, Upcoming reminders, Memories, Settings or Quit. |

Settings lets you change the hold chord to Ctrl plus a function key, adjust the full shortcut, turn on spoken save confirmations or disable cloud memory. Some keyboard layouts reserve Ctrl + Space. Windows does not generally expose Fn as a shortcut. See [Microsoft’s keyboard guidance](https://learn.microsoft.com/en-us/windows/powertoys/keyboard-manager). No registration outside PEEP is needed. The app must be running.

The quick wave uses actual audio levels. Simple “Remember to buy…” notes skip model classification when there are no pending context reminders. The [quick-note handler](src/quick-note.ts) uses a unique external ID to check whether Geniffy accepted a write after a lost response. On a save error, the full composer holds an unsent draft in memory. Open it with the full shortcut and check Memories before retrying. A low-confidence result asks you to try again without sending it. Quick answers stay for 7–24 seconds depending on reading length. Hover over the mascot or answer to pause. Moving away leaves at least three seconds. The overlay lets clicks through. A clear new voice reminder is scheduled and confirmed in the quick overlay. Edits, deletions, ambiguous schedules and conflicts still prompt for review. For these, the compact overlay prompts you to open the full view manually. Release never opens it automatically. Timed reminders have a single soft two-note sound. Preview or mute it under Settings. Acknowledgement means Geniffy accepted a source. Check **Memories → Recent sources** for actual learning status. Refresh to see updates. Only an explicit later PEEP turn can trigger a contextual reminder. There is no screen, location or background microphone monitoring.

## Quick questions

Try “Hey, save this for me. I have to buy two lemons and rice.” Add a separate shopping note, then ask “What do I have to buy?” The quick view shows up to seven items. Open the full shortcut for longer lists and evidence. “What changed?” reads the latest recorded replacement. See [buildathon evidence and limitations](docs/buildathon.md).

Short questions work with the configured language service and memory enabled. Try “What does map do in JavaScript?” then “Show me a tiny example.” Peep includes the previous general exchange in the next model request for up to two minutes. It does not save chat as notebook entries. It cannot see your screen. General answers use a model without live search or a code runner.

For a Bengali microphone trial, say “মনে রেখো, আমাকে দুইটা লেবু আর এক কেজি চাল কিনতে হবে।” Then ask “আমাকে কী কী কিনতে হবে?” To test a timed reminder, say “কাল সকাল দশটায় রাহুলকে ফোন করার কথা মনে করিয়ে দিও।” The quick view shows the scheduled time. Open Upcoming to manage it. A conflict still asks for review. Hindi and Hinglish also use the same voice shortcut. Common spoken time patterns are supported.

## Where Geniffy is used

- [Profile and recall](src/memory.ts) binds the official SDK to a random per-installation space. The same local queue file retains that ID after restart. Every AI turn starts with a briefing, a search and recent facts. The app has no local searchable notebook. A graceful quit or restart clears the in-memory draft.
- [Assistant](src/assistant.ts) checks real IDs and handles add, source readiness, targeted correction, forget, note replacement and schedule changes. A note can yield many facts. App-owned lists and meetings use external IDs for whole-source updates. Review the complete replacement before confirming. Keep unrelated lists in separate notes. Forget removes the selected fact and cancels linked alerts. Other facts and the original source may remain.
- [AI adapter](src/ai.ts) sends the submitted text, briefing and selected facts to the configured model. A separate relevance check compares the new utterance to each eligible learned condition retrieved from Geniffy. Zod constrains responses. Only main-process code can execute an action.
- [Queue](src/runtime.ts) stores times, revisions, delivery status and minimal display data in a per-user atomic JSON file. The main process checks every 500 ms, on startup and on resume. Matching start times prompt a choice. Durations are outside this parser. Specify the date and AM or PM. Meetings default to a ten-minute lead. The confirmation offers an at-start alternative.
- [Windows shell](src/main.ts), [isolated preload](src/preload.ts), [quick mode](src/quick.ts), [local speech](native/PeepVoice.cs) and [React overlay](src/ui.tsx) keep credentials and disk access outside the renderer. The speech helper checks only the registered chord during capture and stops after 90 seconds in hold-to-talk mode. Audio is processed locally at pauses while you speak. Continuous speech uses overlapping segments, with uncertain joins sent to draft review. No recording is written. The [local transcriber](src/whisper.ts) pipes mono audio in memory to [whisper.cpp](https://github.com/ggml-org/whisper.cpp) with [small-q5_1](https://huggingface.co/ggerganov/whisper.cpp). Transcription can take several seconds on CPU. Auto-detect checks each segment. Completed phrases appear in the live transcript while you hold the shortcut and clear when you release it. Short or mixed-language clips may work better with an explicit language. Bengali uses the [BengaliAI Whisper medium fine-tune](https://huggingface.co/bengaliAI/tugstugi_bengaliai-asr_whisper-medium) in [GGML Q5 format](https://huggingface.co/winshades/bengaliai-whisper-medium-ggml), under Apache 2.0. Bengali mode can take longer on CPU. Set Hindi replies to Hinglish (Latin letters) or Devanagari in Settings. It uses a heuristic confidence threshold and can still make mistakes. Submitted **text** goes to the configured services.
- [Codex MCP evidence](docs/mcp.md) and [filtered real briefing output](docs/mcp-recall.json) document separate project memory. This does not supply app credentials. See the [SDK](https://docs.geniffy.com/sdks/typescript), [MCP tools](https://docs.geniffy.com/mcp/tools) and [correction semantics](https://docs.geniffy.com/correct-and-forget).

## Limits and recovery

This is a single-user BYOK prototype. The local queue and history are plaintext in Electron userData under the Windows profile. Treat them as private. Do not share .env, test directories or local profile files. Do not delete the queue to reset memory, as that breaks the link to the existing remote profile. There is no full account erase UI.

Existing alarms can fire offline. Memory-off mode blocks personal recall and creates explicitly local timers. An online service error is surfaced. Check Memories before retrying an uncertain save. Remote edits occur before local replacement. Network failure usually leaves the previous schedule in place. A crash or disk failure between the two can require manual reconciliation. Review both Upcoming and Memories after an interrupted edit.

Late alarms are shown once on return, without expiration. No wake-from-sleep or powered-off guarantee. Locked sessions defer new delivery. A showing attempt is persisted before presentation, then acknowledged after render. An interrupted attempt can replay on restart. Done completes the alert, Dismiss acknowledges it, Snooze sets a new five-minute due time. A delivered context alert can be re-armed under Upcoming. Recall is bounded to recent facts and search matches. Semantics, speech accuracy and learning latency vary. Use typed input if a microphone is unavailable. No medical or safety-critical use.

## Checks and release

```powershell
npm test
npm run smoke
npm run proof
npm run live
node --import tsx tests/speech-live.ts
node --import tsx tests/natural.ts
node --import tsx tests/changes.ts
node --import tsx tests/chat.ts
npm run package:win
```

Quit other PEEP instances before desktop tests so Windows can register the shortcuts. Smoke launches a separate local test profile and takes about 80 seconds. Proof, live and speech-live use real services with synthetic data and attempt cleanup in fresh spaces. [Proof](tests/proof.ts) relaunches Node before search. [Live](tests/live.ts) exercises the grocery, context and meeting flows. [Desktop](tests/desktop.spec.ts) checks the Windows UI and speech helper. [Demo script and release checklist](docs/demo.md) include the video instructions.

The portable package is unsigned. Keep its folder intact, copy .env.example to .env next to PEEP.exe on your device and enter your own keys, or supply them in the process environment. Never redistribute the configured folder. Build from a clean checkout for release.

## License

PEEP’s original code is available under the [MIT License](LICENSE). Third-party packages and model weights retain their own licenses.
