# No hotkeys, clipboard changes, desktop captures, or chat input during these checks.
param([switch]$InstalledCopy)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$dest=Join-Path $project 'dist\appshot-ctrl\sidecars\capture'
if(!(Test-Path -LiteralPath "$dest\Appshot.exe")){& "$project\scripts\build.ps1"}
foreach($name in @('card.js','panel.js','main.mjs')){
    & node --check "$dest\$name"
    if($LASTEXITCODE -ne 0){throw "Invalid script $name"}
}
$asm=[Reflection.Assembly]::LoadFrom("$dest\Appshot.exe")
$chord=$asm.GetType('AntigravityAppshot.Chord')
$state=[Activator]::CreateInstance($chord,$true)
$check=$chord.GetMethod('Check',[Reflection.BindingFlags]'NonPublic,Instance')
function Assert-Chord([bool]$left,[bool]$right,[bool]$mod,[bool]$expected){
    if($check.Invoke($state,@($left,$right,$mod)) -ne $expected){throw "Wrong chord: $left / $right / $mod"}
}
Assert-Chord $false $false $false $false
Assert-Chord $true $false $false $false
Assert-Chord $true $true $false $true
Assert-Chord $true $true $false $false
Assert-Chord $true $false $false $false
Assert-Chord $true $true $false $false
Assert-Chord $false $false $false $false
Assert-Chord $false $true $false $false
Assert-Chord $true $true $false $true
Assert-Chord $false $false $false $false
Assert-Chord $true $true $true $false
Assert-Chord $true $true $false $false
Assert-Chord $false $false $false $false
Write-Output 'PASS Ctrl chord, repeat protection, release, other modifiers'
$redactor=$asm.GetType('WindowsAppshots.CredentialRedactor')
$filter=$redactor.GetMethod('Redact',[Reflection.BindingFlags]'NonPublic,Instance')
$value=$filter.Invoke([Activator]::CreateInstance($redactor,$true),@('password=synthetic_TEST_456',$false))
if($value.Contains('synthetic_TEST_456')){throw 'Redaction failed.'}
Write-Output 'PASS text redaction'
Add-Type -AssemblyName System.Drawing
$img=New-Object Drawing.Bitmap(900,200)
$g=[Drawing.Graphics]::FromImage($img)
$font=New-Object Drawing.Font('Segoe UI',22)
$ms=New-Object IO.MemoryStream
try{
    $g.Clear([Drawing.Color]::White)
    $g.DrawString('Window example 1234',$font,[Drawing.Brushes]::Black,22,21)
    $img.Save($ms,[Drawing.Imaging.ImageFormat]::Png)
    $png=[Convert]::ToBase64String($ms.ToArray())
    $method=$asm.GetType('AntigravityAppshot.LocalText').GetMethod('Recognize',[Reflection.BindingFlags]'Static,NonPublic')
    if($method.Invoke($null,@($png,$true)) -notmatch 'example'){throw 'Windows OCR failed.'}
    Write-Output 'PASS Windows local OCR'
}finally{$ms.Dispose();$font.Dispose();$g.Dispose();$img.Dispose()}
if($InstalledCopy){
    . "$project\scripts\paths.ps1"
    $installed=$runtime
    foreach ($file in @('main.mjs','card.js','panel.js','Appshot.exe','snapshot.py')){
        if((Get-FileHash -LiteralPath "$dest\$file").Hash -ne (Get-FileHash -LiteralPath "$installed\$file").Hash){
            throw "Installed copy differs: $file"
        }
    }
    Write-Output 'PASS release matches installed files'
    $hostConfig=Get-Content -LiteralPath "$installed\host.json" -Raw -Encoding UTF8 | ConvertFrom-Json
    & $hostConfig.python -I -B -X utf8 "$PSScriptRoot\VerifySnapshot.py"
    if($LASTEXITCODE -ne 0){throw 'Snapshot file verification failed.'}
}
