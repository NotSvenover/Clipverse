$ErrorActionPreference='Stop'
$source=Get-Content -Raw scripts/accounts.ps1
$testRoot=Join-Path (Get-Location) ('test-output\dpapi-'+[guid]::NewGuid())
$code=[scriptblock]::Create($source.Replace('$env:LOCALAPPDATA','$testRoot').Replace('[Console]::ReadToEnd()', '$mockInput'))
foreach($version in 1,2){
  $mockInput=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes('fixture-'+$version))
  & $code youtube write
  if((& $code youtube read) -ne $mockInput){throw 'DPAPI read failed'}
}
& $code youtube clear
if((& $code youtube read)){throw 'DPAPI clear failed'}
Write-Output 'DPAPI fixture OK'
