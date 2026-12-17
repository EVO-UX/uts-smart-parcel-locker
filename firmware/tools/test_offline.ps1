$ErrorActionPreference='Stop'
$projectRoot=Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
    New-Item -ItemType Directory -Path test\output -Force | Out-Null
    $flags=@('-std=c11','-D__USE_MINGW_ANSI_STDIO=1','-Wall','-Wextra','-Werror','-I','main','-I','main/core')
    & gcc @flags main/core/door_indicator.c test/test_door_indicator.c -o test/output/test_door_indicator.exe
    if($LASTEXITCODE -ne 0){throw 'Indicator test compilation failed'}
    & .\test\output\test_door_indicator.exe
    if($LASTEXITCODE -ne 0){throw 'Indicator tests failed'}
    & gcc @flags main/core/model.c main/core/sensor_filter.c main/core/servo_math.c main/core/command_parser.c main/core/locker_controller.c test/test_core.c -o test/output/test_core.exe
    if($LASTEXITCODE -ne 0){throw 'Core test compilation failed'}
    & .\test\output\test_core.exe
    if($LASTEXITCODE -ne 0){throw 'Core tests failed'}
    $jsonRoot='C:/esp/v5.5.6/esp-idf/components/json/cJSON'
    & gcc @flags -I $jsonRoot main/core/command_parser.c main/services/serial_commands.c "$jsonRoot/cJSON.c" test/test_transport.c -o test/output/test_transport.exe
    if($LASTEXITCODE -ne 0){throw 'Transport test compilation failed'}
    & .\test\output\test_transport.exe
    if($LASTEXITCODE -ne 0){throw 'Transport tests failed'}
    & gcc @flags -I $jsonRoot main/core/model.c main/services/cloud_command.c "$jsonRoot/cJSON.c" test/test_cloud_command.c -o test/output/test_cloud_command.exe
    if($LASTEXITCODE -ne 0){throw 'Cloud command test compilation failed'}
    & .\test\output\test_cloud_command.exe
    if($LASTEXITCODE -ne 0){throw 'Cloud command tests failed'}
    & gcc @flags -I test/stubs main/core/model.c main/services/storage.c test/test_storage.c -o test/output/test_storage.exe
    if($LASTEXITCODE -ne 0){throw 'Storage test compilation failed'}
    & .\test\output\test_storage.exe
    if($LASTEXITCODE -ne 0){throw 'Storage tests failed'}
    & gcc @flags main/core/model.c main/core/locker_controller.c main/services/ui.c test/render_screens.c -o test/output/render_screens.exe
    if($LASTEXITCODE -ne 0){throw 'UI test compilation failed'}
    & .\test\output\render_screens.exe
    if($LASTEXITCODE -ne 0){throw 'UI rendering failed'}
} finally {Pop-Location}
