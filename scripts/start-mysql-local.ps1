# Starts the no-admin local MySQL instance used on this machine (see README, "Local MySQL without admin rights").
# Not needed if MySQL is installed as a Windows service.
$root = Join-Path $env:LOCALAPPDATA 'EquipShare-MySQL'
$ini = Join-Path $root 'my.ini'
$mysqld = 'C:\Program Files\MySQL\MySQL Server 8.4\bin\mysqld.exe'

function Test-MySqlPort { Test-NetConnection 127.0.0.1 -Port 3306 -InformationLevel Quiet -WarningAction SilentlyContinue }

if (Test-MySqlPort) { Write-Output 'MySQL is already running on 127.0.0.1:3306.'; exit 0 }
if (-not (Test-Path $ini)) { Write-Error "No local MySQL configuration at $ini."; exit 1 }

Start-Process -FilePath $mysqld -ArgumentList "--defaults-file=`"$ini`"" -WindowStyle Hidden
foreach ($i in 1..30) {
    Start-Sleep -Seconds 1
    if (Test-MySqlPort) { Write-Output 'MySQL started on 127.0.0.1:3306.'; exit 0 }
}
Write-Error "MySQL did not start. See $(Join-Path $root 'mysqld.err')."
exit 1
