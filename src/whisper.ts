import { spawn } from "node:child_process";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { Notice } from "./memory";

export const voiceLanguages = ["auto", "en", "bn", "hi"] as const;
export type VoiceLanguage = (typeof voiceLanguages)[number];
const bengaliModel = "ggml-bengaliai-whisper-medium-q5_0.bin";

// whisper-cli accepts WAV on stdin. Pad the edges so the last word has a tail.
export function wav(pcm: Buffer) {
  if (!pcm.length || pcm.length > 1024000 || pcm.length % 2)
    throw new Notice("Invalid microphone clip.");
  const data = Buffer.alloc(44 + 3200 + pcm.length + 9600);
  data.write("RIFF", 0);
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(16000, 24);
  data.writeUInt32LE(32000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(data.length - 44, 40);
  pcm.copy(data, 44 + 3200);
  return data;
}
export function parseTranscript(output: string) {
  const segments: { text: string; tokens: { text: string; p: number }[] }[] =
    JSON.parse(output).transcription;
  const text = segments
    .map((s) => s.text.trim())
    .join(" ")
    .trim();
  const tokens = segments
    .flatMap((s) => s.tokens)
    .filter(
      (t) =>
        !t.text.startsWith("[_") && /[\p{L}\p{M}\p{N}\uFFFD]/u.test(t.text),
    );
  const confidence =
    tokens.reduce((sum, t) => sum + t.p, 0) / Math.max(tokens.length, 1);
  if (
    !tokens.length ||
    !text ||
    /^\[.*\]$|^\(.*\)$|^thank(s| you) for watching[.!]?$/i.test(text)
  )
    throw new Notice("No clear speech. Please try again.");
  return {
    text,
    uncertain: confidence < 0.57 || tokens.some((t) => t.p < 0.08),
  };
}
export async function transcribe(
  base64: string,
  language: VoiceLanguage = "auto",
  signal?: AbortSignal,
): Promise<ReturnType<typeof parseTranscript>> {
  const root = join(__dirname, "../whisper");
  const bn = join(root, bengaliModel);
  const hasBengali = existsSync(bn);
  const model = join(
    root,
    language === "en" && existsSync(join(root, "ggml-small.en-q5_1.bin"))
      ? "ggml-small.en-q5_1.bin"
      : "ggml-small-q5_1.bin",
  );
  const input = wav(Buffer.from(base64, "base64"));
  async function transcribeBengali() {
    const result = parseTranscript(
      await whisper(root, bn, "bn", input, true, signal),
    );
    return {
      ...result,
      uncertain: result.uncertain || !/\p{Script=Bengali}/u.test(result.text),
    };
  }
  if (language === "bn" && hasBengali) return transcribeBengali();
  const fastModel = join(root, "ggml-base-q5_1.bin");
  const fast =
    (language === "auto" || language === "en") && existsSync(fastModel);
  const output = await whisper(
    root,
    fast ? fastModel : model,
    language,
    input,
    language === "auto",
    signal,
  );
  const detected = JSON.parse(output).result?.language;
  if (
    language === "auto" &&
    hasBengali &&
    (detected === "bn" || detected === "as")
  )
    return transcribeBengali();
  if (fast) {
    try {
      const result = parseTranscript(output);
      if (!result.uncertain && (language === "en" || detected === "en"))
        return result;
    } catch (error) {
      if (!(error instanceof Notice)) throw error;
    }
    return parseTranscript(
      await whisper(root, model, language, input, language === "auto", signal),
    );
  }
  return parseTranscript(output);
}

function whisper(
  root: string,
  model: string,
  language: VoiceLanguage,
  input: Buffer,
  noTimestamps = false,
  signal?: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      join(root, "Release/whisper-cli.exe"),
      [
        "-m",
        model,
        "-l",
        language,
        "-ojf",
        "-of",
        "-",
        "-np",
        "-ng",
        ...(model.endsWith("ggml-base-q5_1.bin")
          ? [
              "-ac",
              String(
                Math.min(
                  1500,
                  Math.max(384, Math.ceil(input.length / 640) + 160),
                ),
              ),
              "-bo",
              "1",
              "-nf",
            ]
          : []),
        ...(noTimestamps ? ["-nt"] : []),
        "-t",
        "5",
        "-bs",
        model.endsWith("ggml-base-q5_1.bin") ? "1" : "3",
        "-f",
        "-",
      ],
      {
        windowsHide: true,
        signal,
        timeout: 60000,
        env: { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP },
      },
    );
    let output = "";
    const fail = () =>
      reject(
        new Notice("Local Whisper unavailable. Check model installation."),
      );
    proc.stdout.setEncoding("utf8").on("data", (chunk) => (output += chunk));
    proc.stderr.resume();
    proc.on("error", fail);
    proc.stdin.on("error", fail);
    proc.on("close", (code) => {
      if (code !== 0) return fail();
      resolve(output);
    });
    proc.stdin.end(input);
  });
}
