#!/usr/bin/env node
/**
 * Abyssal Gravity · Cross-Platform Installer (Windows & Linux)
 *
 * Installs theme files safely into ~/.gemini/antigravity/ocean-theme/ (via os.homedir()),
 * enables non-invasive local CDP launch flag (--remote-debugging-port=0) without touching app.asar,
 * and registers a lightweight background watcher service for hot-reload & auto-injection.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const HOME = os.homedir();
const TARGET_DIR = path.join(HOME, '.gemini', 'antigravity', 'ocean-theme');
const ASSETS_DIR = path.join(TARGET_DIR, 'assets');
const MARKER_LINUX = '# X-Antigravity-Ocean-Theme=1';

const args = process.argv.slice(2);
const FORCE_CONFIG = args.includes('--reset-config');
const NO_SERVICE = args.includes('--no-service');

function copyIfDifferent(src, dest) {
  if (path.resolve(src) === path.resolve(dest)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

function deployThemeFiles() {
  fs.mkdirSync(TARGET_DIR, { recursive: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const coreFiles = ['custom.css', 'theme-runtime.js', 'cdp-daemon.mjs', 'install.mjs', 'uninstall.mjs'];
  for (const name of coreFiles) {
    const src = path.join(__dirname, name);
    const dest = path.join(TARGET_DIR, name);
    if (fs.existsSync(src)) {
      copyIfDifferent(src, dest);
      if (process.platform !== 'win32' && name.endsWith('.mjs')) {
        try {
          fs.chmodSync(dest, 0o755);
        } catch {}
      }
    }
  }

  const configDest = path.join(TARGET_DIR, 'config.json');
  const configSrc = path.join(__dirname, 'config.json');
  if (FORCE_CONFIG || !fs.existsSync(configDest)) {
    if (fs.existsSync(configSrc)) {
      copyIfDifferent(configSrc, configDest);
    }
  }
}

function configureArgvJson() {
  const updated = [];
  for (const dirName of ['.antigravity', '.antigravity-insiders']) {
    const dotDir = path.join(HOME, dirName);
    // Only touch Insiders if its folder already exists; always configure Stable
    if (dirName === '.antigravity-insiders' && !fs.existsSync(dotDir)) continue;
    fs.mkdirSync(dotDir, { recursive: true });
    const argvPath = path.join(dotDir, 'argv.json');
    const port = dirName === '.antigravity-insiders' ? 9223 : 9222;
    let obj = {};
    if (fs.existsSync(argvPath)) {
      try {
        const stripped = fs.readFileSync(argvPath, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
        const parsed = JSON.parse(stripped);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed;
      } catch {
        continue;
      }
    }
    if (!obj['remote-debugging-port']) {
      obj['remote-debugging-port'] = port;
      fs.writeFileSync(argvPath, JSON.stringify(obj, null, 2) + '\n', 'utf8');
      updated.push(argvPath);
    }
  }
  return updated;
}

function configureLinuxDesktopLauncher() {
  const sysApps = '/usr/share/applications';
  const userApps = path.join(HOME, '.local', 'share', 'applications');
  const updated = [];

  for (const name of ['antigravity.desktop', 'antigravity-insiders.desktop']) {
    const userPath = path.join(userApps, name);
    const sysPath = path.join(sysApps, name);
    const srcPath = fs.existsSync(userPath) ? userPath : sysPath;
    if (!fs.existsSync(srcPath)) continue;

    let content = fs.readFileSync(srcPath, 'utf8');
    content = content.replace(/^(Exec=.*)$/gm, (line) =>
      /--remote-debugging-port/.test(line) ? line : `${line} --remote-debugging-port=0`
    );
    if (!content.includes(MARKER_LINUX)) {
      content = `${MARKER_LINUX}\n${content}`;
    }

    fs.mkdirSync(userApps, { recursive: true });
    fs.writeFileSync(userPath, content, 'utf8');
    updated.push(userPath);
  }
  return updated;
}

function configureWindowsShortcuts() {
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
    `        if ([string]$sc.Arguments -notmatch '--remote-debugging-port') {`,
    `          $argStr = [string]$sc.Arguments`,
    `          $sc.Arguments = if ($argStr.Trim()) { "$($argStr.Trim()) --remote-debugging-port=0" } else { '--remote-debugging-port=0' }`,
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

function registerLinuxBackgroundWatcher() {
  const daemonPath = path.join(TARGET_DIR, 'cdp-daemon.mjs');
  const nodeExec = process.execPath;

  const hasSystemd = spawnSync('systemctl', ['--user', '--version'], { stdio: 'ignore' }).status === 0;
  if (hasSystemd) {
    const unitDir = path.join(HOME, '.config', 'systemd', 'user');
    fs.mkdirSync(unitDir, { recursive: true });
    const unitPath = path.join(unitDir, 'antigravity-ocean-theme.service');
    const unit = [
      '[Unit]',
      'Description=Abyssal Gravity Theme Watcher for Antigravity',
      'After=default.target',
      '',
      '[Service]',
      `ExecStart="${nodeExec}" "${daemonPath}"`,
      'Restart=always',
      'RestartSec=3',
      'KillMode=process',
      '',
      '[Install]',
      'WantedBy=default.target',
      ''
    ].join('\n');
    fs.writeFileSync(unitPath, unit, 'utf8');
    spawnSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' });
    spawnSync('systemctl', ['--user', 'enable', '--now', 'antigravity-ocean-theme.service'], { stdio: 'ignore' });
    spawnSync('systemctl', ['--user', 'restart', 'antigravity-ocean-theme.service'], { stdio: 'ignore' });
    return { mode: 'systemd-user', path: unitPath };
  }

  // Fallback: XDG Autostart + detached start
  const autostartDir = path.join(HOME, '.config', 'autostart');
  fs.mkdirSync(autostartDir, { recursive: true });
  const autostartFile = path.join(autostartDir, 'antigravity-ocean-theme.desktop');
  const entry = [
    MARKER_LINUX,
    '[Desktop Entry]',
    'Type=Application',
    'Name=Abyssal Gravity Watcher',
    `Exec="${nodeExec}" "${daemonPath}"`,
    'Hidden=false',
    'NoDisplay=true',
    'X-GNOME-Autostart-enabled=true',
    ''
  ].join('\n');
  fs.writeFileSync(autostartFile, entry, 'utf8');

  const child = spawn(nodeExec, [daemonPath], { detached: true, stdio: 'ignore' });
  child.unref();
  return { mode: 'xdg-autostart', path: autostartFile };
}

function registerWindowsBackgroundWatcher() {
  const daemonPath = path.join(TARGET_DIR, 'cdp-daemon.mjs');
  const nodeExec = process.execPath;
  const appData = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
  const startupDir = path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
  fs.mkdirSync(startupDir, { recursive: true });

  const vbsPath = path.join(startupDir, 'antigravity-ocean-theme.vbs');
  const cmd = `"${nodeExec}" "${daemonPath}" --keep-alive`.replace(/"/g, '""');
  const vbs = [
    `' Abyssal Gravity Background Watcher for Antigravity`,
    `Set WshShell = CreateObject("WScript.Shell")`,
    `WshShell.Run "${cmd}", 0, False`,
    ''
  ].join('\r\n');
  fs.writeFileSync(vbsPath, vbs, 'utf8');

  // Start detached hidden immediately
  const child = spawn(nodeExec, [daemonPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  });
  child.unref();

  return { mode: 'windows-startup-vbs', path: vbsPath };
}

function main() {
  console.log('=== Installing Abyssal Gravity (Antigravity Deep Ocean Theme) ===');
  deployThemeFiles();
  console.log(`[1/4] Theme files deployed to: ${TARGET_DIR}`);

  const argvFiles = configureArgvJson();
  console.log(`[2/4] Configured argv.json CDP port: ${argvFiles.length ? argvFiles.join(', ') : 'already configured'}`);

  if (process.platform === 'win32') {
    configureWindowsShortcuts();
    console.log('[3/4] Updated Windows Antigravity shortcuts with --remote-debugging-port=0');
  } else if (process.platform === 'linux') {
    const launchers = configureLinuxDesktopLauncher();
    console.log(`[3/4] Updated Linux desktop launcher(s): ${launchers.length ? launchers.join(', ') : 'none found in /usr/share/applications'}`);
  } else {
    console.log(`[3/4] Skipped platform launcher setup on ${process.platform}`);
  }

  if (!NO_SERVICE) {
    const svc = process.platform === 'win32' ? registerWindowsBackgroundWatcher() : registerLinuxBackgroundWatcher();
    console.log(`[4/4] Background watcher active (${svc.mode}): ${svc.path}`);
  } else {
    console.log('[4/4] Skipped background watcher registration (--no-service).');
  }

  console.log('');
  console.log('Done! Notes:');
  console.log('  - Original app.asar was NOT modified.');
  console.log('  - If Antigravity was already open before install, relaunch it once (from your app launcher or with --remote-debugging-port=0) so the watcher attaches automatically.');
  console.log('  - Any edits to custom.css or config.json hot-reload live with zero restart.');
}

main();
