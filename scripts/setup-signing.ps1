# Creates Halaqa's Android release key (once) and uploads it to the repository secrets that
# .github/workflows/android.yml reads. Run it yourself, from any folder:
#
#   & "C:\path\to\halaqa-notes\scripts\setup-signing.ps1"
#
# - The password is typed hidden. It is never printed, put on a command line or saved to disk.
# - An existing key is never replaced: run the script again to retry the upload only.
# - Works in Windows PowerShell 5.1 and PowerShell 7 (keep this file ASCII-only).

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false   # exit codes are checked by hand below
$OutputEncoding = New-Object System.Text.ASCIIEncoding

$repo = 'jake750/halaqa-notes'
$keystore = Join-Path $HOME '.android\halaqa-release.keystore'
# The workflow uses this alias unless the repository variable ANDROID_KEY_ALIAS is set, so
# the alias needs no secret.
$alias = 'release'

function Find-Keytool {
    if ($env:JAVA_HOME) {
        $inHome = Join-Path $env:JAVA_HOME 'bin\keytool.exe'
        if (Test-Path -LiteralPath $inHome) { return $inHome }
    }
    $onPath = Get-Command keytool -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($onPath) { return $onPath.Source }
    $places = @(
        "$env:ProgramFiles\Eclipse Adoptium\jdk-17*\bin\keytool.exe",
        "$env:ProgramFiles\Microsoft\jdk-17*\bin\keytool.exe",
        "$env:ProgramFiles\Java\jdk-17*\bin\keytool.exe",
        "$env:ProgramFiles\Android\Android Studio\jbr\bin\keytool.exe",
        "$env:ProgramFiles\Eclipse Adoptium\jdk*\bin\keytool.exe",
        "$env:ProgramFiles\Java\jdk*\bin\keytool.exe",
        "$HOME\.jdks\*\bin\keytool.exe"
    )
    foreach ($place in $places) {
        $found = Get-Item -Path $place -ErrorAction SilentlyContinue | Select-Object -Last 1
        if ($found) { return $found.FullName }
    }
    throw 'keytool was not found. Install JDK 17 (https://adoptium.net) and run this again.'
}

