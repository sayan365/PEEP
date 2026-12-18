const { execFileSync } = require("node:child_process");
const { join } = require("node:path");
const fs = require("node:fs");
if (process.platform === "win32") {
  const root = join(process.env.SystemRoot, "Microsoft.NET");
  const speech = join(root, "assembly", "GAC_MSIL", "System.Speech");
  const dll = join(speech, fs.readdirSync(speech)[0], "System.Speech.dll");
  fs.mkdirSync("out", { recursive: true });
  execFileSync(
    join(root, "Framework64", "v4.0.30319", "csc.exe"),
    [
      "/nologo",
      "/target:exe",
      "/out:" + join("out", "PeepVoice.exe"),
      "/reference:" + dll,
      join("native", "PeepVoice.cs"),
    ],
    { stdio: "inherit" },
  );
}
