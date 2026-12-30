param([ValidateSet('youtube','tiktok','twitch','postiz','vidiq')][string]$Service,[ValidateSet('setup','read','write','clear')][string]$Action='setup')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$root=Join-Path $env:LOCALAPPDATA 'Clipverse\Accounts'
$file=Join-Path $root "$Service.bin"
function Protect-AccountData($value) {
  $bytes=[Text.Encoding]::UTF8.GetBytes($value)
  $protected=[Security.Cryptography.ProtectedData]::Protect($bytes,$null,'CurrentUser')
  [IO.Directory]::CreateDirectory($root) | Out-Null
  $temp=$file+'.new'
  [IO.File]::WriteAllBytes($temp,$protected)
  if([IO.File]::Exists($file)){
    try { [IO.File]::Replace($temp,$file,$file+'.bak') }
    catch [UnauthorizedAccessException] {
      [IO.File]::Copy($temp,$file,$true)
      [IO.File]::Delete($temp)
    }
    [IO.File]::Delete($file+'.bak')
  }
  else{[IO.File]::Move($temp,$file)}
}
if($Action -eq 'setup'){
  $id=Read-Host 'Client ID of client key'
  $secret=Read-Host 'Client secret' -AsSecureString
  if(!$id -or !$secret.Length){throw 'Onvolledige configuratie'}
  $approved=(Read-Host 'Is de vereiste API-toegang toegestaan voor dit account (ja/nee)?') -eq 'ja'
  Protect-AccountData (@{client=$id;secret=[Net.NetworkCredential]::new('',$secret).Password;approved=$approved}|ConvertTo-Json -Compress)
}elseif($Action -eq 'write'){
  Protect-AccountData ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd())))
}elseif($Action -eq 'clear'){
  [IO.File]::Delete($file)
}elseif([IO.File]::Exists($file)){
  [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file),$null,'CurrentUser'))
}
