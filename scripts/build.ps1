$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$net=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319'
$dest=Join-Path $project 'dist\appshot-ctrl'
$cache=Join-Path $project 'dist\build'
$originalTemp=$env:TEMP
$originalTmp=$env:TMP
try {
    foreach ($dir in @($cache,$dest,"$dest\sidecars\capture")) {
        [void][IO.Directory]::CreateDirectory($dir)
    }
    $env:TEMP=$cache
    $env:TMP=$cache
    $program=Join-Path $dest 'sidecars\capture\Appshot.exe'
    $flags=@('/nologo','/codepage:65001','/target:exe','/platform:x64','/optimize+',"/out:$program",'/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:System.Web.Extensions.dll')
    foreach ($lib in @('UIAutomationClient','UIAutomationTypes','WindowsBase')) {$flags+="/r:$net\WPF\$lib.dll"}
    foreach ($lib in @('System.Runtime','System.Runtime.WindowsRuntime','System.Runtime.InteropServices.WindowsRuntime','System.Threading.Tasks','System.Collections')) {$flags+="/r:$net\$lib.dll"}
    foreach ($lib in @('Foundation','Media','Graphics','Storage','Globalization')) {$flags+="/r:$env:WINDIR\System32\WinMetadata\Windows.$lib.winmd"}
    $sources=@((Join-Path $project 'vendor\CredentialRedactor.cs'))+(Get-ChildItem -LiteralPath "$project\src" -File -Filter '*.cs').FullName
    & "$net\csc.exe" @flags @sources
    if($LASTEXITCODE -ne 0){throw 'Appshot build failed.'}
    foreach ($file in @('plugin.json','sidecars\capture\sidecar.json','sidecars\capture\main.mjs','sidecars\capture\card.js','sidecars\capture\panel.js','sidecars\capture\snapshot.py','LICENSE','vendor\LICENSE')) {
        $src=Join-Path $project $file
        if ($file -eq 'vendor\LICENSE'){$file='LICENSE.windows-appshots'}
        Copy-Item -LiteralPath $src -Destination (Join-Path $dest $file) -Force
    }
    Write-Output "Built $program"
}finally{$env:TEMP=$originalTemp;$env:TMP=$originalTmp}
