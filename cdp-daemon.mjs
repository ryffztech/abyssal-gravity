#!/usr/bin/env node
/**
 * Abyssal Gravity · Cross-Platform CDP Watcher & Hot-Reload Daemon
 * Works on Windows and Linux with Node.js 22+ (zero external npm dependencies).
 * Connects strictly to local 127.0.0.1 Chrome DevTools Protocol endpoints without touching app.asar.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const args = process.argv.slice(2);
const hasFlag = (f) => args.includes(f);
function getArg(flag, fallback = null) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && i + 1 < args.length) return args[i + 1];
    if (args[i].startsWith(`${flag}=`)) return args[i].slice(flag.length + 1);
  }
  return fallback;
}

const RUN_ONCE = hasFlag('--once');
const CLEANUP_ONLY = hasFlag('--cleanup');
const THEME_DIR = path.resolve(
  getArg('--theme-dir', path.join(os.homedir(), '.gemini', 'antigravity', 'ocean-theme'))
);
const CSS_PATH = path.join(THEME_DIR, 'custom.css');
const RUNTIME_PATH = path.join(THEME_DIR, 'theme-runtime.js');
const CONFIG_PATH = path.join(THEME_DIR, 'config.json');
const ASSETS_DIR = path.join(THEME_DIR, 'assets');
const PID_FILE = path.join(THEME_DIR, 'daemon.pid');

const DEFAULT_CONFIG = {
  version: 3,
  enabled: true,
  colors: {
    primaryGlow: '#00d4ff',
    backgroundDepth: 0.92,
    glowIntensity: 0.85
  },
  effects: {
    ambientJellyfish: true,
    ambientCount: 9,
    ambientOpacity: 0.65,
    cursorMode: 'follower',
    cursorJellyfish: true,
    cursorSmoothness: 0.12,
    cursorSize: 28,
    sidebarDividerGlow: true,
    waveGlow: true,
    waveSpeed: 6.0,
    sidebarDividerPulse: true,
    volumetricRays: true,
    macTrafficLights: true
  },
  mascot: {
    enabled: false,
    imagePath: '',
    imageData: '',
    position: 'sidebar-divider',
    customX: 24,
    customY: 24,
    scale: 1.0,
    opacity: 0.95
  },
  cdp: {
    fallbackPort: 9222,
    pollIntervalMs: 2000
  }
};

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.avif': 'image/avif'
};

const EXT_BY_MIME = {
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/jpeg': '.jpg',
  'image/avif': '.avif'
};

const HOST_PROBE_EXPR = `(function () {
  try {
    var loc = window.location;
    if (window.__APP_CONFIG__ && window.__APP_CONFIG__.productName === 'antigravity') return 'host';
    if (window.electronNative) return 'host';
    if (document && document.querySelector && document.querySelector('link[href*="/jetbox.css"], body[data-agy-theme], body[data-newux-theme], [data-testid="agent-input-box"], [role="navigation"][aria-label="Sidebar"]')) return 'host';
    if (!document || !document.documentElement || document.readyState === 'loading') return 'pending';
    if (loc && (loc.protocol === 'about:' || loc.protocol === 'data:' || loc.protocol === 'chrome-error:')) return 'pending';
    return 'non_host';
  } catch (e) {
    return 'pending';
  }
})()`;

// ============================================================================
// 1. Config, Asset Hydration & Atomic Persistence
// ============================================================================

function readTextSafe(filePath, fallback = '') {
  try {
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : fallback;
  } catch {
    return fallback;
  }
}

function readJsonSafe(filePath, fallback = {}) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  try {
    fs.renameSync(tmp, filePath);
  } catch {
    fs.copyFileSync(tmp, filePath);
    try {
      fs.unlinkSync(tmp);
    } catch {}
  }
}

function resolveMascotAssetPath(relOrName) {
  if (!relOrName || typeof relOrName !== 'string') return '';
  const base = path.basename(relOrName);
  if (!base || base === '.' || base === '..') return '';
  const candidate = path.join(ASSETS_DIR, base);
  const resolvedAssets = path.resolve(ASSETS_DIR);
  const resolvedCand = path.resolve(candidate);
  if (!resolvedCand.startsWith(resolvedAssets + path.sep)) return '';
  return resolvedCand;
}

function loadHydratedConfig() {
  const raw = readJsonSafe(CONFIG_PATH, DEFAULT_CONFIG);
  const merged = {
    ...DEFAULT_CONFIG,
    ...raw,
    colors: { ...DEFAULT_CONFIG.colors, ...(raw.colors || {}) },
    effects: { ...DEFAULT_CONFIG.effects, ...(raw.effects || {}) },
    mascot: { ...DEFAULT_CONFIG.mascot, ...(raw.mascot || {}) },
    cdp: { ...DEFAULT_CONFIG.cdp, ...(raw.cdp || {}) }
  };

  // Hydrate mascot image from assets/ if imagePath exists on disk
  if (merged.mascot.imagePath && !merged.mascot.imageData) {
    const assetFile = resolveMascotAssetPath(merged.mascot.imagePath);
    if (assetFile && fs.existsSync(assetFile)) {
      try {
        const ext = path.extname(assetFile).toLowerCase();
        const mime = MIME_BY_EXT[ext] || 'image/png';
        const b64 = fs.readFileSync(assetFile).toString('base64');
        merged.mascot.imageData = `data:${mime};base64,${b64}`;
      } catch {}
    }
  }
  return merged;
}

let ignoreNextConfigMtime = 0;

function persistConfigFromRenderer(nextCfg) {
  const toSave = JSON.parse(JSON.stringify(nextCfg || DEFAULT_CONFIG));
  // Keep config.json compact when image is stored inside assets/
  if (toSave.mascot?.imagePath) {
    const assetFile = resolveMascotAssetPath(toSave.mascot.imagePath);
    if (assetFile && fs.existsSync(assetFile)) {
      toSave.mascot.imagePath = `assets/${path.basename(assetFile)}`;
      toSave.mascot.imageData = '';
    }
  }
  ignoreNextConfigMtime = Date.now() + 1200;
  writeJsonAtomic(CONFIG_PATH, toSave);
}

function saveMascotAsset(filename, dataUrl) {
  if (typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/(?:png|webp|gif|jpeg|avif))(?:;[^;]+)*;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buf.length === 0 || buf.length > 12 * 1024 * 1024) return null;

  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const ext = EXT_BY_MIME[mime] || '.png';
  const safeStem = path
    .basename(String(filename || 'mascot'), path.extname(String(filename || '')))
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 48) || 'mascot';
  const finalName = `${safeStem}${ext}`;
  const dest = path.join(ASSETS_DIR, finalName);
  fs.writeFileSync(dest, buf);

  const cfg = loadHydratedConfig();
  cfg.mascot.imagePath = `assets/${finalName}`;
  cfg.mascot.imageData = '';
  cfg.mascot.enabled = true;
  persistConfigFromRenderer(cfg);
  return cfg.mascot.imagePath;
}

function deleteMascotAsset() {
  const cfg = loadHydratedConfig();
  if (cfg.mascot.imagePath) {
    const assetFile = resolveMascotAssetPath(cfg.mascot.imagePath);
    if (assetFile && fs.existsSync(assetFile)) {
      try {
        fs.unlinkSync(assetFile);
      } catch {}
    }
  }
  cfg.mascot.imagePath = '';
  cfg.mascot.imageData = '';
  cfg.mascot.enabled = false;
  persistConfigFromRenderer(cfg);
}

function openThemeFolder() {
  fs.mkdirSync(THEME_DIR, { recursive: true });
  try {
    if (process.platform === 'win32') {
      const child = spawn('explorer.exe', [THEME_DIR], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [THEME_DIR], { detached: true, stdio: 'ignore' });
      child.unref();
    } else {
      const child = spawn('xdg-open', [THEME_DIR], { detached: true, stdio: 'ignore' });
      child.unref();
    }
  } catch {}
}

// ============================================================================
// 2. CDP Endpoint Discovery (Windows & Linux, 127.0.0.1 only)
// ============================================================================

function getCandidatePorts(cfg) {
  const ports = new Set();
  const home = os.homedir();
  const appNames = ['Antigravity', 'Antigravity - Insiders'];

  for (const appName of appNames) {
    let portFile;
    if (process.platform === 'win32') {
      const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
      portFile = path.join(appData, appName, 'DevToolsActivePort');
    } else if (process.platform === 'darwin') {
      portFile = path.join(home, 'Library', 'Application Support', appName, 'DevToolsActivePort');
    } else {
      const xdg = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
      portFile = path.join(xdg, appName, 'DevToolsActivePort');
    }

    try {
      if (fs.existsSync(portFile)) {
        const firstLine = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/)[0];
        const port = parseInt(firstLine, 10);
        if (Number.isInteger(port) && port > 0 && port < 65536) {
          ports.add(port);
        }
      }
    } catch {}
  }

  for (const dotDir of ['.antigravity', '.antigravity-insiders']) {
    const argvPath = path.join(home, dotDir, 'argv.json');
    try {
      if (fs.existsSync(argvPath)) {
        const stripped = fs.readFileSync(argvPath, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
        const m = stripped.match(/"remote-debugging-port"\s*:\s*(\d+)/);
        if (m) {
          const port = parseInt(m[1], 10);
          if (Number.isInteger(port) && port > 0 && port < 65536) ports.add(port);
        }
      }
    } catch {}
  }

  const fallbackPort = Number(cfg?.cdp?.fallbackPort) || 9222;
  if (fallbackPort > 0 && fallbackPort < 65536) ports.add(fallbackPort);

  return Array.from(ports);
}

function httpGetJson(port, reqPath) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      if (!settled) {
        settled = true;
        resolve(v);
      }
    };
    const req = http.get({ host: '127.0.0.1', port, path: reqPath, timeout: 500 }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        done(null);
        return;
      }
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try {
          done(JSON.parse(data));
        } catch {
          done(null);
        }
      });
      res.on('error', () => done(null));
    });
    req.on('error', () => done(null));
    req.on('timeout', () => {
      req.destroy();
      done(null);
    });
  });
}

async function isAntigravityPort(port) {
  const info = await httpGetJson(port, '/json/version');
  if (!info || typeof info !== 'object') return false;
  const browser = String(info.Browser || '');
  const ua = String(info['User-Agent'] || '');
  if (/electron|antigravity/i.test(browser) || /electron\/|antigravity\//i.test(ua)) return true;
  if (/^(?:Headless)?Chrome\/|^Edg\/|^Brave\//i.test(browser)) return false;
  return true;
}

// ============================================================================
// 3. CDP Session Attachment, Bundle Injection & Live Bridge
// ============================================================================

const attachedTargets = new Map();
const attachingIds = new Set();

function buildInjectPayload() {
  const css = readTextSafe(CSS_PATH, '');
  const runtimeSrc = readTextSafe(RUNTIME_PATH, '');
  const config = loadHydratedConfig();
  if (!runtimeSrc) return '';
  const boot = JSON.stringify({ css, config });
  return `window.__OCEAN_BOOT_PAYLOAD__ = ${boot};\n${runtimeSrc}\ndelete window.__OCEAN_BOOT_PAYLOAD__;`;
}

function createCdpClient(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const listeners = new Map();

    const timer = setTimeout(() => {
      try {
        ws.close();
      } catch {}
      reject(new Error('CDP connect timeout'));
    }, 3000);

    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({
        ws,
        send(method, params = {}) {
          return new Promise((res, rej) => {
            if (ws.readyState !== WebSocket.OPEN) {
              rej(new Error('CDP socket closed'));
              return;
            }
            const id = nextId++;
            const reqTimer = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`CDP timeout: ${method}`));
            }, 4000);
            pending.set(id, { res, rej, reqTimer });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        on(method, fn) {
          if (!listeners.has(method)) listeners.set(method, new Set());
          listeners.get(method).add(fn);
        },
        close() {
          try {
            ws.close();
          } catch {}
        }
      });
    });

    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (msg.id && pending.has(msg.id)) {
        const entry = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(entry.reqTimer);
        if (msg.error) entry.rej(new Error(msg.error.message || 'CDP error'));
        else entry.res(msg.result);
      } else if (msg.method && listeners.has(msg.method)) {
        for (const fn of listeners.get(msg.method)) {
          try {
            fn(msg.params || {});
          } catch {}
        }
      }
    });

    const cleanupPending = () => {
      clearTimeout(timer);
      for (const [, entry] of pending.entries()) {
        clearTimeout(entry.reqTimer);
        entry.rej(new Error('CDP disconnected'));
      }
      pending.clear();
    };

    ws.addEventListener('close', cleanupPending);
    ws.addEventListener('error', () => {
      cleanupPending();
      reject(new Error('CDP socket error'));
    });
  });
}

async function handleBridgeCall(rawPayload, sourceTargetId) {
  let msg;
  try {
    msg = JSON.parse(rawPayload);
  } catch {
    return;
  }
  if (!msg || typeof msg !== 'object') return;

  if (msg.action === 'saveConfig' && msg.config) {
    persistConfigFromRenderer(msg.config);
    const hydrated = loadHydratedConfig();
    await broadcastConfig(hydrated, sourceTargetId);
  } else if (msg.action === 'uploadMascot') {
    saveMascotAsset(msg.filename, msg.dataUrl);
    const hydrated = loadHydratedConfig();
    await broadcastConfig(hydrated, sourceTargetId);
  } else if (msg.action === 'deleteMascot') {
    deleteMascotAsset();
    const hydrated = loadHydratedConfig();
    await broadcastConfig(hydrated, sourceTargetId);
  } else if (msg.action === 'openFolder') {
    openThemeFolder();
  } else if (msg.action === 'resetDefault') {
    ignoreNextConfigMtime = Date.now() + 1200;
    writeJsonAtomic(CONFIG_PATH, DEFAULT_CONFIG);
    await broadcastConfig(DEFAULT_CONFIG, null);
  } else if (msg.action === 'uninstall') {
    await teardownAllTargets();
    const uninstallScript = path.join(THEME_DIR, 'uninstall.mjs');
    if (fs.existsSync(uninstallScript)) {
      try {
        const child = spawn(process.execPath, [uninstallScript, '--no-cdp'], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        child.unref();
      } catch {}
    }
    setTimeout(() => process.exit(0), 250);
  }
}

async function broadcastCss(cssText) {
  const expr = `window.__oceanThemeApplyCss && window.__oceanThemeApplyCss(${JSON.stringify(cssText)})`;
  for (const [, entry] of attachedTargets.entries()) {
    await entry.client.send('Runtime.evaluate', { expression: expr, returnByValue: false }).catch(() => {});
    await refreshNewDocScript(entry);
  }
}

async function broadcastConfig(cfg, excludeTargetId = null) {
  const expr = `window.__oceanThemeApplyConfig && window.__oceanThemeApplyConfig(${JSON.stringify(cfg)})`;
  for (const [id, entry] of attachedTargets.entries()) {
    if (excludeTargetId && id === excludeTargetId) {
      await refreshNewDocScript(entry);
      continue;
    }
    await entry.client.send('Runtime.evaluate', { expression: expr, returnByValue: false }).catch(() => {});
    await refreshNewDocScript(entry);
  }
}

async function broadcastFullRuntime() {
  const script = buildInjectPayload();
  if (!script) return;
  for (const [, entry] of attachedTargets.entries()) {
    await entry.client.send('Runtime.evaluate', { expression: script, returnByValue: false }).catch(() => {});
    await refreshNewDocScript(entry);
  }
}

async function refreshNewDocScript(entry) {
  const script = buildInjectPayload();
  if (!script) return;
  try {
    if (entry.docScriptId) {
      await entry.client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.docScriptId }).catch(() => {});
      entry.docScriptId = null;
    }
    const res = await entry.client.send('Page.addScriptToEvaluateOnNewDocument', { source: script });
    entry.docScriptId = res?.identifier || null;
  } catch {}
}

async function teardownAllTargets() {
  for (const [, entry] of attachedTargets.entries()) {
    if (entry.docScriptId) {
      await entry.client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: entry.docScriptId }).catch(() => {});
    }
    await entry.client
      .send('Runtime.evaluate', {
        expression: 'window.__oceanThemeTeardown && window.__oceanThemeTeardown()',
        returnByValue: false
      })
      .catch(() => {});
    entry.client.close();
  }
  attachedTargets.clear();
}

async function attachToTarget(target) {
  const id = String(target.id || '');
  if (!id || attachedTargets.has(id) || attachingIds.has(id)) return false;
  if (!target.webSocketDebuggerUrl) return false;

  attachingIds.add(id);
  try {
    const client = await createCdpClient(target.webSocketDebuggerUrl);
    await client.send('Runtime.enable').catch(() => {});

    const probe = await client
      .send('Runtime.evaluate', { expression: HOST_PROBE_EXPR, returnByValue: true })
      .catch(() => null);
    const probeResult = probe?.result?.value;

    if (probeResult !== 'host') {
      client.close();
      return false;
    }

    if (CLEANUP_ONLY) {
      await client
        .send('Runtime.evaluate', {
          expression: 'window.__oceanThemeTeardown && window.__oceanThemeTeardown()',
          returnByValue: false
        })
        .catch(() => {});
      client.close();
      return true;
    }

    await client.send('Page.enable').catch(() => {});
    await client.send('Runtime.addBinding', { name: '__oceanThemeBridge' }).catch(() => {});

    const entry = { id, url: target.url, client, docScriptId: null };
    attachedTargets.set(id, entry);

    client.on('Runtime.bindingCalled', (params) => {
      if (params.name === '__oceanThemeBridge') {
        void handleBridgeCall(params.payload, id);
      }
    });

    client.ws.addEventListener('close', () => {
      if (attachedTargets.get(id) === entry) {
        attachedTargets.delete(id);
      }
    });

    const script = buildInjectPayload();
    if (script) {
      await client.send('Runtime.evaluate', { expression: script, returnByValue: false });
      await refreshNewDocScript(entry);
      console.log(`[OceanTheme] Attached and injected target ${id.slice(0, 8)} (${target.title || target.url})`);
    }
    return true;
  } catch {
    return false;
  } finally {
    attachingIds.delete(id);
  }
}

function isCandidateTarget(t) {
  if (!t || t.type !== 'page') return false;
  const url = String(t.url || '');
  const title = String(t.title || '');
  if (!url || url.startsWith('devtools://') || url.startsWith('chrome://')) return false;
  if (title.includes('Launchpad')) return false;
  return (
    url.startsWith('http://127.0.0.1') ||
    url.startsWith('https://127.0.0.1') ||
    url.startsWith('http://localhost') ||
    url.startsWith('https://localhost') ||
    url.startsWith('vscode-file://') ||
    url.startsWith('file://')
  );
}

async function scanAndInject() {
  const cfg = loadHydratedConfig();
  const ports = getCandidatePorts(cfg);
  let touched = 0;

  for (const port of ports) {
    const valid = await isAntigravityPort(port);
    if (!valid) continue;
    const targets = await httpGetJson(port, '/json/list');
    if (!Array.isArray(targets)) continue;

    for (const target of targets) {
      if (!isCandidateTarget(target)) continue;
      if (attachedTargets.has(target.id) && !CLEANUP_ONLY) continue;
      const ok = await attachToTarget(target);
      if (ok) touched++;
    }
  }
  return touched;
}

// ============================================================================
// 4. Hot-Reload File Watcher (fs.watch + mtime fallback)
// ============================================================================

function fileSig(p) {
  try {
    const st = fs.statSync(p);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return '0:0';
  }
}

let sigCss = fileSig(CSS_PATH);
let sigConfig = fileSig(CONFIG_PATH);
let sigRuntime = fileSig(RUNTIME_PATH);

async function checkHotReload() {
  if (attachedTargets.size === 0) return;

  const nextRuntime = fileSig(RUNTIME_PATH);
  if (nextRuntime !== sigRuntime) {
    sigRuntime = nextRuntime;
    sigCss = fileSig(CSS_PATH);
    sigConfig = fileSig(CONFIG_PATH);
    console.log('[OceanTheme] Hot-reloading theme-runtime.js');
    await broadcastFullRuntime();
    return;
  }

  const nextCss = fileSig(CSS_PATH);
  if (nextCss !== sigCss) {
    sigCss = nextCss;
    console.log('[OceanTheme] Hot-reloading custom.css');
    await broadcastCss(readTextSafe(CSS_PATH, ''));
  }

  const nextConfig = fileSig(CONFIG_PATH);
  if (nextConfig !== sigConfig) {
    sigConfig = nextConfig;
    if (Date.now() < ignoreNextConfigMtime) return;
    console.log('[OceanTheme] Hot-reloading config.json');
    await broadcastConfig(loadHydratedConfig(), null);
  }
}

function setupWatchers() {
  let debounceTimer = null;
  const trigger = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void checkHotReload();
    }, 150);
  };

  try {
    fs.watch(THEME_DIR, { persistent: false }, (_event, filename) => {
      if (!filename) return;
      if (filename === 'custom.css' || filename === 'config.json' || filename === 'theme-runtime.js') {
        trigger();
      }
    });
  } catch {}
}

// ============================================================================
// 5. PID Guard & Main Entry
// ============================================================================

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function claimPidLock() {
  fs.mkdirSync(THEME_DIR, { recursive: true });
  try {
    if (fs.existsSync(PID_FILE)) {
      const existing = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
      if (isPidAlive(existing)) {
        if (hasFlag('--keep-alive')) {
          process.exit(0);
        }
        try {
          process.kill(existing, 'SIGTERM');
        } catch {}
      }
    }
    fs.writeFileSync(PID_FILE, `${process.pid}\n`, 'utf8');
  } catch {}
}

function releasePidLock() {
  try {
    if (fs.existsSync(PID_FILE)) {
      const stored = parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
      if (stored === process.pid) fs.unlinkSync(PID_FILE);
    }
  } catch {}
}

async function main() {
  if (CLEANUP_ONLY) {
    const count = await scanAndInject();
    console.log(`[OceanTheme] Cleanup complete (targets cleaned: ${count}).`);
    process.exit(0);
  }

  if (RUN_ONCE) {
    const count = await scanAndInject();
    console.log(`[OceanTheme] One-shot inject complete (targets attached: ${count}).`);
    for (const [, entry] of attachedTargets.entries()) entry.client.close();
    process.exit(0);
  }

  claimPidLock();
  setupWatchers();

  const onExit = () => {
    releasePidLock();
    process.exit(0);
  };
  process.on('SIGINT', onExit);
  process.on('SIGTERM', onExit);

  console.log(`[OceanTheme] CDP watcher started for ${THEME_DIR}`);
  await scanAndInject();

  const pollMs = Math.max(1000, Number(loadHydratedConfig()?.cdp?.pollIntervalMs) || 2000);
  setInterval(() => {
    void scanAndInject();
    void checkHotReload();
  }, pollMs);
}

void main();
