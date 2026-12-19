# Share Peep memory across two Windows PCs

Peep stores notes in Geniffy. Each install points to a space named `peep_user_<profile>`. The `profile` part is a random ID saved locally. Linking the same profile on two PCs gives both installs access to the same learned notes through Geniffy.

## Link a fresh second install

1. Set up Peep on the second PC with a Geniffy key from the same account that can access the original space. Enter your key locally in `.env`.
2. Start Peep once on each PC, then quit both from the tray. On each PC, open `%APPDATA%\peep-desktop\queue.json` in a text editor. Keep a local backup of the second PC's file.
3. Copy the value of `profile` from the first PC and replace only the `profile` value in the second PC's file. Leave both local queues intact.
4. Start Peep again. Save a note on the first PC, wait until its source is learned in **Memories**, then ask about it on the second.

Use a fresh second profile so its existing reminders don't refer to a different space. If the second PC already has its own notes, changing its profile switches which space it reads and writes. The old notes remain in their original space and are accessible again by restoring the original profile ID.

Corrections to shared notes affect both PCs. Timed alarms, contextual reminder delivery, and snooze status remain local. Keep your keys and queue backups private. [Where the space name is set](../src/memory.ts)
