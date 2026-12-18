$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path whisper | Out-Null
function Get-VerifiedPeepAsset($url,$path,$digest) {
  if (!(Test-Path -LiteralPath $path)) {
    curl.exe -fsSL --retry 2 -o "$path.download" $url
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash "$path.download").Hash -ne $digest) { throw "Download failed verification for $path" }
    Move-Item -LiteralPath "$path.download" -Destination $path
  }
  if ((Get-FileHash $path).Hash -ne $digest) {throw "Checksum mismatch for $path"}
}
Get-VerifiedPeepAsset 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip' 'whisper/cli.zip' 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b'
Get-VerifiedPeepAsset 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en-q5_1.bin' 'whisper/ggml-small.en-q5_1.bin' 'bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30'
Expand-Archive -Force -LiteralPath whisper/cli.zip -DestinationPath whisper
