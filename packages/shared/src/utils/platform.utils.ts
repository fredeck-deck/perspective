/**
 * Platform detection and cross-platform utilities for bytebot
 * Supports both Linux and Windows environments
 */

import * as os from 'os';
import * as path from 'path';

export type Platform = 'linux' | 'windows' | 'darwin';

/**
 * Detects the current platform
 */
export function getPlatform(): Platform {
  const platform = process.platform;
  if (platform === 'win32') return 'windows';
  if (platform === 'darwin') return 'darwin';
  return 'linux';
}

/**
 * Check if running on Windows
 */
export function isWindows(): boolean {
  return getPlatform() === 'windows';
}

/**
 * Check if running on Linux
 */
export function isLinux(): boolean {
  return getPlatform() === 'linux';
}

/**
 * Check if running on macOS
 */
export function isDarwin(): boolean {
  return getPlatform() === 'darwin';
}

/**
 * Get the home directory path
 */
export function getHomePath(): string {
  return process.env.USERPROFILE || process.env.HOME || os.homedir();
}

/**
 * Get the temp directory path
 */
export function getTempPath(): string {
  return process.env.TEMP || process.env.TMP || os.tmpdir();
}

/**
 * Get the desktop path
 */
export function getDesktopPath(): string {
  const home = getHomePath();
  return path.join(home, 'Desktop');
}

/**
 * Get the bytebot screenshots directory
 */
export function getScreenshotDir(): string {
  return path.join(getTempPath(), 'bytebot-screenshots');
}

/**
 * Get the bytebot temp file prefix path
 */
export function getTempFilePath(prefix: string): string {
  const randomSuffix = `${Date.now()}_${Math.random().toString(36).substring(7)}`;
  return path.join(getTempPath(), `${prefix}_${randomSuffix}`);
}

/**
 * Get the display environment variable for X11 (Linux only)
 */
export function getDisplayEnv(): Record<string, string> {
  if (isLinux()) {
    return { DISPLAY: ':0.0' };
  }
  return {};
}

/**
 * Get the user running bytebot (for sudo operations on Linux)
 */
export function getBytebotUser(): string {
  return process.env.BYTEBOT_USER || 'user';
}

/**
 * Application identifiers that map to platform-specific executables
 */
export type ApplicationId =
  | 'browser'
  | 'password-manager'
  | 'email'
  | 'code-editor'
  | 'terminal'
  | 'file-manager'
  | 'desktop';

/**
 * Application configuration for each platform
 */
export interface ApplicationConfig {
  command: string;
  processIdentifier: string;
  args?: string[];
}

/**
 * Get application configuration for the current platform
 */
export function getApplicationConfig(appId: ApplicationId): ApplicationConfig {
  const platform = getPlatform();

  const configs: Record<Platform, Record<ApplicationId, ApplicationConfig>> = {
    linux: {
      browser: { command: 'firefox-esr', processIdentifier: 'Navigator.firefox-esr' },
      'password-manager': { command: '1password', processIdentifier: '1password.1Password' },
      email: { command: 'thunderbird', processIdentifier: 'Mail.thunderbird' },
      'code-editor': { command: 'code', processIdentifier: 'code.Code' },
      terminal: { command: 'xfce4-terminal', processIdentifier: 'xfce4-terminal.Xfce4-Terminal' },
      'file-manager': { command: 'thunar', processIdentifier: 'Thunar' },
      desktop: { command: 'wmctrl', processIdentifier: 'xfdesktop.Xfdesktop', args: ['-k', 'on'] },
    },
    windows: {
      browser: { command: 'msedge', processIdentifier: 'msedge.exe' },
      'password-manager': { command: '1password', processIdentifier: '1password.exe' },
      email: { command: 'outlook', processIdentifier: 'OUTLOOK.EXE' },
      'code-editor': { command: 'code', processIdentifier: 'Code.exe' },
      terminal: { command: 'wt', processIdentifier: 'WindowsTerminal.exe' },
      'file-manager': { command: 'explorer', processIdentifier: 'explorer.exe' },
      desktop: { command: 'explorer', processIdentifier: 'explorer.exe', args: ['shell:::{3080F90D-D7AD-11D9-BD98-0000947B0257}'] },
    },
    darwin: {
      browser: { command: 'open', processIdentifier: 'Safari', args: ['-a', 'Safari'] },
      'password-manager': { command: 'open', processIdentifier: '1Password', args: ['-a', '1Password'] },
      email: { command: 'open', processIdentifier: 'Mail', args: ['-a', 'Mail'] },
      'code-editor': { command: 'open', processIdentifier: 'Code', args: ['-a', 'Visual Studio Code'] },
      terminal: { command: 'open', processIdentifier: 'Terminal', args: ['-a', 'Terminal'] },
      'file-manager': { command: 'open', processIdentifier: 'Finder', args: ['-a', 'Finder'] },
      desktop: { command: 'open', processIdentifier: 'Finder', args: ['-a', 'Finder'] },
    },
  };

  return configs[platform][appId];
}

/**
 * Map legacy application names to new application IDs
 */
export function mapLegacyApplicationName(legacyName: string): ApplicationId {
  const mapping: Record<string, ApplicationId> = {
    firefox: 'browser',
    '1password': 'password-manager',
    thunderbird: 'email',
    vscode: 'code-editor',
    terminal: 'terminal',
    directory: 'file-manager',
    desktop: 'desktop',
  };

  return mapping[legacyName] || 'browser';
}
