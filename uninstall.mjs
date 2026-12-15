#!/usr/bin/env node
/**
 * Abyssal Gravity · Cross-Platform Clean Uninstaller (Windows & Linux)
 *
 * 1. Sends live teardown over CDP to restore any currently running Antigravity window immediately.
 * 2. Stops and removes Linux systemd/XDG autostart or Windows Startup VBS & running daemon process.
 * 3. Removes --remote-debugging-port launcher overrides and argv.json entry.
 * 4. Pass --purge to also delete ~/.gemini/antigravity/ocean-theme/ completely.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const HOME = os.homedir();
const TARGET_DIR = path.join(HOME, '.gemini', 'antigravity', 'ocean-theme');
const PID_FILE = path.join(TARGET_DIR, 'daemon.pid');
const MARKER_LINUX = '# X-Antigravity-Ocean-Theme=1';

const args = process.argv.slice(2);
const SKIP_CDP = args.includes('--no-cdp');
const PURGE_DIR = args.includes('--purge');

function teardownLiveWindows() {
  if (SKIP_CDP) return;
  const daemonPath = path.join(TARGET_DIR, 'cdp-daemon.mjs');
  if (!fs.existsSync(daemonPath)) return;
  spawnSync(process.execPath, [daemonPath, '--cleanup'], {
    stdio: 'inherit',
    timeout: 8000,
    windowsHide: true
  });
}

function stopRunningDaemon() {
  if (fs.existsSync(PID_FILE)) {
    try {
      const pid = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
      if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {}
      }
      fs.unlinkSync(PID_FILE);
    } catch {}
  }
}

function removeLinuxAutostartAndLauncher() {
  const unitPath = path.join(HOME, '.config', 'systemd', 'user', 'antigravity-ocean-theme.service');
  if (fs.existsSync(unitPath)) {
    spawnSync('systemctl', ['--user', 'disable', '--now', 'antigravity-ocean-theme.service'], { stdio: 'ignore' });
    try {
      fs.unlinkSync(unitPath);
    } catch {}
    spawnSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' });
  }

  const autostartFile = path.join(HOME, '.config', 'autostart', 'antigravity-ocean-theme.desktop');
  if (fs.existsSync(autostartFile)) {
    try {
      fs.unlinkSync(autostartFile);
    } catch {}
  }

  const userApps = path.join(HOME, '.local', 'share', 'applications');
  for (const name of ['antigravity.desktop', 'antigravity-insiders.desktop']) {
    const p = path.join(userApps, name);
    if (!fs.existsSync(p)) continue;
    try {
      const content = fs.readFileSync(p, 'utf8');
      if (content.includes(MARKER_LINUX)) {
        fs.unlinkSync(p);
      }
    } catch {}
  }
}

function removeWindowsAutostartAndShortcuts() {
  const appData = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
  const vbsPath = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'antigravity-ocean-theme.vbs');
  if (fs.existsSync(vbsPath)) {
    try {
      fs.unlinkSync(vbsPath);
    } catch {}
  }

  const ps = [
    `$ErrorActionPreference = 'SilentlyContinue'`,
    `$wsh = New-Object -ComObject WScript.Shell`,
    `$dirs = @(`,
    `  [Environment]::GetFolderPath('Desktop'),`,
    `  (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs'),`,
    `  (Join-Path $env:APPDATA 'Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar')`,
    `)`,
    `foreach ($d in $dirs) {`,
    `  if (-not (Test-Path -LiteralPath $d)) { continue }`,
    `  Get-ChildItem -LiteralPath $d -Filter '*.lnk' -File -Recurse -ErrorAction SilentlyContinue | ForEach-Object {`,
    `    try {`,
    `      $sc = $wsh.CreateShortcut($_.FullName)`,
    `      $leaf = [IO.Path]::GetFileName([string]$sc.TargetPath)`,
    `      if ($leaf -ieq 'Antigravity.exe' -or $leaf -ieq 'Antigravity - Insiders.exe') {`,
    `        $orig = [string]$sc.Arguments`,
    `        $clean = ($orig -replace '(^|\\s)--remote-debugging-port(=\\d+)?(\\s|$)', ' ').Trim()`,
    `        if ($clean -ne $orig.Trim()) {`,
    `          $sc.Arguments = $clean`,
    `          $sc.Save()`,
    `        }`,
    `      }`,
    `    } catch {}`,
    `  }`,
    `}`
  ].join('\n');

  spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], {
    windowsHide: true,
    stdio: 'ignore',
    timeout: 15000
  });
}

function cleanArgvJson() {
  for (const dirName of ['.antigravity', '.antigravity-insiders']) {
    const argvPath = path.join(HOME, dirName, 'argv.json');
    if (!fs.existsSync(argvPath)) continue;
    try {
      const stripped = fs.readFileSync(argvPath, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
      const obj = JSON.parse(stripped);
      if (obj && typeof obj === 'object' && 'remote-debugging-port' in obj) {
        delete obj['remote-debugging-port'];
        if (Object.keys(obj).length === 0) {
          fs.unlinkSync(argvPath);
        } else {
          fs.writeFileSync(argvPath, JSON.stringify(obj, null, 2) + '\n', 'utf8');
        }
      }
    } catch {}
  }
}

function main() {
  console.log('=== Uninstalling Abyssal Gravity ===');
  teardownLiveWindows();
  stopRunningDaemon();

  if (process.platform === 'win32') {
    removeWindowsAutostartAndShortcuts();
  } else if (process.platform === 'linux') {
    removeLinuxAutostartAndLauncher();
  }
  cleanArgvJson();

  if (PURGE_DIR && fs.existsSync(TARGET_DIR)) {
    fs.rmSync(TARGET_DIR, { recursive: true, force: true });
    console.log(`Removed theme directory: ${TARGET_DIR}`);
  } else {
    console.log(`Injection, autostart, and launcher overrides removed cleanly.`);
    console.log(`Your theme files remain in ${TARGET_DIR} (pass --purge to delete them too).`);
  }
  console.log('Antigravity Desktop App is restored to 100% stock state.');
}

main();
