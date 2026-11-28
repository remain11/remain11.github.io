[CmdletBinding()]
param(
    [int]$IntervalMinutes = 5,
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$TaskName = 'remain11-homepage-notes-sync'
$repoRoot = Split-Path -Parent $PSScriptRoot

if ($Uninstall) {
    $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($task) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "已删除计划任务：$TaskName"
    }
    else {
        Write-Host "计划任务不存在：$TaskName"
    }
    return
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw '未找到 node，请先安装 Node.js 并加入 PATH。'
}

$vbs = Join-Path $PSScriptRoot 'run-sync-hidden.vbs'
if (-not (Test-Path $vbs)) {
    throw "找不到隐藏启动脚本：$vbs"
}

$userId = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

$action = New-ScheduledTaskAction `
    -Execute 'wscript.exe' `
    -Argument "`"$vbs`"" `
    -WorkingDirectory $repoRoot

$triggerLogon = New-ScheduledTaskTrigger -AtLogOn -User $userId
$triggerRepeat = New-ScheduledTaskTrigger `
    -Once `
    -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)

$principal = New-ScheduledTaskPrincipal `
    -UserId $userId `
    -LogonType Interactive `
    -RunLevel Limited

$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
$settings.Hidden = $true

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger @($triggerLogon, $triggerRepeat) `
    -Principal $principal `
    -Settings $settings `
    -Description "每 $IntervalMinutes 分钟检查本地 Markdown 笔记，有变化时自动 commit + push 到 remain11.github.io" `
    -Force | Out-Null

$task = Get-ScheduledTask -TaskName $TaskName
Write-Host "已安装计划任务：$TaskName"
Write-Host "运行用户：$userId"
Write-Host "检查间隔：每 $IntervalMinutes 分钟（登录时也会触发一次）"
Write-Host "日志文件：$repoRoot\.sync\sync.log"
Write-Host ''
Write-Host '可用的管理命令：'
Write-Host "  Start-ScheduledTask -TaskName $TaskName"
Write-Host "  Disable-ScheduledTask -TaskName $TaskName"
Write-Host "  .\scripts\install-sync-task.ps1 -Uninstall"
Write-Host "  .\scripts\install-sync-task.ps1 -IntervalMinutes 10"
