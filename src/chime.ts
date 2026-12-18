// A short rising fifth with soft attacks and no repeated alarm loop.
export function ring(ctx: BaseAudioContext) {
  const start = ctx.currentTime + 0.02;
  for (const [hz, delay, volume] of [
    [523.25, 0, 0.085],
    [783.99, 0.135, 0.055],
  ]) {
    const at = start + delay;
    const tone = ctx.createOscillator();
    const envelope = ctx.createGain();
    tone.frequency.value = hz;
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(volume, at + 0.018);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + 0.58);
    envelope.gain.linearRampToValueAtTime(0, at + 0.6);
    tone.connect(envelope).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + 0.61);
  }
}

let last = -Infinity;
export async function chime() {
  const now = performance.now();
  if (now - last < 1500) return;
  last = now;
  const audio = new AudioContext();
  try {
    await audio.resume();
    ring(audio);
    await new Promise((resolve) => setTimeout(resolve, 1100));
  } finally {
    await audio.close();
  }
}
