import { transcribe, type VoiceLanguage } from "./whisper";

const bytesPerSecond = 32000;
type Result = Awaited<ReturnType<typeof transcribe>>;

// Capture never waits for inference. A single decoder processes complete
// phrases in order while the next phrase arrives from the microphone.
export class VoiceStream {
  private frames: Buffer[] = [];
  private length = 0;
  private silence = 0;
  private voiced = false;
  private overlap = false;
  private controller = new AbortController();
  private decoding = Promise.resolve();
  private failed = false;
  private result: Result = { text: "", uncertain: false };

  constructor(
    private language: VoiceLanguage,
    private decode = transcribe,
    private onTranscript?: (text: string) => void,
  ) {}

  push(frame: Buffer) {
    if (!frame.length || this.controller.signal.aborted) return;
    let peak = 0;
    for (let i = 0; i + 1 < frame.length; i += 2)
      peak = Math.max(peak, Math.abs(frame.readInt16LE(i)));
    if (peak > 400) {
      this.voiced = true;
      this.silence = 0;
    } else this.silence += frame.length;
    this.frames.push(frame);
    this.length += frame.length;
    if (!this.voiced && this.length > bytesPerSecond / 2) {
      this.length -= this.frames.shift()!.length;
      this.silence = this.length;
    }
    if (
      this.voiced &&
      this.length >= 4 * bytesPerSecond &&
      this.silence >= bytesPerSecond * 0.4
    )
      this.flush(false);
    else if (this.length >= 16 * bytesPerSecond) this.flush(true);
  }

  private flush(forced: boolean) {
    if (!this.voiced) return;
    const pcm = Buffer.concat(this.frames);
    const joinOverlap = this.overlap;
    this.overlap = forced;
    this.frames = forced ? [pcm.subarray(-bytesPerSecond)] : [];
    this.length = forced ? bytesPerSecond : 0;
    this.silence = 0;
    this.voiced = false;
    const signal = this.controller.signal;
    this.decoding = this.decoding
      .then(async () => {
        if (signal.aborted) return;
        const part = await this.decode(
          pcm.toString("base64"),
          this.language,
          signal,
        );
        if (signal.aborted) return;
        const merged = joinOverlap
          ? joinSpeech(this.result.text, part.text)
          : undefined;
        this.result = {
          text:
            merged ?? [this.result.text, part.text].filter(Boolean).join(" "),
          uncertain:
            this.result.uncertain || part.uncertain || (joinOverlap && !merged),
        };
        this.onTranscript?.(removeRepeatedPhrases(this.result.text));
      })
      .catch(() => {
        this.failed = true;
      });
  }

  async finish(tail: Buffer) {
    this.push(tail);
    this.flush(false);
    await this.decoding;
    if (!this.result.text || this.controller.signal.aborted)
      throw new Error("Empty capture");
    return {
      text: removeRepeatedPhrases(this.result.text),
      uncertain: this.failed || this.result.uncertain,
    };
  }

  cancel() {
    this.controller.abort();
    this.frames = [];
  }
}

// Whisper can emit the same clause twice within one segment. Require an
// exact adjacent match of a full phrase, so repeated single words or prices
// on different items remain intact.
export function removeRepeatedPhrases(text: string) {
  const words = text.split(/\s+/);
  const normalized = words.map(normalizeWord);
  for (let i = 0; i < words.length; i++) {
    for (
      let size = Math.min(24, Math.floor((words.length - i) / 2));
      size >= 5;
      size--
    ) {
      const phrase = normalized.slice(i, i + size);
      if (!phrase.some((word) => /\p{L}/u.test(word))) continue;
      if (
        phrase.every(
          (word, index) => word && word === normalized[i + size + index],
        )
      ) {
        words.splice(i + size, size);
        normalized.splice(i + size, size);
        i--;
        break;
      }
    }
  }
  return words.join(" ");
}

function normalizeWord(word: string) {
  return word
    .toLowerCase()
    .replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "");
}

function joinSpeech(left: string, right: string) {
  const a = left.split(/\s+/),
    b = right.split(/\s+/);
  for (let n = Math.min(12, a.length, b.length); n > 0; n--) {
    const prefix = b.slice(0, n).map(normalizeWord);
    if (
      prefix.every(
        (word, i) => word && word === normalizeWord(a[a.length - n + i]),
      )
    )
      return [...a, ...b.slice(n)].join(" ");
  }
}
