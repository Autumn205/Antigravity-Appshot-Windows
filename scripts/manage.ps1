[CmdletBinding(DefaultParameterSetName='Install')]
param(
    [Parameter(ParameterSetName='Remove')][switch]$Uninstall,
    [Parameter(ParameterSetName='Status')][switch]$Check,
    [Parameter(ParameterSetName='Preferences')][switch]$OpenSettings,
    [Parameter(ParameterSetName='Run')][switch]$Launch,
    [Parameter(ParameterSetName='Install')][string]$AntigravityPath
)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
. "$PSScriptRoot\paths.ps1"
$node=(Get-Command node.exe -ErrorAction Stop).Source
$utf=New-Object Text.UTF8Encoding($false)
function Set-PluginMode([string] $action) {
    & $node "$PSScriptRoot\configure.mjs" $action
    if ($LASTEXITCODE -ne 0){throw 'Could not update Antigravity settings.'}
}
function Ensure-LocalFolder([string] $folder) {
    if (!(Test-Path -LiteralPath $folder)) { [void](New-Item -Path $folder -ItemType Directory -Force) }
    if ((Get-Item -LiteralPath $folder -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {throw "Unexpected link: $folder"}
}
function Assert-Ownership([string] $path) {
    if (Test-Path -LiteralPath $path) {
        if (!(Test-Path -LiteralPath "$path\$marker" -PathType Leaf) -or ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw "Unmanaged directory: $path"}
        foreach($subdir in @('sidecars',$sc)) {
            $sub=Join-Path $path $subdir
            if ((Test-Path -LiteralPath $sub) -and ((Get-Item -LiteralPath $sub -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {throw "Unexpected link: $sub"}
        }
    }
}
function Stop-OurHelper {
    if (!(Test-Path -LiteralPath $runtime)) {return}
    [IO.File]::WriteAllText("$runtime\paused",'paused',$utf)
    Start-Sleep -Milliseconds 1300
    for ($i=0;$i -lt 16;$i++) {
        $left=Get-Process -Name 'Appshot' -ErrorAction SilentlyContinue | Where-Object {$_.Path -eq "$runtime\Appshot.exe"}
        if(!$left){return}
        Start-Sleep -Milliseconds 250
    }
    throw 'Close Antigravity before retrying. A helper is still active.'
}
function Remove-ManagedFiles([string]$base,[string[]]$files){
    foreach ($name in $files) {
        $target=Join-Path $base $name
        if(Test-Path -LiteralPath $target -PathType Leaf){Remove-Item -LiteralPath $target -Force}
    }
    foreach ($folder in @("$base\$sc","$base\sidecars",$base)){
        if((Test-Path -LiteralPath $folder -PathType Container) -and !(Get-ChildItem -LiteralPath $folder -Force)){
            [IO.Directory]::Delete($folder,$false)
        }
    }
}
Assert-Ownership $homeDir
Assert-Ownership $plugin
if ($Check) {
    & $node "$PSScriptRoot\status.mjs" $runtime
    exit $LASTEXITCODE
}
if ($OpenSettings -or $Launch) {
    if (!(Test-Path -LiteralPath "$runtime\Appshot.exe" -PathType Leaf) -or
        !(Test-Path -LiteralPath "$entry\main.mjs" -PathType Leaf)) {throw 'Run Install.cmd first.'}
    if ($OpenSettings) {
        & "$runtime\Appshot.exe" --settings
        if ($LASTEXITCODE -ne 0) {throw 'Open Antigravity and run Check.cmd.'}
        return
    }
    if (Get-Process -Name Antigravity -ErrorAction SilentlyContinue) {
        throw 'Antigravity is already open. Save your work and fully exit it before running Start.cmd.'
    }
    $config=Get-Content -Raw -LiteralPath "$runtime\host.json" -Encoding UTF8 | ConvertFrom-Json
    $app=$config.appPaths | Where-Object {Test-AntigravityDesktop $_} | Select-Object -First 1
    if (!$app) {throw 'Could not verify the Google Antigravity desktop app. Run Install.cmd again.'}
    Write-Host 'Starting Antigravity with local debugging for this session.'
    Start-Process -FilePath $app -WorkingDirectory (Split-Path -Parent $app) -ArgumentList '--remote-debugging-port=0'
    return
}
if ($Uninstall) {
    if (!(Test-Path -LiteralPath "$homeDir\$marker") -and !(Test-Path -LiteralPath "$plugin\$marker")) {
        Write-Host 'Appshot is not installed.'
        return
    }
    Stop-OurHelper
    Set-PluginMode 'remove'
    Remove-ManagedFiles $plugin @("$sc\main.mjs","$sc\sidecar.json",'plugin.json',$marker)
    Remove-ManagedFiles $homeDir @("$sc\Appshot.exe","$sc\main.mjs","$sc\card.js","$sc\panel.js","$sc\snapshot.py","$sc\host.json","$sc\hotkey.json","$sc\status.json","$sc\paused",'LICENSE.windows-appshots','LICENSE',$marker)
    Write-Host 'Appshot uninstalled. Restart Antigravity if a disabled entry is still listed.'
    return
}
if ($AntigravityPath) {
    $apps=@($AntigravityPath)
} else {
    $apps=@("$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe","$env:ProgramFiles\Antigravity\Antigravity.exe")
    $apps+=@(Get-Process -Name Antigravity -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | ForEach-Object {$_.Path})
    if (Test-Path -LiteralPath "$runtime\host.json" -PathType Leaf) {
        $apps+=@((Get-Content -LiteralPath "$runtime\host.json" -Raw -Encoding UTF8 | ConvertFrom-Json).appPaths)
    }
}
$paths=@($apps | Select-Object -Unique | Where-Object {Test-AntigravityDesktop $_})
if(!$paths.Count){throw 'Open the signed Google Antigravity desktop app or supply -AntigravityPath with its full path.'}
& $node -e "process.exit(parseInt(process.versions.node)>=22&&typeof WebSocket==='function'?0:1)"
if($LASTEXITCODE -ne 0){throw 'Node.js 22+ is required.'}
& "$PSScriptRoot\build.ps1"
$dist=Join-Path $project 'dist\appshot-ctrl'
foreach($file in @('main.mjs','card.js','panel.js')){
    & $node --check "$dist\$sc\$file"
    if ($LASTEXITCODE -ne 0){throw "Invalid script $file"}
}
# Validate the PDF runtime before touching a working installation.
$candidates=@($env:APPSHOT_PYTHON,"$env:LOCALAPPDATA\Antigravity-Appshot-Python\Scripts\python.exe",
    "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe")
if(Get-Command Get-AppxPackage -ErrorAction SilentlyContinue){
    foreach($pkg in Get-AppxPackage -Name 'OpenAI.CodexPrimaryRuntime*' -ErrorAction SilentlyContinue){
        $candidates+=Join-Path $pkg.InstallLocation 'dependencies\python\python.exe'
    }
}
$localPython=Get-Command python.exe -ErrorAction SilentlyContinue
if($localPython -and $localPython.Source -notlike '*\Microsoft\WindowsApps\*'){$candidates+=$localPython.Source}
$python=$null
foreach($candidate in $candidates) {
    if(!$candidate -or !(Test-Path -LiteralPath $candidate -PathType Leaf)){continue}
    & $candidate -I -B "$dist\$sc\snapshot.py" --check
    if ($LASTEXITCODE -eq 0){$python=$candidate;break}
}
if(!$python){throw 'Python with ReportLab, Pillow and a Chinese system font is required. See README.md. No installation was changed.'}
if(Test-Path -LiteralPath $runtime){
    Stop-OurHelper
    Set-PluginMode 'disable'
    Start-Sleep -Milliseconds 1200
}
foreach ($folder in @($homeDir,$plugin)) {
    Ensure-LocalFolder $folder
    [IO.File]::WriteAllText("$folder\$marker",'appshot-ctrl v1',$utf)
    Ensure-LocalFolder "$folder\sidecars"
    Ensure-LocalFolder "$folder\$sc"
}
foreach($name in @('Appshot.exe','main.mjs','card.js','panel.js','snapshot.py')) {
    Copy-Item -LiteralPath "$dist\$sc\$name" -Destination "$runtime\$name" -Force
}
Copy-Item -LiteralPath "$dist\LICENSE.windows-appshots" -Destination $homeDir -Force
Copy-Item -LiteralPath "$dist\LICENSE" -Destination $homeDir -Force
$settings=@{appPaths=$paths;sound=$true;python=$python}
if(Test-Path -LiteralPath "$runtime\host.json"){
    $old=Get-Content -LiteralPath "$runtime\host.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    if($old.sound -eq $false){$settings.sound=$false}
}
[IO.File]::WriteAllText("$runtime\host.json",($settings | ConvertTo-Json -Depth 5),$utf)
$mainUri=([uri]"$runtime\main.mjs").AbsoluteUri | ConvertTo-Json -Compress
[IO.File]::WriteAllText("$entry\main.mjs","import $mainUri;"+[Environment]::NewLine,$utf)
Copy-Item -LiteralPath "$dist\$sc\sidecar.json" -Destination $entry -Force
Copy-Item -LiteralPath "$dist\plugin.json" -Destination $plugin -Force
if(Test-Path -LiteralPath "$runtime\paused"){Remove-Item -LiteralPath "$runtime\paused"}
Set-PluginMode 'enable'
Write-Host 'Appshot installed. Use the camera next to + in the chat box to set the shortcut. Default: left and right Ctrl together.'
Write-Host "Runtime: $homeDir"
Write-Host 'Close Antigravity and use Start.cmd to launch it with local debugging. Run Check.cmd to verify.'
