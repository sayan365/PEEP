# What to show the judges

**Peep remembers a promise across sessions and brings it back when a later conversation makes it useful.** The person who made the promise should be able to see what changed and where the information came from.

The [Studio1 rulebook](https://www.buildathon.studio1hq.com/rulebook) allocates 30% to Geniffy depth, 20% each to technical execution and impact, and 15% each to the live memory demonstration and UX/creativity. [PS-06](https://www.buildathon.studio1hq.com/problem-statements) asks for a real user and a meaningful dependency on memory. Get permission before naming someone in a public README. [Event details](https://www.buildathon.studio1hq.com/) and [templates](https://www.buildathon.studio1hq.com/brand-kit) should be checked at handoff.

## The three-minute demonstration

1. Use a fresh demo profile. Save two separate purchases. Arm “Next time I mention going to the market, remind me to collect my repaired watch.” Wait for learning in Memories.
2. Quit and restart. Say “I'm heading out for groceries. What do I need to buy?” Show both purchases and the watch prompt. Open the full view manually to show why it fired and which sources support the answer. Repeat the question to demonstrate one-shot delivery.
3. Correct a specific learned fact through Memories, wait for learning, and ask “What changed?” Show a real replacement if Geniffy recorded one. Rehearse with the exact data before recording. Never substitute a staged answer if there is no record.
4. Disable memory. Personal recall and contextual triggers lose their evidence. The local clock can still deliver an existing alarm. Re-enable memory.

## Evidence and boundaries

Peep uses a profile-scoped [briefing](https://docs.geniffy.com/api/briefing), [recall](https://docs.geniffy.com/api/recall), learned facts, source links and the SDK change feed. The local queue tracks delivery. The language model evaluates the meaning of an utterance against eligible learned conditions. No local searchable notebook supplies the answers.

The [live change test](../tests/changes.ts) uses two fictional commitments in a disposable space. The SDK returned a Saturday morning promise and a Monday noon replacement with a source. A paired result described the retired plan in the new field, so Peep filters common retired wording. This is a heuristic. The quick answer shows the latest matching recorded replacement, never a complete version snapshot. A whole-source shopping edit produced no change event in one trial. The intentions query also returned no rows for our sample promises. Keep the contextual watch as the primary demo. See [correction semantics](https://docs.geniffy.com/correct-and-forget) for the distinction between fixing bad data and recording a new decision.

Avoid claiming exclusive history support. [Zep](https://help.getzep.com/v4/facts) also models changes over time. The important test is whether removing Geniffy breaks this product's central experience.

## PRD readiness

| Area | Current state |
| --- | --- |
| Windows experience | Tray, shortcuts, local English push-to-talk, typed fallback, quick replies, detailed review, startup task and portable package implemented. Physical sleep, reboot and shortcut behavior across machines still need acceptance testing. |
| Memory and answers | Structured capture, combined shopping recall, clarification, source review, edit, append, fact deletion, short chat and latest recorded replacement implemented. Search is bounded. No general rollback. |
| Reminders | Persistent time alerts, conflicts, reschedule, snooze, done, chime, resume reconciliation and conversational triggers implemented. Test with real users under varied speech and network conditions. |
| Optional scope | Save confirmations can be spoken. Answers stay on screen. Mixed-language voice, diagrams, whole-profile erase and separate package extraction remain open. |
| Submission | Refresh the earlier video with these changes. Confirm real user consent, feedback, official templates, license, public repository and submission forms. See [demo checklist](demo.md). |
