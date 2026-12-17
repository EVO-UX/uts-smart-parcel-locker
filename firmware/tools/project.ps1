param(
    [ValidateSet('build', 'flash', 'monitor')]
    [string]$Action = 'build',
    [ValidateSet('locker', 'servo_test', 'hardware_check', 'wiring_check', 'rfid_pin_check')]
    [string]$Target = 'locker',
    [string]$Port = 'COM8'
)
$ErrorActionPreference = 'Stop'
if ($Target -eq 'rfid_pin_check' -and $Action -ne 'build') {
    throw 'For RFID pin testing, build this target, then use tools/run_rfid_pin_check.py to back up and restore the locker app.'
}
. "$PSScriptRoot\idf_env.ps1"
$studentProjectRoot = Split-Path -Parent $PSScriptRoot
$studentSourceDir = if ($Target -ne 'locker') {
    Join-Path $studentProjectRoot "examples\$Target"
} else { $studentProjectRoot }
$studentPython = Join-Path $env:IDF_PYTHON_ENV_PATH 'Scripts\python.exe'
if ($Action -eq 'monitor') {
    if($Target -eq 'locker') {
        & $studentPython "$PSScriptRoot\locker_terminal.py" --port $Port
    } else {
        & $studentPython -u "$PSScriptRoot\monitor.py" --port $Port --log-dir "$studentSourceDir\logs"
    }
} elseif ($Action -eq 'flash') {
    & $studentPython "$PSScriptRoot\check_device.py" --port $Port
    if($LASTEXITCODE -ne 0){exit $LASTEXITCODE}
    & $studentPython "$env:IDF_PATH\tools\idf.py" -C $studentSourceDir -p $Port -DIDF_TARGET=esp32c6 flash
} else {
    & $studentPython "$env:IDF_PATH\tools\idf.py" -C $studentSourceDir -DIDF_TARGET=esp32c6 build
}
exit $LASTEXITCODE
