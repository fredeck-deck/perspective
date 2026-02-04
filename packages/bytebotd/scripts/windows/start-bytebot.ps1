# -----------------------------------------------------------------------------
# Bytebot Windows Startup Script
# -----------------------------------------------------------------------------
# This script initializes the Windows bytebot environment and starts all services
# -----------------------------------------------------------------------------

param(
    [switch]$NoVnc,
    [int]$VncPort = 5900,
    [int]$ApiPort = 9990
)

$ErrorActionPreference = "Stop"

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Bytebot Windows Startup" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# -----------------------------------------------------------------------------
# Function definitions
# -----------------------------------------------------------------------------

function Write-Status {
    param([string]$Message, [string]$Status = "INFO")
    $color = switch ($Status) {
        "OK" { "Green" }
        "WARN" { "Yellow" }
        "ERROR" { "Red" }
        default { "White" }
    }
    Write-Host "[$Status] $Message" -ForegroundColor $color
}

function Test-Command {
    param([string]$Command)
    $null -ne (Get-Command $Command -ErrorAction SilentlyContinue)
}

function Start-ServiceWithRetry {
    param(
        [string]$Name,
        [scriptblock]$StartScript,
        [int]$MaxRetries = 3
    )

    for ($i = 1; $i -le $MaxRetries; $i++) {
        try {
            Write-Status "Starting $Name (attempt $i/$MaxRetries)..."
            & $StartScript
            Write-Status "$Name started successfully" "OK"
            return $true
        }
        catch {
            Write-Status "Failed to start $Name : $_" "WARN"
            if ($i -lt $MaxRetries) {
                Start-Sleep -Seconds 2
            }
        }
    }

    Write-Status "Failed to start $Name after $MaxRetries attempts" "ERROR"
    return $false
}

# -----------------------------------------------------------------------------
# Environment setup
# -----------------------------------------------------------------------------

Write-Status "Setting up environment variables..."

# Set bytebot-specific environment variables
$env:BYTEBOT_PLATFORM = "windows"
$env:TEMP = if ($env:TEMP) { $env:TEMP } else { "C:\Windows\Temp" }
$env:USERPROFILE = if ($env:USERPROFILE) { $env:USERPROFILE } else { "C:\Users\ContainerUser" }

# Ensure screenshot directory exists
$screenshotDir = Join-Path $env:TEMP "bytebot-screenshots"
if (!(Test-Path $screenshotDir)) {
    New-Item -ItemType Directory -Force -Path $screenshotDir | Out-Null
    Write-Status "Created screenshot directory: $screenshotDir" "OK"
}

# Ensure Desktop directory exists
$desktopDir = Join-Path $env:USERPROFILE "Desktop"
if (!(Test-Path $desktopDir)) {
    New-Item -ItemType Directory -Force -Path $desktopDir | Out-Null
    Write-Status "Created Desktop directory: $desktopDir" "OK"
}

# -----------------------------------------------------------------------------
# Start VNC Server (optional)
# -----------------------------------------------------------------------------

if (!$NoVnc) {
    Write-Status "Checking for VNC server..."

    $vncPaths = @(
        "C:\Program Files\TightVNC\tvnserver.exe",
        "C:\Program Files (x86)\TightVNC\tvnserver.exe",
        "C:\Program Files\RealVNC\VNC Server\vncserver.exe"
    )

    $vncExe = $vncPaths | Where-Object { Test-Path $_ } | Select-Object -First 1

    if ($vncExe) {
        $vncStarted = Start-ServiceWithRetry -Name "VNC Server" -StartScript {
            Start-Process -FilePath $vncExe -ArgumentList "-run" -NoNewWindow
        }

        if ($vncStarted) {
            Write-Status "VNC Server listening on port $VncPort" "OK"
        }
    }
    else {
        Write-Status "VNC Server not found. Remote desktop access will not be available." "WARN"
        Write-Status "Install TightVNC or RealVNC for remote desktop functionality." "WARN"
    }
}
else {
    Write-Status "VNC Server disabled by --NoVnc flag" "INFO"
}

# -----------------------------------------------------------------------------
# Start bytebotd
# -----------------------------------------------------------------------------

Write-Status "Starting bytebotd service..."

$bytebotPath = "C:\bytebot\bytebotd"
$mainJs = Join-Path $bytebotPath "dist\main.js"

if (!(Test-Path $mainJs)) {
    Write-Status "bytebotd main.js not found at: $mainJs" "ERROR"
    exit 1
}

# Set the port environment variable
$env:PORT = $ApiPort

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "  Bytebot is starting..." -ForegroundColor Green
Write-Host "  API Port: $ApiPort" -ForegroundColor Green
if (!$NoVnc) {
    Write-Host "  VNC Port: $VncPort" -ForegroundColor Green
}
Write-Host "========================================" -ForegroundColor Green
Write-Host ""

# Start node and keep it in the foreground
Set-Location $bytebotPath
& node $mainJs
