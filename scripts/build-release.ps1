[CmdletBinding()]
param([ValidateSet('x64','arm64')][string]$Architecture = 'x64', [switch]$PortableOnly)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$target = if ($Architecture -eq 'arm64') { 'aarch64-pc-windows-msvc' } else { 'x86_64-pc-windows-msvc' }
$previousStoreBuild = $env:ITHOME_STORE_BUILD
Push-Location $root
try {
  $env:ITHOME_STORE_BUILD = $null
  if (!$PortableOnly -and [string]::IsNullOrWhiteSpace($env:TAURI_SIGNING_PRIVATE_KEY)) { throw 'Installer releases require this project''s TAURI_SIGNING_PRIVATE_KEY and TAURI_SIGNING_PRIVATE_KEY_PASSWORD. Use -PortableOnly for an unsigned portable build.' }
  if ($PortableOnly) {
    & node node_modules/@tauri-apps/cli/tauri.js build --target $target --no-bundle --ci -- --locked
  } else {
    & node node_modules/@tauri-apps/cli/tauri.js build --target $target --bundles nsis --config '{"bundle":{"createUpdaterArtifacts":true}}' --ci -- --locked
  }
  if ($LASTEXITCODE -ne 0) { throw 'Desktop build failed.' }
  $version = (Get-Content -LiteralPath 'package.json' -Raw -Encoding UTF8 | ConvertFrom-Json).version
  $output = Join-Path $root "src-tauri/target/release-assets/$Architecture"
  $stage = Join-Path $output "portable-$([guid]::NewGuid().ToString('N'))"
  New-Item -ItemType Directory -Path $stage -Force | Out-Null
  Copy-Item -LiteralPath "src-tauri/target/$target/release/ITFamily.exe" -Destination (Join-Path $stage 'ITFamily.exe')
  $notice = "ITFamily · IT之家第三方客户端（非官方）`n版本：$version`n此程序需要 Microsoft Edge WebView2 运行时。`n数据保存于当前用户的应用本地数据目录；便携包仅表示免安装。`nhttps://smileher.github.io/ITFamily/`n"
  [IO.File]::WriteAllText((Join-Path $stage '使用说明.txt'), $notice, [Text.UTF8Encoding]::new($false))
  $zip = Join-Path $output "ITFamily_${version}_${Architecture}_portable.zip"
  Compress-Archive -Path (Join-Path $stage '*') -DestinationPath $zip -Force
  $checksums = @("$((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant())  $([IO.Path]::GetFileName($zip))")
  if (!$PortableOnly) {
    $installers = @(Get-ChildItem -LiteralPath "src-tauri/target/$target/release/bundle/nsis" -Filter "ITFamily_${version}_*-setup.exe")
    if ($installers.Count -ne 1) { throw 'Expected exactly one NSIS installer for this version.' }
    $installer = Join-Path $output "ITFamily_${version}_${Architecture}_setup.exe"
    Copy-Item -LiteralPath $installers[0].FullName -Destination $installer
    Copy-Item -LiteralPath ($installers[0].FullName + '.sig') -Destination ($installer + '.sig')
    $checksums += "$((Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash.ToLowerInvariant())  $([IO.Path]::GetFileName($installer))"
  }
  [IO.File]::WriteAllLines((Join-Path $output 'SHA256SUMS.txt'), [string[]]$checksums, [Text.UTF8Encoding]::new($false))
  Write-Output $output
} finally { $env:ITHOME_STORE_BUILD = $previousStoreBuild; Pop-Location }
