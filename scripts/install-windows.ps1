$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'release\PEEP-win-x64'
$folder = Join-Path $env:LOCALAPPDATA 'Programs\PEEP'
$exe = Join-Path $folder 'PEEP.exe'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'PEEP.lnk'
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$name = "PEEP - $sid"
if (!(Test-Path -LiteralPath "$source\PEEP.exe") -or (Test-Path -LiteralPath "$source\.env")) {
    throw 'Build a clean package with npm run package:win first.'
}
if (Get-Process PEEP -ErrorAction SilentlyContinue | Where-Object Path -eq $exe) {
    throw 'Quit PEEP from its tray menu before updating.'
}
New-Item -ItemType Directory -Force -Path $folder | Out-Null
Get-ChildItem -LiteralPath $source -Force | Copy-Item -Destination $folder -Recurse -Force
# Keep credentials in the existing project .env, never in shortcuts or arguments.
[IO.File]::WriteAllText((Join-Path $folder 'peep-config-path.txt'),(Join-Path $root '.env'))
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$shortcut.TargetPath = $exe
$shortcut.Arguments = '--open'
$shortcut.WorkingDirectory = $folder
$shortcut.Save()

# Current interactive account only. No password, elevation or wake-from-sleep request.
$service = New-Object -ComObject Schedule.Service
$service.Connect()
$task = $service.NewTask(0)
$task.RegistrationInfo.Description = 'Start PEEP in the tray at sign-in, resume or unlock. Disable this task to turn off automatic start.'
$task.Principal.UserId = $sid
$task.Principal.LogonType = 3
$task.Principal.RunLevel = 0
$task.Settings.DisallowStartIfOnBatteries = $false
$task.Settings.StopIfGoingOnBatteries = $false
$task.Settings.ExecutionTimeLimit = 'PT0S'
$task.Settings.MultipleInstances = 2
$task.Settings.WakeToRun = $false
$login = $task.Triggers.Create(9)
$login.UserId = $sid
$unlock = $task.Triggers.Create(11)
$unlock.UserId = $sid
$unlock.StateChange = 8
$resume = $task.Triggers.Create(0)
$resume.Subscription = '<QueryList><Query Id="0" Path="System"><Select Path="System">*[System[Provider[@Name="Microsoft-Windows-Kernel-Power"] and (EventID=107 or EventID=507)]]</Select></Query></QueryList>'
$action = $task.Actions.Create(0)
$action.Path = $exe
$action.WorkingDirectory = $folder
$action.Arguments = '--background'
$registered = $service.GetFolder('\').RegisterTaskDefinition($name,$task,6,$sid,$null,3)
$registered.Run($null) | Out-Null
Start-Sleep -Seconds 4
Get-Process PEEP,PeepCapture -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$folder\*" } | Select-Object ProcessName,Id,Responding,MainWindowTitle
Write-Output "Start menu: $link"
Write-Output "Task state: $($registered.State), triggers: $($registered.Definition.Triggers.Count)"
