# Run in Windows PowerShell in a disposable profile. Does not start the host.
param([string]$AntigravityPath="$env:LOCALAPPDATA\Programs\Antigravity\Antigravity.exe")
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$manage=Join-Path $project 'scripts\manage.ps1'
$root=Join-Path $project ("dist\build\install-"+[guid]::NewGuid().ToString('N'))
$previous=@($env:USERPROFILE,$env:LOCALAPPDATA,$env:APPSHOT_PYTHON)
$utf=New-Object Text.UTF8Encoding($false)
function Invoke-Setup {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $manage @args
    if($LASTEXITCODE -ne 0){throw "Setup failed: $args"}
}
try {
    if(!$env:APPSHOT_PYTHON){
        $py="$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe"
        if(Test-Path -LiteralPath $py){$env:APPSHOT_PYTHON=$py}
    }
    $env:USERPROFILE=Join-Path $root "Test User's profile"
    $env:LOCALAPPDATA=Join-Path $env:USERPROFILE "Data #1"
    $config=Join-Path $env:USERPROFILE '.gemini\config\config.json'
    [void][IO.Directory]::CreateDirectory((Split-Path -Parent $config))
    [void][IO.Directory]::CreateDirectory($env:LOCALAPPDATA)
    if((node -p "require('os').homedir()") -ne $env:USERPROFILE){throw 'Profile isolation failed'}
    $data='{"plugins":{"other":{"enabled":true}},"sidecars":{"other/tool":{"enabled":true}},"keep":111}'
    [IO.File]::WriteAllText($config,$data,$utf)
    . "$project\scripts\paths.ps1"
    if(!$runtime.StartsWith($root+'\') -or !$plugin.StartsWith($root+'\')){throw 'Path isolation failed'}
    Invoke-Setup -AntigravityPath $AntigravityPath
    $registered=Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
    if(!$registered.plugins.'appshot-ctrl'.enabled -or !$registered.sidecars.'appshot-ctrl/capture'.enabled){throw 'Registration failed'}
    & node --check "$entry\main.mjs"
    if($LASTEXITCODE -ne 0){throw 'Invalid generated entry'}
    $import=[IO.File]::ReadAllText("$entry\main.mjs").Trim()
    $uri=$import.Substring(7).TrimEnd(';') | ConvertFrom-Json
    if(([uri]$uri).LocalPath -ne "$runtime\main.mjs"){throw 'Invalid path escaping'}
    Invoke-Setup -Check
    $key='{"shortcut":"Ctrl+Shift+F21","newAfter60s":true}'
    [IO.File]::WriteAllText("$runtime\hotkey.json",$key,$utf)
    $hostInfo=Get-Content -LiteralPath "$runtime\host.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    $hostInfo.sound=$false
    [IO.File]::WriteAllText("$runtime\host.json",($hostInfo|ConvertTo-Json),$utf)
    Invoke-Setup -AntigravityPath $AntigravityPath
    if([IO.File]::ReadAllText("$runtime\hotkey.json") -ne $key -or
       (Get-Content -LiteralPath "$runtime\host.json" -Raw -Encoding UTF8 | ConvertFrom-Json).sound){throw 'Preferences changed on upgrade'}
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\Verify.ps1" -InstalledCopy
    if($LASTEXITCODE -ne 0){throw 'Installed file verification failed'}
    [IO.File]::WriteAllText("$runtime\keep.txt",'untouched',$utf)
    Invoke-Setup -Uninstall
    if((Test-Path -LiteralPath $plugin) -or (Test-Path -LiteralPath "$runtime\Appshot.exe") -or
       [IO.File]::ReadAllText("$runtime\keep.txt") -ne 'untouched'){throw 'Uninstall failed'}
    $result=Get-Content -LiteralPath $config -Raw | ConvertFrom-Json
    if(($result | ConvertTo-Json -Compress) -ne $data){throw 'Settings not restored'}
    Write-Host 'PASS clean profile, loader URL, install, upgrade, uninstall, unrelated files and preferences'
} finally {
    $env:USERPROFILE,$env:LOCALAPPDATA,$env:APPSHOT_PYTHON=$previous
}
