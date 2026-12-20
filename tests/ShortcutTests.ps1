# Windows PowerShell 5.1. Real RegisterHotKey + isolated controls; no injected keystrokes.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$project=Split-Path -Parent $PSScriptRoot
$asm=[Reflection.Assembly]::LoadFrom("$project\dist\appshot-ctrl\sidecars\capture\Appshot.exe")
$keys=$asm.GetType('AntigravityAppshot.Shortcut')
$manager=$asm.GetType('AntigravityAppshot.ShortcutHost')
$window=$asm.GetType('AntigravityAppshot.ShortcutDialog')
$flags=[Reflection.BindingFlags]'NonPublic,Instance'
$static=[Reflection.BindingFlags]'NonPublic,Static'
$parse=$keys.GetMethod('Parse',$static)
function Read-Binding([string]$name){ $parse.Invoke($null,@($name)) }
function Set-Binding($receiver,$shortcut,[bool]$persist){ $manager.GetMethod('Apply',$flags).Invoke($receiver,@($shortcut,$persist)) }
foreach($n in @('DualCtrl','Ctrl+Shift+J','Alt+7','Ctrl+Alt+Shift+9','F6','Shift+F17','Ctrl+F24')){
    if(!(Read-Binding $n)){throw "Rejected $n"}
}
foreach($n in @('Alt+F4','Ctrl+C','Ctrl+V','Ctrl+X','Ctrl+Shift+V','F12','J','Shift+A','Shift+4','Ctrl+Ctrl+J','Ctrl+','Alt+Tab','Ctrl+F12','F25','Alt+Alt','Ctrl+F01')){
    if(Read-Binding $n){throw "Accepted $n"}
}
Write-Output 'PASS supported, reserved, clipboard and plain typing combinations'
$folder="$project\dist\build"
$path=Join-Path $folder ("test-keys-"+[guid]::NewGuid().ToString('N')+'.json')
$script:count=0
$script:label=''
$onKey=[Action]{$script:count++}
$onChanged=[Action[string]]{param($name) $script:label=$name}
function New-KeyManager([string]$file){
    [Activator]::CreateInstance($manager,$flags,$null,@($file,$onKey,$onChanged),$null)
}
function Save-PanelPreview($form,[string]$name){
    if($env:APPSHOT_UI_CHECK -ne '1'){return}
    $bmp=New-Object Drawing.Bitmap($form.Width,$form.Height)
    try{
        $form.DrawToBitmap($bmp,[Drawing.Rectangle]::FromLTRB(0,0,$bmp.Width,$bmp.Height))
        $bmp.Save("$folder\$name.png",[Drawing.Imaging.ImageFormat]::Png)
    }finally{$bmp.Dispose()}
}
$first=New-KeyManager $path
$second=New-KeyManager $path
$bad=New-KeyManager "$path\bad.json"
$sample=Read-Binding 'Ctrl+Shift+F21'
$dual=Read-Binding 'DualCtrl'
try {
    if($manager.GetMethod('LoadShortcut',$flags).Invoke($first,$null)){throw 'Default failed.'}
    $auto=$manager.GetProperty('NewAfter60s',$flags)
    if($auto.GetValue($first)){throw 'Should stay in the current chat by default.'}
    if($manager.GetMethod('ApplyOptions',$flags).Invoke($first,@($sample,$true,$true))){throw 'Unable to register isolated test key.'}
    $before=Get-Content -LiteralPath $path -Raw
    if(!(Set-Binding $second $sample $true)){throw 'Global conflict ignored.'}
    if((Get-Content -LiteralPath $path -Raw) -ne $before){throw 'Conflict changed configuration.'}
    if(!(Set-Binding $bad (Read-Binding 'Alt+Shift+F22') $true)){throw 'Save failure ignored.'}
    if(Set-Binding $second (Read-Binding 'Alt+Shift+F22') $false){throw 'Registration not rolled back.'}
    $id=$manager.GetField('activeId',$flags).GetValue($first)
    $message=[Windows.Forms.Message]::Create($first.Handle,0x312,[IntPtr]$id,[IntPtr]((132 -shl 16) -bor 6))
    [void]$manager.GetMethod('WndProc',$flags).Invoke($first,@($message))
    if($script:count -ne 1){throw 'Dispatch failed'}
    $first.Dispose()
    if($manager.GetMethod('LoadShortcut',$flags).Invoke($second,$null)){throw 'Restore failed.'}
    if($script:label -ne 'Ctrl + Shift + F21' -or !$auto.GetValue($second)){throw 'Wrong restored shortcut or target.'}
    if($manager.GetField('clock',$flags).GetValue($second).Enabled){throw 'Custom key still polling.'}
    $dialog=[Activator]::CreateInstance($window,$flags,$null,@($second),$null)
    try{
        if($dialog.ShowInTaskbar){throw 'Standalone settings must not add a taskbar button.'}
        if(!$dialog.Controls['after60'].Checked -or $dialog.Controls['current'].Checked){throw 'Saved target not selected.'}
        $dialog.Controls['current'].Checked=$true
        if($dialog.Controls['after60'].Checked){throw 'Target is not exclusive.'}
        $window.GetMethod('SetRecording',$flags).Invoke($dialog,@($true))
        $record=$window.GetMethod('Record',$flags)
        [void]$record.Invoke($dialog,@([Windows.Forms.Keys]'Control,V'))
        if(!$window.GetField('recording',$flags).GetValue($dialog)){throw 'Clipboard shortcut accepted.'}
        [void]$record.Invoke($dialog,@([Windows.Forms.Keys]'Control,Shift,J'))
        if($window.GetField('record',$flags).GetValue($dialog).Text -ne 'Ctrl + Shift + J'){throw 'Recorder mismatch.'}
        $dialog.TopLevel=$false
        $dialog.Show()
        Save-PanelPreview $dialog 'settings-test'
        $dialog.Controls['record'].PerformClick()
        if($dialog.Controls['save'].Enabled){throw 'Save enabled while recording.'}
        [void]$record.Invoke($dialog,@([Windows.Forms.Keys]::Escape))
        if(!$dialog.Controls['save'].Enabled -or $dialog.Controls['record'].Text -ne 'Ctrl + Shift + J'){throw 'Esc discarded a previous edit.'}
        $dialog.Controls['reset'].PerformClick()
        if(!$dialog.Controls['current'].Checked -or $dialog.Controls['reset'].Enabled){throw 'Reset failed to stage the defaults.'}
        $dialog.Controls['cancel'].PerformClick()
        if(!$dialog.IsDisposed -or (Get-Content -LiteralPath $path -Raw) -ne $before -or !$auto.GetValue($second)){throw 'Cancel did not preserve the saved options.'}
    }finally{$dialog.Dispose()}
    if($manager.GetMethod('ApplyOptions',$flags).Invoke($second,@($dual,$true,$false))){throw 'Reset failed.'}
    if((Get-Content -LiteralPath $path -Raw|ConvertFrom-Json).newAfter60s){throw 'Wrong target on reset.'}
    [IO.File]::WriteAllText($path,'{"shortcut":"DualCtrl"}')
    if($manager.GetMethod('LoadShortcut',$flags).Invoke($second,$null) -or $auto.GetValue($second)){throw 'Legacy settings failed.'}
    foreach($dark in @($true,$false)){
        $mode=if($dark){'dark'}else{'light'}
        $dialog=[Activator]::CreateInstance($window,$flags,$null,@($second,$dark),$null)
        try{
            if($dialog.ShowInTaskbar){throw 'Camera settings must not add a taskbar button.'}
            $dialog.TopLevel=$false
            $dialog.Show()
            if(!$dialog.Controls['current'].Checked -or $dialog.Controls['reset'].Enabled){throw 'Unexpected initial state.'}
            if(![Windows.Forms.SystemInformation]::HighContrast -and ($dialog.BackColor.GetBrightness() -lt 0.5) -ne $dark){throw 'Incorrect theme.'}
            foreach($control in $dialog.Controls){
                if(!$dialog.ClientRectangle.Contains($control.Bounds)){throw "Clipped $($control.Name)"}
            }
            Save-PanelPreview $dialog "settings-$mode"
            $hint=$dialog.Controls['description'].Text
            $dialog.Controls['after60'].Checked=$true
            if($hint -eq $dialog.Controls['description'].Text -or !$dialog.Controls['reset'].Enabled){throw 'No feedback when changing destination.'}
            Save-PanelPreview $dialog "settings-$mode-auto"
            $dialog.Controls['record'].PerformClick()
            [void]$record.Invoke($dialog,@([Windows.Forms.Keys]'Control,C'))
            if($dialog.Controls['save'].Enabled -or !$window.GetField('hasError',$flags).GetValue($dialog)){throw 'Missing reserved key warning.'}
            Save-PanelPreview $dialog "settings-$mode-error"
            [void]$record.Invoke($dialog,@([Windows.Forms.Keys]'Control,Alt,Shift,F24'))
            Save-PanelPreview $dialog "settings-$mode-long"
            if($dialog.Controls['record'].Text -ne 'Ctrl + Alt + Shift + F24'){throw 'Longest shortcut not recorded.'}
            $dialog.Controls['reset'].PerformClick()
            $dialog.Controls['after60'].Checked=$true
            $dialog.Controls['save'].PerformClick()
            if(!$dialog.IsDisposed -or !(Get-Content -LiteralPath $path -Raw|ConvertFrom-Json).newAfter60s){throw 'Save did not persist target.'}
            if($manager.GetMethod('ApplyOptions',$flags).Invoke($second,@($dual,$true,$false))){throw 'Restore defaults failed.'}
        }finally{$dialog.Dispose()}
    }
    Write-Output 'PASS dark/light settings, edit, Esc, warning, staged reset, cancel and save'
    Write-Output 'PASS current chat, 60 seconds, persistence, exclusive selection and legacy configuration'
    if(!$manager.GetField('clock',$flags).GetValue($second).Enabled -or (Get-Content -LiteralPath $path -Raw|ConvertFrom-Json).shortcut -ne 'DualCtrl'){throw 'Default missing.'}
    Write-Output 'PASS Windows registration, collision, failed save rollback, dispatch, restart, key recorder and reset'
} finally {
    $first.Dispose();$second.Dispose();$bad.Dispose()
    if(Test-Path -LiteralPath $path -PathType Leaf){[IO.File]::Delete($path)}
}
