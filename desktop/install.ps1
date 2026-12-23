$ErrorActionPreference = 'Stop'
$root = (Get-Item "$PSScriptRoot\..").FullName
$app = Join-Path $env:LOCALAPPDATA 'Clipverse\Desktop'
dotnet publish "$PSScriptRoot\Clipverse.csproj" -c Release -r win-x64 --self-contained false -o $app
if ($LASTEXITCODE) {throw 'Build mislukt'}
[IO.File]::WriteAllText("$app\project.txt", $root)
$ws = New-Object -ComObject WScript.Shell
foreach ($folder in 'DesktopDirectory','Programs') {
    $file = Join-Path ([Environment]::GetFolderPath($folder)) 'Clipverse Studio.lnk'
    $link = $ws.CreateShortcut($file)
    $link.TargetPath = "$app\Clipverse.exe"
    $link.WorkingDirectory = $app
    $link.IconLocation = "$app\Clipverse.exe,0"
    $link.Save()
}

# Retire only the shortcut pointing at this project's old browser launcher.
$legacy = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'start-clipverse.lnk'
if (Test-Path -LiteralPath $legacy -PathType Leaf) {
    $oldLink = $ws.CreateShortcut($legacy)
    if ($oldLink.TargetPath -eq (Join-Path $root 'start-clipverse.cmd') -and !$oldLink.Arguments) {
        Remove-Item -LiteralPath $legacy
    }
}
