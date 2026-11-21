param([switch]$PrepareOnly)

$ErrorActionPreference = 'Stop'
$project = $PSScriptRoot
$private = Join-Path $project '.folio'
$mysqlHome = Join-Path $private 'mysql'
$mysqld = Join-Path $mysqlHome 'bin/mysqld.exe'
$mysql = Join-Path $mysqlHome 'bin/mysql.exe'
$myIni = Join-Path $mysqlHome 'my.ini'
$credentialsFile = Join-Path $private 'credentials.json'
$credentialNote = Join-Path $project 'Folio_Account_Credentials.txt'
$archive = Join-Path $project 'mysql-8.4.13-winx64.zip'
$envFile = Join-Path $project 'projbackend/.env'
$port = 3308

function Test-MySqlPort {
  $client = [Net.Sockets.TcpClient]::new()
  try {
    $result = $client.BeginConnect('127.0.0.1', $port, $null, $null)
    if (-not $result.AsyncWaitHandle.WaitOne(1000)) { return $false }
    $client.EndConnect($result)
    return $true
  } catch { return $false } finally { $client.Dispose() }
}

function New-Secret([int]$bytes = 24) {
  $buffer = [byte[]]::new($bytes)
  $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $generator.GetBytes($buffer) } finally { $generator.Dispose() }
  [BitConverter]::ToString($buffer).Replace('-', '').ToLowerInvariant()
}

try {
  if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) { throw 'Install Node.js 22.12 or newer first.' }
  New-Item -ItemType Directory -Path $private -Force | Out-Null
  if (-not (Test-Path -LiteralPath $mysqld)) {
    if (-not (Test-Path -LiteralPath $archive)) { throw 'The bundled MySQL archive is missing. Keep it beside Start-Folio.cmd.' }
    New-Item -ItemType Directory -Path $mysqlHome -Force | Out-Null
    & tar.exe -xf $archive -C $mysqlHome --strip-components=1
    if ($LASTEXITCODE -ne 0) { throw 'Could not extract the bundled MySQL server.' }
  }

  New-Item -ItemType Directory -Path (Join-Path $mysqlHome 'data') -Force | Out-Null
  $basePath = $mysqlHome.Replace('\', '/')
  $dataPath = (Join-Path $mysqlHome 'data').Replace('\', '/')
  $errorPath = (Join-Path $mysqlHome 'server-error.log').Replace('\', '/')
  @('[mysqld]', "basedir=$basePath", "datadir=$dataPath", "port=$port", 'bind-address=127.0.0.1', 'mysqlx=0', "log-error=$errorPath") | Set-Content -LiteralPath $myIni -Encoding ascii
  if (-not (Test-Path -LiteralPath (Join-Path $mysqlHome 'data/ibdata1'))) {
    & $mysqld "--defaults-file=$myIni" --initialize-insecure --console
    if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the bundled MySQL data directory.' }
  }

  if (-not (Test-MySqlPort)) {
    Start-Process -FilePath $mysqld -ArgumentList @("--defaults-file=`"$myIni`"") -WindowStyle Hidden | Out-Null
    $ready = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
      Start-Sleep -Seconds 1
      if (Test-MySqlPort) { $ready = $true; break }
    }
    if (-not $ready) { throw "MySQL did not start. Check $mysqlHome/server-error.log." }
  }

  $firstStart = -not (Test-Path -LiteralPath $credentialsFile)
  if ($firstStart) {
    $savedDemoPassword = $null
    if (Test-Path -LiteralPath $credentialNote) {
      $match = [regex]::Match((Get-Content -Raw -LiteralPath $credentialNote), '(?m)^Shared demo password:\s*(\S+)')
      if ($match.Success) { $savedDemoPassword = $match.Groups[1].Value }
    }
    if (-not $savedDemoPassword) { $savedDemoPassword = New-Secret }
    $credentials = [ordered]@{ rootPassword = New-Secret; appPassword = New-Secret; demoPassword = $savedDemoPassword }
    $credentials | ConvertTo-Json | Set-Content -LiteralPath $credentialsFile -Encoding ascii
    $sql = "ALTER USER 'root'@'localhost' IDENTIFIED BY '$($credentials.rootPassword)'; CREATE DATABASE IF NOT EXISTS folio_hotel CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER IF NOT EXISTS 'folio'@'127.0.0.1' IDENTIFIED BY '$($credentials.appPassword)'; GRANT ALL PRIVILEGES ON folio_hotel.* TO 'folio'@'127.0.0.1'; FLUSH PRIVILEGES;"
    $sql | & $mysql --protocol=tcp --host=127.0.0.1 "--port=$port" --user=root | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the private Folio database and user.' }
    @("[client]`nuser=root`npassword=$($credentials.rootPassword)`nhost=127.0.0.1`nport=$port`nprotocol=tcp") | Set-Content -LiteralPath (Join-Path $private 'root.cnf') -Encoding ascii
    @("[client]`nuser=folio`npassword=$($credentials.appPassword)`nhost=127.0.0.1`nport=$port`nprotocol=tcp") | Set-Content -LiteralPath (Join-Path $private 'app.cnf') -Encoding ascii
    @('Folio demo accounts', '', "Shared demo password: $($credentials.demoPassword)", '', 'admin@folio.local', 'steward@folio.local', 'reception@folio.local', 'housekeeping@folio.local', 'finance@folio.local', '', 'Keep this local file private.') | Set-Content -LiteralPath $credentialNote -Encoding utf8
  } else {
    $credentials = Get-Content -Raw -LiteralPath $credentialsFile | ConvertFrom-Json
  }

  $sql = "CREATE DATABASE IF NOT EXISTS folio_hotel CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE USER IF NOT EXISTS 'folio'@'127.0.0.1' IDENTIFIED BY '$($credentials.appPassword)'; GRANT ALL PRIVILEGES ON folio_hotel.* TO 'folio'@'127.0.0.1'; FLUSH PRIVILEGES;"
  $sql | & $mysql "--defaults-extra-file=$(Join-Path $private 'root.cnf')" --execute='SELECT 1' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Cannot authenticate to the private project MySQL server.' }

  if (-not (Test-Path -LiteralPath $envFile)) {
    @("DATABASE_URL=mysql://folio:$($credentials.appPassword)@127.0.0.1:$port/folio_hotel", 'PORT=4000', 'WEB_ORIGIN=http://127.0.0.1:3100', "DEMO_PASSWORD=$($credentials.demoPassword)", 'COOKIE_SECURE=false') | Set-Content -LiteralPath $envFile -Encoding ascii
  }

  if (-not (Test-Path -LiteralPath (Join-Path $project 'node_modules/next/package.json'))) {
    & npm.cmd install
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
  }
  & npm.cmd run setup
  if ($LASTEXITCODE -ne 0) { throw 'Project database setup failed.' }
  if ($PrepareOnly) {
    Write-Host 'MySQL and the Folio database are ready. Start the API and web app in separate IDE terminals.'
    exit 0
  }
  Write-Host ''
  Write-Host 'Folio is starting. Open http://127.0.0.1:3100 when the servers are ready.'
  Write-Host 'Keep this window open. Press Ctrl+C to stop Folio.'
  & npm.cmd run dev
  exit $LASTEXITCODE
} catch {
  Write-Host "`n$($_.Exception.Message)" -ForegroundColor Red
  Read-Host 'Press Enter to close'
  exit 1
}
