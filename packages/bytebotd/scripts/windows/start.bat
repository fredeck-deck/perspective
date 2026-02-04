@echo off
REM -----------------------------------------------------------------------------
REM Bytebot Windows Startup Batch Script
REM -----------------------------------------------------------------------------
REM This batch file launches the PowerShell startup script
REM -----------------------------------------------------------------------------

echo Starting Bytebot for Windows...
powershell -ExecutionPolicy Bypass -File "%~dp0start-bytebot.ps1" %*
