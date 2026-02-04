/**
 * Cross-platform command execution utilities for bytebot
 * Provides abstraction over Linux and Windows shell commands
 */

import { exec, spawn, SpawnOptions } from 'child_process';
import { promisify } from 'util';
import {
  isWindows,
  isLinux,
  getBytebotUser,
  getDisplayEnv,
  getTempFilePath,
} from './platform.utils';

const execAsync = promisify(exec);

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface SpawnAndForgetOptions {
  detached?: boolean;
  asUser?: boolean;
}

/**
 * Execute a command with elevated/admin privileges
 * On Linux: uses sudo
 * On Windows: runs directly (assumes process has necessary privileges)
 */
export async function execElevated(
  command: string,
  options: { timeout?: number } = {},
): Promise<CommandResult> {
  const { timeout = 5000 } = options;

  if (isLinux()) {
    const user = getBytebotUser();
    const fullCommand = `sudo -u ${user} ${command}`;
    try {
      const { stdout, stderr } = await execAsync(fullCommand, { timeout });
      return { stdout, stderr, exitCode: 0 };
    } catch (error: any) {
      return {
        stdout: error.stdout || '',
        stderr: error.stderr || '',
        exitCode: error.code || 1,
      };
    }
  } else {
    // Windows - run directly
    try {
      const { stdout, stderr } = await execAsync(command, { timeout });
      return { stdout, stderr, exitCode: 0 };
    } catch (error: any) {
      return {
        stdout: error.stdout || '',
        stderr: error.stderr || '',
        exitCode: error.code || 1,
      };
    }
  }
}

/**
 * Spawn a process and don't wait for it (fire and forget)
 */
export function spawnAndForget(
  command: string,
  args: string[],
  options: SpawnAndForgetOptions = {},
): void {
  const { detached = true, asUser = true } = options;

  let finalCommand = command;
  let finalArgs = args;

  if (isLinux() && asUser) {
    const user = getBytebotUser();
    finalArgs = ['-u', user, command, ...args];
    finalCommand = 'sudo';
  }

  const spawnOptions: SpawnOptions = {
    env: { ...process.env, ...getDisplayEnv() },
    stdio: 'ignore',
    detached,
  };

  if (isWindows()) {
    // On Windows, use shell: true for better compatibility
    spawnOptions.shell = true;
  }

  const child = spawn(finalCommand, finalArgs, spawnOptions);
  child.unref();
}

/**
 * Check if a window/process is running
 * On Linux: uses wmctrl
 * On Windows: uses tasklist
 */
