# Copyright 2026 SecretoftheUniverse.com LLC. Licensed under AGPL-3.0-only.
param([ValidateSet('preflight','build','package','cleanup')][string]$Phase)
$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'
$repo='Adventures-OpenBQ/bdobb'; $source=Join-Path $env:GITHUB_WORKSPACE 'source'; $ops=Join-Path $env:GITHUB_WORKSPACE 'ops'
$root='C:\BDOBB-owned-release-'+$env:GITHUB_RUN_ID+'-'+$env:GITHUB_RUN_ATTEMPT
$evidence=Join-Path $env:RUNNER_TEMP 'bdobb-release-evidence'; $owner=Join-Path $root 'OWNER.json'
$utf8=New-Object Text.UTF8Encoding($false)
function Save-Json($path,$value){[IO.Directory]::CreateDirectory((Split-Path $path))|Out-Null; [IO.File]::WriteAllText($path,($value|ConvertTo-Json -Depth 30),$utf8)}
function Hash($path){(Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant()}
function Check-Owner {
 if(!(Test-Path -LiteralPath $owner -PathType Leaf)){throw 'Missing owned root'}
 $o=Get-Content -LiteralPath $owner -Raw|ConvertFrom-Json
 if($o.repo -ne $repo -or $o.run -ne $env:GITHUB_RUN_ID -or $o.attempt -ne $env:GITHUB_RUN_ATTEMPT -or $o.source -ne $env:REQUEST_SOURCE_SHA){throw 'Owner identity mismatch'}
 if((Get-Item -LiteralPath $root).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Owned root is a reparse point'}
}
function Run($command,$arguments){& $command @arguments; if($LASTEXITCODE -ne 0){throw ('Owned command failed: '+$command)}}
if($Phase -eq 'preflight'){
 if($env:GITHUB_REPOSITORY -ne $repo -or $env:REQUEST_SOURCE_SHA -cnotmatch '^[0-9a-f]{40}$'){throw 'Wrong repository or source identity'}
 $allowed=@('release/v3','release/v4','release/v5','release/v6','release/v7','release/v8','release/v9','release/v10','main')
 if($allowed -notcontains $env:REQUEST_SOURCE_REF){throw 'Release source not enrolled'}
 $actual=(& git -C $source rev-parse HEAD).Trim(); if($LASTEXITCODE -ne 0 -or $actual -ne $env:REQUEST_SOURCE_SHA){throw 'Checkout/source mismatch'}
 $remote=(& git -C $source ls-remote origin ('refs/heads/'+$env:REQUEST_SOURCE_REF)).Trim(); if($LASTEXITCODE -ne 0 -or ($remote -split '\s+')[0] -ne $actual){throw 'Release branch drifted'}
 if([Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -ne 'X64'){throw 'Native x64 Windows required'}
 $free=(Get-PSDrive C).Free; $workspaceDrive=(Get-Item $env:GITHUB_WORKSPACE).PSDrive.Name; $workspaceFree=(Get-PSDrive $workspaceDrive).Free
 Save-Json (Join-Path $evidence 'DISK-PREFLIGHT.json') @{source=$actual;c_free_bytes=$free;workspace_drive=$workspaceDrive;workspace_free_bytes=$workspaceFree;c_required_bytes=40GB;workspace_required_bytes=5GB;runner_image=$env:ImageOS}
 if($free -lt 40GB -or $workspaceFree -lt 5GB){throw 'Cold build reserve: C needs 40 GiB, workspace needs 5 GiB'}
 if(Test-Path -LiteralPath $root){throw 'Preserve existing owned root'}
 [IO.Directory]::CreateDirectory($root)|Out-Null
 $o=@{repo=$repo;run=$env:GITHUB_RUN_ID;attempt=$env:GITHUB_RUN_ATTEMPT;source=$actual};Save-Json $owner $o
 $version=(Get-Content (Join-Path $source 'package.json') -Raw|ConvertFrom-Json).version
 $major=if($env:REQUEST_SOURCE_REF -eq 'main'){11}else{[int]($env:REQUEST_SOURCE_REF -replace 'release/v','')}
 if($version -ne ($major.ToString()+'.0.0')){throw 'Wrong version or private/future line'}
 $target=Join-Path $root 'cargo'; $qaProfile=Join-Path $env:APPDATA 'com.artcashin.bdobb'
 if(Test-Path -LiteralPath $qaProfile){throw 'Normal profile already exists: no personal state takeover'}
 $r=@{status='PREFLIGHT_PASS';repo=$repo;source=$actual;source_ref=$env:REQUEST_SOURCE_REF;source_tree=(& git -C $source rev-parse 'HEAD^{tree}').Trim();workflow_commit=$env:GITHUB_SHA;version=$version;native_os='Windows';native_arch='x64';c_free_before=$free;workspace_drive=$workspaceDrive;workspace_free_before=$workspaceFree;target=$target;profile=$qaProfile;cargo_incremental=$env:CARGO_INCREMENTAL;cpu_features='Production defaults; native-polars macOS-only configuration not enabled'}
 Save-Json (Join-Path $evidence 'PREFLIGHT.json') $r
 [IO.File]::AppendAllText($env:GITHUB_ENV,('CARGO_TARGET_DIR='+$target+"`n"),$utf8)
 exit 0
}
if($Phase -eq 'cleanup'){
 $r=@{status='VERIFIED';removed=@();held=@();c_free_after=(Get-PSDrive C).Free;source=$env:REQUEST_SOURCE_SHA}
 if(Test-Path -LiteralPath $owner){
  Check-Owner
  $active=@(Get-CimInstance Win32_Process|Where-Object {$_.CommandLine -and $_.CommandLine.Contains($root) -and $_.Name -in @('cargo.exe','rustc.exe','cl.exe','link.exe','bdobb.exe')})
  if($active.Count){$r.held+=@{reason='Owned compiler/app still active';pids=@($active.ProcessId)}}
  else {
   foreach($configuration in @('debug','release','wasm32-unknown-unknown\debug','wasm32-unknown-unknown\release')){foreach($leaf in @('deps','incremental','build','.fingerprint')){
    $path=Join-Path (Join-Path (Join-Path $root 'cargo') $configuration) $leaf
    if(Test-Path -LiteralPath $path){
     $links=@(Get-ChildItem -LiteralPath $path -Force -Recurse|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint})
     if($links.Count -or ((Get-Item -LiteralPath $path).Attributes -band [IO.FileAttributes]::ReparsePoint)){$r.held+=@{reason='Reparse point; no deletion';path=$path}}
     else {Remove-Item -LiteralPath $path -Recurse -Force; if(Test-Path -LiteralPath $path){throw 'Exact generated-cache deletion failed'}; $r.removed+=@{path=$path}}
    }
   }}
  }
  $preflight=Join-Path $evidence 'PREFLIGHT.json'
  if(Test-Path -LiteralPath $preflight){
   $qaProfile=(Get-Content -LiteralPath $preflight -Raw|ConvertFrom-Json).profile
   if(Test-Path -LiteralPath $qaProfile){
    try {
     $marker=Get-Content -LiteralPath (Join-Path $qaProfile 'BDOBB-CI-OWNED.json') -Raw|ConvertFrom-Json
     if($marker.source -ne $env:REQUEST_SOURCE_SHA -or $marker.run -ne $env:GITHUB_RUN_ID -or $marker.attempt -ne $env:GITHUB_RUN_ATTEMPT){throw 'Owned profile marker changed'}
     if($active.Count){throw 'Owned process remains; retain profile'}
     $links=@(Get-ChildItem -LiteralPath $qaProfile -Force -Recurse|Where-Object {$_.Attributes -band [IO.FileAttributes]::ReparsePoint})
     if($links.Count){throw 'Owned profile contains reparse point'}
     $profileProof=@(Get-ChildItem -LiteralPath $qaProfile -File -Recurse -Force|ForEach-Object {@{path=$_.FullName.Substring($qaProfile.Length+1);sha256=(Hash $_.FullName);bytes=$_.Length}})
     Save-Json (Join-Path $evidence 'OWNED-PROFILE-HASHES.json') $profileProof
     for($i=0;$i -lt 8 -and (Test-Path -LiteralPath $qaProfile);$i++){
      try {Remove-Item -LiteralPath $qaProfile -Recurse -Force} catch {if($i -eq 7){throw};Start-Sleep -Milliseconds 500}
     }
     if(Test-Path -LiteralPath $qaProfile){throw 'Owned profile cleanup failed'}
     $r.removed+=@{path=$qaProfile;owner='Exact source/run/attempt marker; fresh profile before launch'}
    }catch{$r.held+=@{reason='Owned profile cleanup incomplete';error=$_.Exception.Message}}
   }
  }
  $p=Join-Path $root 'delivery';$r.kept=@();if(Test-Path $p){$r.kept=@(Get-ChildItem -LiteralPath $p -File|ForEach-Object {@{name=$_.Name;sha256=(Hash $_.FullName);bytes=$_.Length}})}
 }
 if($r.held.Count){$r.status='INCOMPLETE'}
 $r.c_free_after=(Get-PSDrive C).Free;Save-Json (Join-Path $evidence 'STORAGE-CLOSEOUT.json') $r
 if($r.status -ne 'VERIFIED'){throw 'Owned cleanup incomplete'}
 exit 0
}
Check-Owner
$pre=Get-Content (Join-Path $evidence 'PREFLIGHT.json') -Raw|ConvertFrom-Json
if($Phase -eq 'build'){
 Push-Location $source
 try {
  $package=Get-Content 'package.json' -Raw|ConvertFrom-Json
  if($package.scripts.PSObject.Properties.Name -contains 'pivot:build'){
   $pins=Get-Content 'scripts/pivot-toolchain.json' -Raw|ConvertFrom-Json
   if($pins.rust -ne '1.98.1' -or $pins.wasmBindgen -notmatch '^0\.2\.\d+$'){throw 'Unreviewed toolchain contract'}
   Run 'cargo' @(('+1.98.1'),'install','wasm-bindgen-cli','--version',$pins.wasmBindgen,'--locked','--root',(Join-Path $root 'tools'))
   $env:PIVOT_WASM_BINDGEN=Join-Path $root 'tools\bin\wasm-bindgen.exe'
   Run 'pnpm.cmd' @('pivot:build');Run 'pnpm.cmd' @('pivot:verify')
  }
  Run 'pnpm.cmd' @('tauri','build','--bundles','nsis,msi')
  $exe=Join-Path $env:CARGO_TARGET_DIR 'release\bdobb.exe';$data=[IO.File]::ReadAllBytes($exe);$pe=[BitConverter]::ToInt32($data,60)
  if($data[0] -ne 77 -or $data[1] -ne 90 -or [BitConverter]::ToUInt32($data,$pe) -ne 17744 -or [BitConverter]::ToUInt16($data,$pe+4) -ne 34404){throw 'Wrong PE/native x64 binary'}
  $qaProfile=$pre.profile; if(Test-Path -LiteralPath $qaProfile){throw 'Unexpected existing normal profile'}
  [IO.Directory]::CreateDirectory($qaProfile)|Out-Null;Copy-Item -LiteralPath $owner -Destination (Join-Path $qaProfile 'BDOBB-CI-OWNED.json')
  $process=$null;$smoke=@{status='RUNNING';source=$pre.source;exe_sha256=(Hash $exe);seconds=30;scope='Bounded normal native startup only, not GUI renderer/endurance/provider qualification'}
  try {$process=Start-Process -FilePath $exe -PassThru;$smoke.pid=$process.Id;$smoke.started=$process.StartTime.ToUniversalTime().ToString('o');Start-Sleep -Seconds 30;if($process.HasExited){throw 'Native app exited during startup'};$smoke.status='LAUNCH_PASS'}
  finally {
   if($process -and !$process.HasExited){if($process.Path -ne $exe){throw 'Owned launch path changed'};$process.Kill();$process.WaitForExit(10000)|Out-Null;if(!$process.HasExited){throw 'Owned app did not stop'}}
   $smoke.owned_app_exited=(!$process -or $process.HasExited);Save-Json (Join-Path $evidence 'NATIVE-SMOKE.json') $smoke
  }
  $installer=@(Get-ChildItem (Join-Path $env:CARGO_TARGET_DIR 'release\bundle\nsis') -Filter '*_x64-setup.exe' -File)
  if($installer.Count -ne 1 -or !$installer[0].Name.Contains('_'+$pre.version+'_')){throw 'Installer/version identity mismatch'}
  $msi=@(Get-ChildItem (Join-Path $env:CARGO_TARGET_DIR 'release\bundle\msi') -Filter '*_x64_en-US.msi' -File)
  if($msi.Count -ne 1 -or !$msi[0].Name.Contains('_'+$pre.version+'_')){throw 'MSI/version identity mismatch'}
  $delivery=Join-Path $root 'delivery';[IO.Directory]::CreateDirectory($delivery)|Out-Null
  Copy-Item -LiteralPath $exe -Destination (Join-Path $delivery 'bdobb-native.exe');Copy-Item -LiteralPath $installer[0].FullName -Destination (Join-Path $delivery $installer[0].Name);Copy-Item -LiteralPath $msi[0].FullName -Destination (Join-Path $delivery $msi[0].Name)
  $proof=@{status='NATIVE_WINDOWS_X64_NORMAL_BUILD_AND_STARTUP_PASS_PRIVACY_PENDING';source=$pre.source;source_ref=$pre.source_ref;source_tree=$pre.source_tree;workflow_commit=$pre.workflow_commit;version=$pre.version;exe_sha256=(Hash $exe);installer=@{name=$installer[0].Name;sha256=(Hash $installer[0].FullName);bytes=$installer[0].Length};msi=@{name=$msi[0].Name;sha256=(Hash $msi[0].FullName);bytes=$msi[0].Length};normal_mcp_feature=$false;no_provider_credentials=$true;node=(& node --version);rustc=(& rustc --version);cargo=(& cargo --version)}
  Save-Json (Join-Path $delivery 'BUILD-IDENTITY.json') $proof;Save-Json (Join-Path $evidence 'BUILD-IDENTITY.json') $proof
 } finally {Pop-Location}
 exit 0
}
if($Phase -eq 'package'){
 $delivery=Join-Path $root 'delivery';$proof=Get-Content (Join-Path $delivery 'BUILD-IDENTITY.json') -Raw|ConvertFrom-Json
 if((Hash (Join-Path $delivery 'bdobb-native.exe')) -ne $proof.exe_sha256 -or (Hash (Join-Path $delivery $proof.installer.name)) -ne $proof.installer.sha256 -or (Hash (Join-Path $delivery $proof.msi.name)) -ne $proof.msi.sha256){throw 'Retained build bytes changed'}
 $raw=Join-Path $root 'delivery.zip';Compress-Archive -LiteralPath @((Join-Path $delivery 'bdobb-native.exe'),(Join-Path $delivery $proof.installer.name),(Join-Path $delivery $proof.msi.name),(Join-Path $delivery 'BUILD-IDENTITY.json')) -DestinationPath $raw
 $certificate=Join-Path $ops '.github\qa\windows-current-release\recipient.pem';$openssl='C:\Program Files\Git\usr\bin\openssl.exe';if(!(Test-Path -LiteralPath $openssl)){throw 'Established OpenSSL executable missing'}
 Run $openssl @('cms','-encrypt','-aes-256-gcm','-binary','-outform','DER','-in',$raw,'-out',(Join-Path $evidence 'delivery.cms'),$certificate)
 [IO.File]::WriteAllText((Join-Path $evidence 'delivery.plaintext.sha256'),((Hash $raw)+"  delivery.zip`n"),$utf8)
 [IO.File]::WriteAllText((Join-Path $evidence 'delivery.cms.sha256'),((Hash (Join-Path $evidence 'delivery.cms'))+"  delivery.cms`n"),$utf8)
 Save-Json (Join-Path $evidence 'ENCRYPTION.json') @{status='AUTHENTICATED_ENCRYPTION_COMPLETE';plaintext_sha256=(Hash $raw);ciphertext_sha256=(Hash (Join-Path $evidence 'delivery.cms'));public_recipient_sha256=(Hash $certificate);algorithm='OpenSSL CMS AES-256-GCM';private_key='Never present on runner';scope='Encrypted transfer only; host recursive installer/privacy qualification remains required before public release'}
 exit 0
}
