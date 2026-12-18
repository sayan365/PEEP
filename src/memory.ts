import { Geniffy, type Memory } from "geniffy";
export function space(profile: string) {
  if (!process.env.GENIFFY_API_KEY)
    throw new Notice("Set GENIFFY_API_KEY in .env and restart to use memory.");
  return new Geniffy({ timeout: 15000, maxRetries: 1 }).space(
    "peep_user_" + profile,
  );
}
export class Notice extends Error {}
export type Fact = { id: number; text: string; source: string; status: string };
export function fact(m: Memory): Fact {
  return {
    id: m.id,
    text: m.text,
    source: m.source?.id ?? "",
    status: m.status,
  };
}
export async function recall(mem: Geniffy, cue: string) {
  const [briefing, found, recent] = await Promise.all([
    mem.briefing({ cue }),
    mem.search(cue, { limit: 15 }),
    mem.memories.list({ limit: 25 }),
  ]);
  const facts = [
    ...new Map(
      [...found, ...recent.memories].map((m) => [m.id, fact(m)]),
    ).values(),
  ];
  return { briefing, facts };
}