function Read-Password([string]$prompt) {
    $secure = Read-Host -AsSecureString $prompt
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

# Java .properties files treat a backslash as an escape, and CI writes the password into one.
function Read-NewPassword {
    for ($try = 1; $try -le 3; $try++) {
        $first = Read-Password 'New key password (8 or more: letters, digits, symbols; no spaces or backslash)'
        if ($first.Length -lt 8 -or $first -match '[^\x21-\x7E]' -or $first.Contains('\')) {
            Write-Host 'Use 8 or more English letters, digits or symbols, without spaces or backslashes.' -ForegroundColor Yellow
            continue
        }
        if ($first -cne (Read-Password 'Type it again')) {
            Write-Host 'The two passwords are different. Try again.' -ForegroundColor Yellow
            continue
        }
        return $first
    }
    throw 'No password was set. Nothing was created.'
}

# The certificate's SHA-256, or an empty string when the password or the alias is wrong.
function Get-Fingerprint([string]$path) {
    $out = & $keytool '-J-Duser.language=en' -list -v -keystore $path -alias $alias '-storepass:env' HALAQA_KS_PW
    if ($LASTEXITCODE -ne 0) {
        Write-Host ($out | Select-Object -First 1) -ForegroundColor Yellow
        return ''
    }
    $match = [regex]::Match(($out -join "`n"), 'SHA-?256:\s*((?:[0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2})')
    if (-not $match.Success) { throw 'keytool did not print a SHA-256 fingerprint.' }
    $match.Groups[1].Value.ToUpperInvariant()
}

function Invoke-WithRetry([string]$what, [int]$times, [scriptblock]$action) {
    for ($i = 1; $i -le $times; $i++) {
        $result = & $action
        if ($LASTEXITCODE -eq 0) { return $result }
        if ($i -lt $times) {
            $wait = [int][Math]::Pow(2, $i)
            Write-Host "$what failed (try $i of $times). Trying again in $wait s..." -ForegroundColor Yellow
            Start-Sleep -Seconds $wait
        }
    }
    throw "$what failed $times times. Check the connection, then run this script again; it continues with the same key."
}

function Set-Secret([string]$name, [string]$value) {
    # Windows PowerShell 5.1 with a UTF-8 console puts an invisible BOM before piped text,
    # which would corrupt the secret. An ASCII console has none.
    $before = $null
    try { $before = [Console]::InputEncoding; [Console]::InputEncoding = New-Object System.Text.ASCIIEncoding } catch { $before = $null }
    try { Invoke-WithRetry "Uploading $name" 5 { $value | gh secret set $name -R $repo } | Out-Null }
    finally { if ($before) { [Console]::InputEncoding = $before } }
    Write-Host "  uploaded $name"
}

$password = $null
$draft = $null
$failed = $false
try {
    # Check everything that can go wrong before asking for a password or creating a key.
    $keytool = Find-Keytool
    if (-not (Get-Command gh -CommandType Application -ErrorAction SilentlyContinue)) {
        throw 'GitHub CLI (gh) was not found. Install it from https://cli.github.com and run: gh auth login'
    }
    $admin = Invoke-WithRetry "Reaching $repo (are you signed in? gh auth login)" 3 { gh api "repos/$repo" --jq '.permissions.admin' }
    if ("$admin".Trim() -ne 'true') { throw "The signed-in GitHub account cannot change secrets in $repo. Run: gh auth login" }

    if (Test-Path -LiteralPath $keystore) {
        Write-Host "The key already exists: $keystore"
        Write-Host 'It will not be changed. This run only uploads it to GitHub.'
        $fingerprint = ''
        for ($try = 1; $try -le 3 -and -not $fingerprint; $try++) {
            $password = Read-Password 'Password of this key'
            if (-not $password) { continue }
            $env:HALAQA_KS_PW = $password
            $fingerprint = Get-Fingerprint $keystore
        }
        if (-not $fingerprint) { throw 'The key could not be opened. Nothing was uploaded.' }
    }
    else {
        $password = Read-NewPassword
        $env:HALAQA_KS_PW = $password
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $keystore) | Out-Null
        # Create and check the key under a temporary name, so a failure never leaves a broken
        # file where the real key belongs. Move-Item without -Force never overwrites.
        $draft = "$keystore.$([Guid]::NewGuid().ToString('N')).tmp"
        Write-Host 'Creating the key...'
        & $keytool -genkeypair -keystore $draft -storetype PKCS12 -alias $alias -keyalg RSA -keysize 4096 -validity 10000 `
            '-storepass:env' HALAQA_KS_PW '-keypass:env' HALAQA_KS_PW -dname 'CN=Halaqa, O=Fourat' | Out-Host
        if ($LASTEXITCODE -ne 0) { throw 'keytool could not create the key.' }
        $fingerprint = Get-Fingerprint $draft
        if (-not $fingerprint) { throw 'The new key could not be read back.' }
        Move-Item -LiteralPath $draft -Destination $keystore
        Write-Host "Created $keystore"
    }

    # The workflow signs with this key as soon as ANDROID_KEYSTORE_BASE64 exists, so it goes
    # last: an interrupted upload leaves CI on the debug key instead of breaking the build.
    Write-Host "Uploading to the secrets of $repo..."
    Set-Secret 'ANDROID_KEYSTORE_PASSWORD' $password
    Set-Secret 'ANDROID_KEY_PASSWORD' $password
    Set-Secret 'ANDROID_KEYSTORE_BASE64' ([Convert]::ToBase64String([IO.File]::ReadAllBytes($keystore)))

    $listed = @(Invoke-WithRetry 'Listing the secrets' 5 { gh secret list -R $repo --json name --jq '.[].name' })
    $missing = @('ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_PASSWORD', 'ANDROID_KEYSTORE_BASE64' | Where-Object { $listed -notcontains $_ })
    if ($missing.Count -gt 0) { throw "GitHub does not list: $($missing -join ', '). Run this script again; it continues with the same key." }

    Write-Host ''
    Write-Host 'Done. GitHub has all 3 secrets.' -ForegroundColor Green
    Write-Host ''
    Write-Host 'Certificate SHA-256 (not secret; assetlinks.json needs it):'
    Write-Host $fingerprint
    Write-Host ''
    Write-Host 'Back up these two now, somewhere other than this computer:'
    Write-Host "  1. the file $keystore"
    Write-Host '  2. its password'
    Write-Host 'Android accepts an update only if it is signed with the same key. Neither can be recovered.'
}
catch {
    $failed = $true
    Write-Host ''
    Write-Host "Not finished: $($_.Exception.Message)" -ForegroundColor Red
}
finally {
    Remove-Item Env:HALAQA_KS_PW -ErrorAction SilentlyContinue
    if ($draft -and (Test-Path -LiteralPath $draft)) { Remove-Item -LiteralPath $draft }
    $password = $null
}
if ($failed) { exit 1 }
