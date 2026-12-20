# Resolve the same installation for setup, diagnostics, launch and removal.
$plugin=Join-Path $env:USERPROFILE '.gemini\config\plugins\appshot-ctrl'
$sc='sidecars\capture'
$entry=Join-Path $plugin $sc
$marker='.managed-by-antigravity-appshot'
$homeDir=Join-Path $env:LOCALAPPDATA 'Antigravity-Appshot'

# Up to v1.5.0 the loader targeted a fixed folder on a data drive. Only
# recognize that exact layout with both markers, never execute the loader.
if ((Test-Path -LiteralPath "$plugin\$marker" -PathType Leaf) -and
    (Test-Path -LiteralPath "$entry\main.mjs" -PathType Leaf)) {
    $loader=[IO.File]::ReadAllText("$entry\main.mjs")
    if ($loader -match '^import [''"]file:///([a-z]):/Antigravity/Appshot/sidecars/capture/main\.mjs[''"];\s*$') {
        $legacy=$Matches[1]+':\Antigravity\Appshot'
        if (!(Test-Path -LiteralPath "$legacy\$marker" -PathType Leaf)) {
            throw 'The previous Appshot installation is unavailable. Reconnect its drive and retry.'
        }
        $homeDir=$legacy
    }
}
$runtime=Join-Path $homeDir $sc

function Test-AntigravityDesktop([string]$path) {
    if (!$path -or $path -notmatch '^[A-Za-z]:\\.+\\Antigravity\.exe$' -or
        !(Test-Path -LiteralPath $path -PathType Leaf)) {return $false}
    $signature=Get-AuthenticodeSignature -LiteralPath $path
    return ($signature.Status -eq 'Valid' -and $signature.SignerCertificate.GetNameInfo('SimpleName',$false) -eq 'Google LLC')
}