export async function isProcessRunning(processIdentifier: string): Promise<boolean> {
  if (isLinux()) {
    try {
      const result = await execElevated(`wmctrl -lx | grep "${processIdentifier}"`, {
        timeout: 5000,
      });
      return result.stdout.trim().length > 0;
    } catch {
      return false;
    }
  } else if (isWindows()) {
    try {
      const result = await execAsync(
        `tasklist /FI "IMAGENAME eq ${processIdentifier}" /NH`,
        { timeout: 5000 },
      );
      return result.stdout.toLowerCase().includes(processIdentifier.toLowerCase());
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Activate (bring to foreground) a window
 * On Linux: uses wmctrl
 * On Windows: uses PowerShell
 */
export function activateWindow(processIdentifier: string): void {
  if (isLinux()) {
    spawnAndForget('wmctrl', ['-x', '-a', processIdentifier]);
  } else if (isWindows()) {
    // Use PowerShell to activate window
    const psScript = `
      Add-Type -TypeDefinition @"
      using System;
      using System.Runtime.InteropServices;
      public class WindowHelper {
        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")]
        public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
      }
"@
      $process = Get-Process -Name "${processIdentifier.replace('.exe', '')}" -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($process) {
        [WindowHelper]::SetForegroundWindow($process.MainWindowHandle)
      }
    `;
    spawnAndForget('powershell', ['-Command', psScript], { asUser: false });
  }
}

/**
 * Maximize a window
 * On Linux: uses wmctrl
 * On Windows: uses PowerShell
 */
export function maximizeWindow(processIdentifier: string): void {
  if (isLinux()) {
    spawnAndForget('wmctrl', ['-x', '-r', processIdentifier, '-b', 'add,maximized_vert,maximized_horz']);
  } else if (isWindows()) {
    const psScript = `
      Add-Type -TypeDefinition @"
      using System;
      using System.Runtime.InteropServices;
      public class WindowHelper {
        [DllImport("user32.dll")]
        public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
      }
"@
      $process = Get-Process -Name "${processIdentifier.replace('.exe', '')}" -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($process) {
        [WindowHelper]::ShowWindow($process.MainWindowHandle, 3)  # SW_MAXIMIZE = 3
      }
    `;
    spawnAndForget('powershell', ['-Command', psScript], { asUser: false });
  }
}

/**
 * Show desktop (minimize all windows)
 * On Linux: uses wmctrl
 * On Windows: uses shell command
 */
export function showDesktop(): void {
  if (isLinux()) {
    spawnAndForget('wmctrl', ['-k', 'on']);
  } else if (isWindows()) {
    // Use shell to toggle desktop
    spawnAndForget('powershell', [
      '-Command',
      '(New-Object -ComObject Shell.Application).ToggleDesktop()',
    ], { asUser: false });
  }
}

/**
 * Launch an application
 * On Linux: uses nohup
 * On Windows: uses start command
 */
export function launchApplication(command: string, args: string[] = []): void {
  if (isLinux()) {
    spawnAndForget('nohup', [command, ...args]);
  } else if (isWindows()) {
    spawnAndForget('cmd', ['/c', 'start', '', command, ...args], { asUser: false });
  }
}

/**
 * Create a directory with proper permissions
 */
export async function mkdirWithPermissions(dirPath: string): Promise<void> {
  if (isLinux()) {
    await execElevated(`mkdir -p "${dirPath}"`);
  } else if (isWindows()) {
    await execAsync(`if not exist "${dirPath}" mkdir "${dirPath}"`);
  }
}

/**
 * Copy a file with proper permissions
 */
export async function copyFileWithPermissions(
  source: string,
  destination: string,
): Promise<void> {
  if (isLinux()) {
    const user = getBytebotUser();
    await execElevated(`cp "${source}" "${destination}"`);
    await execElevated(`chown ${user}:${user} "${destination}"`);
    await execElevated(`chmod 644 "${destination}"`);
  } else if (isWindows()) {
    await execAsync(`copy /Y "${source}" "${destination}"`);
  }
}

/**
 * Get file size
 */
export async function getFileSize(filePath: string): Promise<number> {
  if (isLinux()) {
    const result = await execElevated(`stat -c "%s" "${filePath}"`);
    return parseInt(result.stdout.trim(), 10);
  } else if (isWindows()) {
    const result = await execAsync(
      `powershell -Command "(Get-Item '${filePath}').Length"`,
    );
    return parseInt(result.stdout.trim(), 10);
  }
  return 0;
}

/**
 * Copy text to clipboard
 */
export async function copyToClipboard(text: string): Promise<void> {
  if (isLinux()) {
    return new Promise<void>((resolve, reject) => {
      const child = spawn('xclip', ['-selection', 'clipboard'], {
        env: { ...process.env, ...getDisplayEnv() },
        stdio: ['pipe', 'ignore', 'inherit'],
      });

      child.once('error', reject);
      child.once('close', (code) => {
        code === 0
          ? resolve()
          : reject(new Error(`xclip exited with code ${code}`));
      });

      child.stdin.write(text);
      child.stdin.end();
    });
  } else if (isWindows()) {
    // Use PowerShell's Set-Clipboard
    const tempFile = getTempFilePath('clipboard');
    const fs = await import('fs/promises');
    await fs.writeFile(tempFile, text, 'utf-8');
    await execAsync(`powershell -Command "Get-Content '${tempFile}' | Set-Clipboard"`);
    await fs.unlink(tempFile).catch(() => {});
  }
}
