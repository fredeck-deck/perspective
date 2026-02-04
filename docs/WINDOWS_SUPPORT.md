# Bytebot Windows Support

This document describes how to run bytebot instances with Windows instead of Linux.

## Overview

Bytebot now supports running on Windows through:
1. **Windows Docker Containers** - Run the full bytebot stack using Windows containers
2. **Native Windows** - Run bytebotd directly on a Windows machine
3. **Hybrid Mode** - Run the desktop on Windows with other services on Linux

## Prerequisites

### For Windows Containers
- Windows 10/11 Pro, Enterprise, or Education (64-bit)
- Windows Server 2019 or 2022
- Docker Desktop with Windows containers enabled
- At least 8GB RAM (16GB recommended)
- 50GB free disk space

### For Native Windows
- Windows 10/11 (any edition)
- Node.js 20.x LTS
- Visual Studio Build Tools 2022 (for native modules)
- Git

## Quick Start

### Option 1: Windows Docker Containers

1. **Enable Windows Containers in Docker Desktop**
   - Right-click Docker Desktop tray icon
   - Select "Switch to Windows containers..."

2. **Build and run**
   ```powershell
   cd docker
   docker-compose -f docker-compose.windows.yml up -d
   ```

3. **Access the UI**
   - Web UI: http://localhost:19992
   - VNC: localhost:15900
   - API: http://localhost:19990

### Option 2: Native Windows Installation

1. **Install dependencies**
   ```powershell
   # Install Chocolatey (if not installed)
   Set-ExecutionPolicy Bypass -Scope Process -Force
   iex ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))

   # Install required tools
   choco install -y nodejs-lts git visualstudio2022buildtools python3
   ```

2. **Clone and build**
   ```powershell
   git clone https://github.com/bytebot-ai/bytebot.git
   cd bytebot/packages/bytebotd
   npm install --build-from-source
   npm run build
   ```

3. **Run bytebotd**
   ```powershell
   .\scripts\windows\start.bat
   ```

### Option 3: Hybrid Mode (Recommended for Development)

Run Linux containers for the agent, UI, and database, but use a Windows machine for the desktop:

1. **On a Linux/Mac machine or WSL2**, start the supporting services:
   ```bash
   docker-compose -f docker-compose.core.yml up -d
   ```

2. **On your Windows machine**, run bytebotd natively:
   ```powershell
   cd packages/bytebotd
   npm install --build-from-source
   npm run build
   $env:BYTEBOT_PLATFORM = "windows"
   node dist/main.js
   ```

## Architecture Changes for Windows

### Cross-Platform Abstractions

The codebase now includes platform abstractions in `packages/shared/src/utils/`:

- **platform.utils.ts** - Platform detection and path utilities
- **command.utils.ts** - Cross-platform command execution

### Key Differences

| Feature | Linux | Windows |
|---------|-------|---------|
| Display | X11/Xvfb | Native Windows Desktop |
| Window Management | wmctrl | Win32 API via PowerShell |
| Clipboard | xclip | PowerShell Set-Clipboard |
| Terminal | xfce4-terminal | Windows Terminal |
| File Manager | Thunar | Explorer |
| Browser | Firefox ESR | Microsoft Edge |
| Paths | /home/user | C:\Users\{username} |

### Application Mappings

| Abstract Name | Linux | Windows |
|--------------|-------|---------|
| browser | firefox-esr | msedge |
| password-manager | 1password | 1password |
| email | thunderbird | outlook |
| code-editor | code | code |
| terminal | xfce4-terminal | wt (Windows Terminal) |
| file-manager | thunar | explorer |

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `BYTEBOT_PLATFORM` | Force platform detection | Auto-detected |
| `BYTEBOT_USER` | User for file operations | `user` (Linux), current user (Windows) |
| `PORT` | API port | 9990 |

### Windows-Specific Settings

Create a `.env` file in the docker directory:

```env
BYTEBOT_PLATFORM=windows
ANTHROPIC_API_KEY=your-key-here
OPENAI_API_KEY=your-key-here
```

## Troubleshooting

### VNC Not Working
- Ensure TightVNC or RealVNC is installed
- Check that port 5900 is not blocked by firewall
- Verify VNC service is running: `Get-Service *vnc*`

### Native Module Build Failures
- Ensure Visual Studio Build Tools 2022 is installed with C++ workload
- Run `npm rebuild --build-from-source`
- Check that Python 3.x is in PATH

### Container Won't Start
- Verify Docker is in Windows containers mode
- Check available disk space
- Review logs: `docker logs bytebot-desktop-windows`

### Permission Errors
- Run PowerShell as Administrator for initial setup
- Ensure the user has write access to temp directories

## Known Limitations

1. **Windows Container Isolation** - Windows containers have different isolation modes than Linux containers
2. **GUI Access** - VNC performance may be slower than Linux's noVNC setup
3. **Native Modules** - Some native modules may need to be rebuilt for Windows
4. **Path Handling** - Some edge cases with path separators may exist

## Development

### Running Tests on Windows
```powershell
cd packages/bytebotd
npm test
```

### Building for Windows
```powershell
npm run build
```

### Debugging
Set the environment variable for verbose logging:
```powershell
$env:DEBUG = "bytebot:*"
node dist/main.js
```

## Contributing

When adding new features, ensure they work on both Linux and Windows by:

1. Using the platform utilities from `@bytebot/shared`
2. Testing on both platforms
3. Documenting any platform-specific behavior

Example:
```typescript
import { isWindows, getDesktopPath, copyToClipboard } from '@bytebot/shared';

// Use cross-platform path
const desktopPath = getDesktopPath();

// Use cross-platform clipboard
await copyToClipboard(text);

// Platform-specific logic when necessary
if (isWindows()) {
  // Windows-specific code
} else {
  // Linux-specific code
}
```
