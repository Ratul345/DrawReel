# Build DrawReel. Cargo downloads and build output stay inside this folder.
# 'Continue': cargo writes progress to stderr, which must not stop the script.
$ErrorActionPreference = 'Continue'
$env:CARGO_HOME = Join-Path $PSScriptRoot '.cargo-home'
$env:CARGO_TARGET_DIR = Join-Path $PSScriptRoot 'target'
cargo build --release --manifest-path (Join-Path $PSScriptRoot 'src-tauri\Cargo.toml')
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Copy-Item (Join-Path $env:CARGO_TARGET_DIR 'release\drawreel.exe') (Join-Path $PSScriptRoot 'DrawReel.exe') -Force
Copy-Item (Join-Path $env:CARGO_TARGET_DIR 'release\drawreel-cli.exe') (Join-Path $PSScriptRoot 'drawreel-cli.exe') -Force
Write-Output "OK: $PSScriptRoot\DrawReel.exe and drawreel-cli.exe"
