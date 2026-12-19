const {
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  existsSync,
} = require("node:fs");
const { join } = require("node:path");
const pkg = require("../package.json");
const folder = join("release", "PEEP-win-x64");
const app = join(folder, "resources", "app");
if (process.platform !== "win32" || process.arch !== "x64")
  throw Error("Build on Windows x64");
mkdirSync(app, { recursive: true });
for (const item of readdirSync("node_modules/electron/dist")) {
  cpSync(
    join("node_modules/electron/dist", item),
    join(folder, item === "electron.exe" ? "PEEP.exe" : item),
    { recursive: true },
  );
}
for (const file of [
  "dist",
  "out/main.js",
  "out/preload.js",
  "out/PeepCapture.exe",
])
  cpSync(file, join(app, file), { recursive: true });
writeFileSync(
  join(app, "package.json"),
  JSON.stringify({ name: pkg.name, version: pkg.version, main: pkg.main }),
);
cpSync(".env.example", join(folder, ".env.example"));
const licenses = [
  "react",
  "react-dom",
  "scheduler",
  "lucide-react",
  "zod",
  "dotenv",
  "geniffy",
  "chrono-node",
].map((name) => {
  const path = join("node_modules", name);
  const file = readdirSync(path).find((f) => /^license/i.test(f));
  if (!file) throw Error("Check license " + name);
  return name + "\n" + readFileSync(join(path, file), "utf8");
});
writeFileSync(join(folder, "THIRD-PARTY.txt"), licenses.join("\n\n"));
if (existsSync(join(folder, ".env")))
  throw Error("Private .env found. Never share this folder.");

const voice = join(app, "whisper");
mkdirSync(join(voice, "Release"), { recursive: true });
for (const model of [
  "ggml-base-q5_1.bin",
  "ggml-small-q5_1.bin",
  "ggml-bengaliai-whisper-medium-q5_0.bin",
])
  cpSync(join("whisper", model), join(voice, model));
for (const file of readdirSync("whisper/Release")) {
  if (file === "whisper-cli.exe" || /^(ggml.*|whisper)\.dll$/i.test(file))
    cpSync(join("whisper/Release", file), join(voice, "Release", file));
}
console.log("Portable folder ready", folder);
for (const name of ["whisper-cpp", "whisper", "bengaliai-model"]) {
  cpSync(
    join("docs", name + "-LICENSE.txt"),
    join(folder, name + "-LICENSE.txt"),
  );
}
