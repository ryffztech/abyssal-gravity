/**
 * Abyssal Gravity (v1.4.0)
 * Deep Ocean Bioluminescent Theme & Interactive Overlay Engine
 * Runtime script injected into Google Antigravity Desktop App (v2.x) renderer.
 *
 * Key architecture:
 *  - Mounts #ocean-jellyfish-canvas & #ocean-rays-layer INSIDE the real center
 *    workspace container ([data-ocean-canvas-host="true"]) at z-index: -1 inside
 *    an isolated stacking context, so ambient jellyfish are always visible behind
 *    text/composer and natively clipped away from the top header, sidebar & inspector.
 *  - Never alters native Antigravity padding, margin, gap, flex, display, width, or height.
 *  - Auto-dims ambient jellyfish to 42% in active conversations vs 100% on Home.
 *  - Supports 3-mode cursor: Custom Jellyfish Cursor (apex hotspot), Delayed Follower, or Off.
 *  - Wave-flowing sidebar divider glow + subtle composer shimmer.
 */
(function initOceanThemeRuntime(bootPayload) {
  'use strict';

  const STORAGE_KEY = 'antigravity_ocean_theme_config_v1';
  const ACTIVE_CHAT_DIM_FACTOR = 0.42;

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
      cursorMode: 'follower', // 'custom' | 'follower' | 'off'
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

  const COLOR_PRESETS = [
    { name: 'Cyan', label: 'Abyssal Cyan', hex: '#00d4ff' },
    { name: 'Cobalt', label: 'Electric Cobalt', hex: '#2563eb' },
    { name: 'Teal', label: 'Bioluminescent Teal', hex: '#14b8a6' },
    { name: 'Violet', label: 'Deep Violet', hex: '#8b5cf6' }
  ];

  const CURSOR_MODES = [
    { value: 'custom', label: 'Custom Cursor' },
    { value: 'follower', label: 'Follower' },
    { value: 'off', label: 'Off' }
  ];

  // Clean up any previous hot-reloaded instance first
  if (typeof window.__oceanThemeTeardown === 'function') {
    try {
      window.__oceanThemeTeardown();
    } catch {}
  }

  function clampNum(v, min, max, fallback) {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function round2(v) {
    return Math.round(Number(v) * 100) / 100;
  }

  function formatDecimal(v) {
    const r = round2(v);
    return Number.isFinite(r) ? String(r) : '0';
  }

  function isValidHex(str) {
    return typeof str === 'string' && /^#[0-9a-fA-F]{6}$/.test(str.trim());
  }

  function hexToRgb(hex) {
    const clean = (isValidHex(hex) ? hex : '#00d4ff').slice(1);
    const num = parseInt(clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  }

  function darkenHex(hex, factor) {
    const { r, g, b } = hexToRgb(hex);
    const toHex = (c) => Math.max(0, Math.min(255, Math.round(c * factor))).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function rgbToHsv(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === rn) h = 60 * (((gn - bn) / d) % 6);
      else if (max === gn) h = 60 * ((bn - rn) / d + 2);
      else h = 60 * ((rn - gn) / d + 4);
    }
    if (h < 0) h += 360;
    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
  }

  function hsvToHex(h, s, v) {
    const hh = ((h % 360) + 360) % 360;
    const c = v * s;
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    const m = v - c;
    let r = 0, g = 0, b = 0;
    if (hh < 60) { r = c; g = x; }
    else if (hh < 120) { r = x; g = c; }
    else if (hh < 180) { g = c; b = x; }
    else if (hh < 240) { g = x; b = c; }
    else if (hh < 300) { r = x; b = c; }
    else { r = c; b = x; }
    const toHex = (n) => Math.max(0, Math.min(255, Math.round((n + m) * 255))).toString(16).padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function resolveCursorMode(rawEffects) {
    const mode = rawEffects?.cursorMode;
    if (mode === 'custom' || mode === 'follower' || mode === 'off') return mode;
    if (typeof rawEffects?.cursorJellyfish === 'boolean') {
      return rawEffects.cursorJellyfish ? 'follower' : 'off';
    }
    return DEFAULT_CONFIG.effects.cursorMode;
  }

  function deepMergeConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const cursorMode = resolveCursorMode(src.effects);
    const waveGlow =
      typeof src.effects?.waveGlow === 'boolean'
        ? src.effects.waveGlow
        : typeof src.effects?.sidebarDividerPulse === 'boolean'
          ? src.effects.sidebarDividerPulse
          : DEFAULT_CONFIG.effects.waveGlow;

    return {
      version: 3,
      enabled: typeof src.enabled === 'boolean' ? src.enabled : DEFAULT_CONFIG.enabled,
      colors: {
        primaryGlow: isValidHex(src.colors?.primaryGlow) ? src.colors.primaryGlow : DEFAULT_CONFIG.colors.primaryGlow,
        backgroundDepth: clampNum(src.colors?.backgroundDepth, 0.5, 1.0, DEFAULT_CONFIG.colors.backgroundDepth),
        glowIntensity: clampNum(src.colors?.glowIntensity, 0.1, 1.5, DEFAULT_CONFIG.colors.glowIntensity)
      },
      effects: {
        ambientJellyfish: typeof src.effects?.ambientJellyfish === 'boolean' ? src.effects.ambientJellyfish : DEFAULT_CONFIG.effects.ambientJellyfish,
        ambientCount: Math.round(clampNum(src.effects?.ambientCount, 2, 24, DEFAULT_CONFIG.effects.ambientCount)),
        ambientOpacity: clampNum(src.effects?.ambientOpacity, 0.15, 1.0, DEFAULT_CONFIG.effects.ambientOpacity),
        cursorMode,
        cursorJellyfish: cursorMode !== 'off',
        cursorSmoothness: clampNum(src.effects?.cursorSmoothness, 0.04, 0.28, DEFAULT_CONFIG.effects.cursorSmoothness),
        cursorSize: Math.round(clampNum(src.effects?.cursorSize, 16, 44, DEFAULT_CONFIG.effects.cursorSize)),
        sidebarDividerGlow: typeof src.effects?.sidebarDividerGlow === 'boolean' ? src.effects.sidebarDividerGlow : DEFAULT_CONFIG.effects.sidebarDividerGlow,
        waveGlow,
        waveSpeed: clampNum(src.effects?.waveSpeed, 3.0, 12.0, DEFAULT_CONFIG.effects.waveSpeed),
        sidebarDividerPulse: waveGlow,
        volumetricRays: typeof src.effects?.volumetricRays === 'boolean' ? src.effects.volumetricRays : DEFAULT_CONFIG.effects.volumetricRays,
        macTrafficLights: typeof src.effects?.macTrafficLights === 'boolean' ? src.effects.macTrafficLights : DEFAULT_CONFIG.effects.macTrafficLights
      },
      mascot: {
        enabled: typeof src.mascot?.enabled === 'boolean' ? src.mascot.enabled : DEFAULT_CONFIG.mascot.enabled,
        imagePath: typeof src.mascot?.imagePath === 'string' ? src.mascot.imagePath : '',
        imageData: typeof src.mascot?.imageData === 'string' ? src.mascot.imageData : '',
        position: ['sidebar-divider', 'bottom-right', 'bottom-left', 'custom'].includes(src.mascot?.position)
          ? src.mascot.position
          : DEFAULT_CONFIG.mascot.position,
        customX: round2(clampNum(src.mascot?.customX, -10, 100, DEFAULT_CONFIG.mascot.customX)),
        customY: round2(clampNum(src.mascot?.customY, -10, 100, DEFAULT_CONFIG.mascot.customY)),
        scale: clampNum(src.mascot?.scale, 0.4, 2.0, DEFAULT_CONFIG.mascot.scale),
        opacity: clampNum(src.mascot?.opacity, 0.15, 1.0, DEFAULT_CONFIG.mascot.opacity)
      },
      cdp: {
        fallbackPort: Number(src.cdp?.fallbackPort) || DEFAULT_CONFIG.cdp.fallbackPort,
        pollIntervalMs: Number(src.cdp?.pollIntervalMs) || DEFAULT_CONFIG.cdp.pollIntervalMs
      }
    };
  }

  function loadInitialConfig() {
    if (bootPayload && bootPayload.config) {
      return deepMergeConfig(bootPayload.config);
    }
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) return deepMergeConfig(JSON.parse(saved));
    } catch {}
    return deepMergeConfig(DEFAULT_CONFIG);
  }

  let state = loadInitialConfig();
  let panelOpen = false;
  let toastTimer = null;
  let saveTimer = null;
  let rafId = null;
  let lastFrameTime = 0;
  let hostResizeObserver = null;
  let sidebarResizeObserver = null;
  let layoutRafId = null;
  let domScanTimer = null;
  let destroyed = false;

  let canvasHostEl = null;
  let hostW = Math.max(320, window.innerWidth - 256);
  let hostH = Math.max(240, window.innerHeight - 70);

  let isActiveChat = false;
  let currentDimFactor = 1.0;

  const reducedMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let prefersReducedMotion = Boolean(reducedMotionQuery && reducedMotionQuery.matches);

  // ==========================================================================
  // 1. Host Bridge (CDP Runtime.addBinding with localStorage fallback)
  // ==========================================================================

  function sendBridge(payload) {
    try {
      if (typeof window.__oceanThemeBridge === 'function') {
        window.__oceanThemeBridge(JSON.stringify(payload));
        return true;
      }
    } catch {}
    return false;
  }

  function persistConfig(immediate = false) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}

    const emit = () => {
      sendBridge({ action: 'saveConfig', config: state });
    };

    if (immediate) {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      emit();
      return;
    }

    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      emit();
    }, 180);
  }

  // ==========================================================================
  // 2. Stylesheet & DOM Elements
  // ==========================================================================

  let pendingCssText = '';

  function ensureStyleTag(cssText) {
    if (!cssText) return;
    const host = document.head || document.documentElement;
    if (!host) {
      pendingCssText = cssText;
      return;
    }
    let styleEl = document.getElementById('ocean-theme-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'ocean-theme-style';
      styleEl.setAttribute('data-ocean-ui', 'true');
      host.appendChild(styleEl);
    }
    if (styleEl.textContent !== cssText) {
      styleEl.textContent = cssText;
    }
  }

  if (bootPayload && typeof bootPayload.css === 'string' && bootPayload.css.length > 0) {
    ensureStyleTag(bootPayload.css);
  }

  const raysLayer = document.createElement('div');
  raysLayer.id = 'ocean-rays-layer';
  raysLayer.setAttribute('data-ocean-ui', 'true');
  raysLayer.setAttribute('aria-hidden', 'true');
  raysLayer.innerHTML =
    '<div class="ocean-ray ocean-ray-1"></div>' +
    '<div class="ocean-ray ocean-ray-2"></div>' +
    '<div class="ocean-ray ocean-ray-3"></div>';

  const ambientCanvas = document.createElement('canvas');
  ambientCanvas.id = 'ocean-jellyfish-canvas';
  ambientCanvas.setAttribute('data-ocean-ui', 'true');
  ambientCanvas.setAttribute('aria-hidden', 'true');

  const cursorCanvas = document.createElement('canvas');
  cursorCanvas.id = 'ocean-cursor-canvas';
  cursorCanvas.setAttribute('data-ocean-ui', 'true');
  cursorCanvas.setAttribute('aria-hidden', 'true');

  const dividerEl = document.createElement('div');
  dividerEl.id = 'ocean-sidebar-divider';
  dividerEl.setAttribute('data-ocean-ui', 'true');
  dividerEl.setAttribute('aria-hidden', 'true');

  const mascotLayer = document.createElement('div');
  mascotLayer.id = 'ocean-mascot-layer';
  mascotLayer.setAttribute('data-ocean-ui', 'true');
  mascotLayer.setAttribute('aria-hidden', 'true');
  mascotLayer.setAttribute('data-hidden', 'true');

  const mascotImg = document.createElement('img');
  mascotImg.alt = '';
  mascotImg.draggable = false;
  mascotLayer.appendChild(mascotImg);

  const settingsRoot = document.createElement('div');
  settingsRoot.id = 'ocean-settings-root';
  settingsRoot.setAttribute('data-ocean-ui', 'true');

  // macOS Traffic-Light Window Controls (left side of title-menu-bar, classic Red -> Yellow -> Green order)
  const trafficLightsEl = document.createElement('div');
  trafficLightsEl.id = 'ocean-traffic-lights';
  trafficLightsEl.setAttribute('data-ocean-ui', 'true');
  trafficLightsEl.setAttribute('data-hidden', 'true');
  trafficLightsEl.setAttribute('role', 'group');
  trafficLightsEl.setAttribute('aria-label', 'Window controls');

  const tlCloseBtn = document.createElement('button');
  tlCloseBtn.type = 'button';
  tlCloseBtn.className = 'ocean-tl-btn ocean-tl-close';
  tlCloseBtn.setAttribute('aria-label', 'Close window');
  tlCloseBtn.title = 'Close';
  tlCloseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    try {
      window.electronNative?.close?.();
    } catch {}
  });

  const tlMinBtn = document.createElement('button');
  tlMinBtn.type = 'button';
  tlMinBtn.className = 'ocean-tl-btn ocean-tl-min';
  tlMinBtn.setAttribute('aria-label', 'Minimize window');
  tlMinBtn.title = 'Minimize';
  tlMinBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    try {
      window.electronNative?.minimize?.();
    } catch {}
  });

  const tlMaxBtn = document.createElement('button');
  tlMaxBtn.type = 'button';
  tlMaxBtn.className = 'ocean-tl-btn ocean-tl-max';
  tlMaxBtn.setAttribute('aria-label', 'Maximize or restore window');
  tlMaxBtn.title = 'Maximize / Restore';
  tlMaxBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    try {
      const api = window.electronNative;
      if (!api) return;
      if (typeof api.isMaximized === 'function') {
        Promise.resolve(api.isMaximized())
          .then((maximized) => {
            if (maximized && typeof api.unmaximize === 'function') {
              api.unmaximize();
            } else if (typeof api.maximize === 'function') {
              api.maximize();
            }
          })
          .catch(() => api.maximize?.());
      } else {
        api.maximize?.();
      }
    } catch {}
  });

  trafficLightsEl.appendChild(tlCloseBtn);
  trafficLightsEl.appendChild(tlMinBtn);
  trafficLightsEl.appendChild(tlMaxBtn);

  // ==========================================================================
  // 3. Exact Workspace Container Discovery & Native Canvas Mounting
  // ==========================================================================

  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findSidebarElement() {
    return (
      document.querySelector('[role="navigation"][aria-label="Sidebar"]') ||
      document.querySelector('[data-testid="conversation-list-sidebar"]') ||
      document.querySelector('.bg-sidebar')
    );
  }

  /**
   * Finds the exact center workspace host container in Antigravity 2.x (below top header
   * bar, right of left sidebar, left of right inspector).
   * In live Antigravity 2.36+ DOM:
   *   - Home or Active Chat sits inside `.flex-1.min-h-0.flex.flex-col` (pos: relative, ov: hidden)
   *     which wraps `[data-testid="overview-panel-host"]` / `.agy-home` / `[data-testid="conversation-view"]`.
   */
  function findWorkspaceMountHost() {
    // 1. Explicit Antigravity main content body attribute (if present)
    const mainBody = document.querySelector('[data-main-content-body]');
    if (isElementVisible(mainBody)) return mainBody;

    // 2. Walk up from the live center view anchor to find the relative+overflow-hidden pane host
    const anchor =
      document.querySelector('[data-testid="overview-panel-host"]') ||
      document.querySelector('.agy-home') ||
      document.querySelector('[data-testid="conversation-view"]');

    if (isElementVisible(anchor)) {
      let cur = anchor.parentElement;
      let fallbackRelative = null;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        if (cur.classList.contains('agy-sheet') || cur.classList.contains('agy-shell') || cur.classList.contains('agy-inset-shell')) {
          break;
        }
        const cs = getComputedStyle(cur);
        const r = cur.getBoundingClientRect();
        if (r.width >= 200 && r.height >= 200 && (cs.position === 'relative' || cs.position === 'absolute')) {
          if (!fallbackRelative) fallbackRelative = cur;
          // Prefer the outermost pane body inside .browser-hole-opaque that has overflow:hidden and sits below the top header
          if (cs.overflow === 'hidden' && r.top >= 32) {
            fallbackRelative = cur;
          }
        }
        cur = cur.parentElement;
      }
      if (fallbackRelative) return fallbackRelative;
      return anchor;
    }

    // 3. Preview harness fallback
    const previewPane = document.querySelector('.workspace-pane');
    if (isElementVisible(previewPane)) return previewPane;

    return document.body;
  }

  function mountWorkspaceAmbientLayers() {
    const targetHost = findWorkspaceMountHost();
    if (!targetHost) return;

    if (canvasHostEl !== targetHost) {
      if (canvasHostEl) {
        canvasHostEl.removeAttribute('data-ocean-canvas-host');
      }
      if (hostResizeObserver) {
        hostResizeObserver.disconnect();
        hostResizeObserver = null;
      }
      canvasHostEl = targetHost;
      if (canvasHostEl !== document.body) {
        canvasHostEl.setAttribute('data-ocean-canvas-host', 'true');
      }
      if (typeof ResizeObserver === 'function') {
        hostResizeObserver = new ResizeObserver(() => {
          resizeAmbientCanvasBacking();
        });
        hostResizeObserver.observe(canvasHostEl);
      }
    }

    // Keep raysLayer and ambientCanvas prepended inside the center workspace host
    if (ambientCanvas.parentNode !== canvasHostEl) {
      canvasHostEl.prepend(ambientCanvas);
    }
    if (raysLayer.parentNode !== canvasHostEl) {
      canvasHostEl.prepend(raysLayer);
    }

    resizeAmbientCanvasBacking();
  }

  function mountGlobalOverlays() {
    const body = document.body;
    if (!body) return;
    for (const node of [dividerEl, mascotLayer, cursorCanvas, settingsRoot]) {
      if (!node.isConnected) body.appendChild(node);
    }
  }

  function detectActiveConversationState() {
    const homeEl = document.querySelector('.agy-home, [data-testid="home-greeting"], [data-testid="home-logo"]');
    if (isElementVisible(homeEl)) return false;

    const chatView = document.querySelector('[data-testid="conversation-view"]');
    if (isElementVisible(chatView)) return true;

    const chatNodes = document.querySelectorAll(
      '[data-testid="user-input-step"], [data-testid="user-message-content"], [data-markdown-root]'
    );
    for (const node of chatNodes) {
      if (isElementVisible(node)) return true;
    }
    return false;
  }

  function tagDynamicSemanticElements() {
    if (destroyed) return;

    // 1. Ensure any fallback home hero 'A' logo SVG without .home-greeting-mark gets tagged
    const greeting = document.querySelector('[data-testid="home-greeting"]');
    if (greeting) {
      const svg = greeting.querySelector('svg');
      if (svg) svg.setAttribute('data-ocean-hero-logo', 'true');
    }

    // 2. Fallback inspector tag if [data-side-panel-body] is absent (e.g. preview.html)
    if (!document.querySelector('[data-side-panel-body]')) {
      const rightAside = document.querySelector('aside[data-open="true"], [data-testid*="inspector" i]');
      if (isElementVisible(rightAside)) {
        rightAside.setAttribute('data-ocean-inspector', 'true');
      }
    }

    // 3. Bug #2 Fix: Clear opaque bg-[var(--shell-canvas)] block behind top-right toolbar buttons
    const tbSelectors = [
      '[data-testid="toggle-aux-sidebar"]',
      '[data-testid="titlebar-more-actions"]',
      '[data-testid="toggle-overview-panel"]',
      '[data-testid="window-controls-reserve"]',
      '[data-testid="custom-window-controls"]'
    ];
    for (const sel of tbSelectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      let cur = el.parentElement;
      for (let depth = 0; depth < 2 && cur && cur !== document.body; depth++) {
        const r = cur.getBoundingClientRect();
        if (r.top < 76 && r.height > 0 && r.height <= 48 && r.width <= 380) {
          cur.setAttribute('data-ocean-tb-clear', 'true');
        }
        cur = cur.parentElement;
      }
    }
  }

  function syncTrafficLights() {
    if (destroyed) return;
    const root = document.documentElement;
    const canControl = typeof window.electronNative?.close === 'function' || document.body?.hasAttribute('data-ocean-preview');
    const shouldShow = state.enabled && state.effects.macTrafficLights && canControl;

    if (!shouldShow) {
      trafficLightsEl.setAttribute('data-hidden', 'true');
      if (root) root.removeAttribute('data-ocean-traffic-mounted');
      return;
    }

    const titleMenuBar = document.querySelector('[data-testid="title-menu-bar"]');
    if (isElementVisible(titleMenuBar)) {
      if (titleMenuBar.firstElementChild !== trafficLightsEl) {
        titleMenuBar.prepend(trafficLightsEl);
      }
      trafficLightsEl.setAttribute('data-hidden', 'false');
      if (root) root.setAttribute('data-ocean-traffic-mounted', 'true');
    } else {
      trafficLightsEl.setAttribute('data-hidden', 'true');
      if (root) root.removeAttribute('data-ocean-traffic-mounted');
    }
  }

  function computeDepthColors(depth) {
    const t = (clampNum(depth, 0.5, 1.0, 0.92) - 0.5) / 0.5;
    const baseR = Math.round(lerp(11, 2, t));
    const baseG = Math.round(lerp(24, 5, t));
    const baseB = Math.round(lerp(42, 11, t));

    const sideR = Math.round(lerp(15, 4, t));
    const sideG = Math.round(lerp(31, 10, t));
    const sideB = Math.round(lerp(52, 20, t));

    const surfR = Math.round(lerp(20, 7, t));
    const surfG = Math.round(lerp(39, 17, t));
    const surfB = Math.round(lerp(66, 32, t));

    const elevR = Math.round(lerp(27, 11, t));
    const elevG = Math.round(lerp(50, 25, t));
    const elevB = Math.round(lerp(82, 44, t));

    return {
      base: `rgb(${baseR}, ${baseG}, ${baseB})`,
      sidebar: `rgb(${sideR}, ${sideG}, ${sideB})`,
      surface: `rgb(${surfR}, ${surfG}, ${surfB})`,
      elevated: `rgb(${elevR}, ${elevG}, ${elevB})`
    };
  }

  function syncSidebarAndLayout() {
    if (destroyed) return;
    mountWorkspaceAmbientLayers();

    const sidebar = findSidebarElement();
    let sidebarRight = 0;
    let sidebarTop = 30;
    let sidebarVisible = false;

    if (sidebar) {
      const rect = sidebar.getBoundingClientRect();
      if (rect.width >= 36 && rect.height > 100) {
        sidebarRight = Math.round(rect.right);
        sidebarTop = Math.max(0, Math.round(rect.top));
        sidebarVisible = true;
      }
    }

    if (state.enabled && state.effects.sidebarDividerGlow && sidebarVisible) {
      dividerEl.style.left = `${Math.max(0, sidebarRight - 1)}px`;
      dividerEl.style.top = `${sidebarTop}px`;
      dividerEl.setAttribute('data-hidden', 'false');
      dividerEl.setAttribute('data-wave', state.effects.waveGlow && !prefersReducedMotion ? 'on' : 'off');
    } else {
      dividerEl.setAttribute('data-hidden', 'true');
    }

    isActiveChat = detectActiveConversationState();
    tagDynamicSemanticElements();
    syncTrafficLights();
    syncMascotPlacement(sidebarRight, sidebarVisible);
  }

  function syncMascotPlacement(sidebarRight, sidebarVisible) {
    const m = state.mascot;
    const hasImg = Boolean(m.imageData);
    if (!state.enabled || !m.enabled || !hasImg) {
      mascotLayer.setAttribute('data-hidden', 'true');
      return;
    }

    if (mascotImg.src !== m.imageData) {
      mascotImg.src = m.imageData;
    }

    mascotLayer.setAttribute('data-hidden', 'false');
    mascotLayer.style.opacity = String(m.opacity);
    mascotLayer.style.left = 'auto';
    mascotLayer.style.right = 'auto';
    mascotLayer.style.top = 'auto';
    mascotLayer.style.bottom = 'auto';

    if (m.position === 'sidebar-divider') {
      const anchorX = sidebarVisible ? Math.max(8, sidebarRight - 102) : 16;
      mascotLayer.style.left = `${anchorX}px`;
      mascotLayer.style.bottom = '52px';
      mascotLayer.style.transformOrigin = 'bottom center';
    } else if (m.position === 'bottom-right') {
      mascotLayer.style.right = '22px';
      mascotLayer.style.bottom = '64px';
      mascotLayer.style.transformOrigin = 'bottom right';
    } else if (m.position === 'bottom-left') {
      mascotLayer.style.left = '16px';
      mascotLayer.style.bottom = '52px';
      mascotLayer.style.transformOrigin = 'bottom left';
    } else {
      mascotLayer.style.left = `${m.customX}vw`;
      mascotLayer.style.bottom = `${m.customY}vh`;
      mascotLayer.style.transformOrigin = 'bottom center';
    }

    mascotLayer.style.transform = `scale(${m.scale.toFixed(2)})`;
  }

  function scheduleLayoutSync() {
    if (layoutRafId || destroyed) return;
    layoutRafId = requestAnimationFrame(() => {
      layoutRafId = null;
      syncSidebarAndLayout();
    });
  }

  function applyThemeStyles() {
    const root = document.documentElement;
    if (!root) return;
    const rgb = hexToRgb(state.colors.primaryGlow);
    const depthColors = computeDepthColors(state.colors.backgroundDepth);

    if (state.enabled) {
      root.setAttribute('data-ocean-theme', 'active');
      root.setAttribute('data-ocean-divider', state.effects.sidebarDividerGlow ? 'on' : 'off');
      root.setAttribute('data-ocean-wave', state.effects.waveGlow && !prefersReducedMotion ? 'on' : 'off');
      root.setAttribute('data-ocean-traffic', state.effects.macTrafficLights ? 'on' : 'off');
      if (state.effects.cursorMode === 'custom' && !prefersReducedMotion) {
        root.setAttribute('data-ocean-cursor', 'custom');
      } else {
        root.removeAttribute('data-ocean-cursor');
      }
      root.style.setProperty('--ocean-accent', state.colors.primaryGlow);
      root.style.setProperty('--ocean-accent-rgb', `${rgb.r}, ${rgb.g}, ${rgb.b}`);
      root.style.setProperty('--ocean-accent-deep', darkenHex(state.colors.primaryGlow, 0.72));
      root.style.setProperty('--ocean-glow-intensity', String(state.colors.glowIntensity));
      root.style.setProperty('--ocean-wave-speed', `${state.effects.waveSpeed.toFixed(1)}s`);
      root.style.setProperty('--ocean-bg-depth', String(state.colors.backgroundDepth));
      root.style.setProperty('--ocean-bg-base', depthColors.base);
      root.style.setProperty('--ocean-bg-sidebar', depthColors.sidebar);
      root.style.setProperty('--ocean-bg-surface', depthColors.surface);
      root.style.setProperty('--ocean-bg-elevated', depthColors.elevated);
    } else {
      root.removeAttribute('data-ocean-theme');
      root.removeAttribute('data-ocean-divider');
      root.removeAttribute('data-ocean-wave');
      root.removeAttribute('data-ocean-traffic');
      root.removeAttribute('data-ocean-traffic-mounted');
      root.removeAttribute('data-ocean-cursor');
      root.style.removeProperty('--ocean-wave-speed');
    }

    raysLayer.setAttribute('data-hidden', state.enabled && state.effects.volumetricRays ? 'false' : 'true');

    if (triggerBtn) {
      triggerBtn.setAttribute('data-theme-off', state.enabled ? 'false' : 'true');
    }

    syncAmbientJellyfishPopulation();
    syncSidebarAndLayout();
    ensureAnimationLoopState();
  }

  // ==========================================================================
  // 4. Canvas Rendering Engine (Host-Mounted Ambient + 3-Mode Jellyfish Cursor)
  // ==========================================================================

  const ambientCtx = ambientCanvas.getContext('2d', { alpha: true });
  const cursorCtx = cursorCanvas.getContext('2d', { alpha: true });

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  function resizeAmbientCanvasBacking() {
    if (!canvasHostEl) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = canvasHostEl.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const h = Math.max(1, Math.round(r.height));
    if (w === hostW && h === hostH && ambientCanvas.width === Math.floor(w * dpr) && ambientCanvas.height === Math.floor(h * dpr)) {
      return;
    }
    hostW = w;
    hostH = h;
    ambientCanvas.width = Math.floor(w * dpr);
    ambientCanvas.height = Math.floor(h * dpr);
    if (ambientCtx) ambientCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function resizeCanvases() {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    cursorCanvas.width = Math.max(1, Math.floor(viewW * dpr));
    cursorCanvas.height = Math.max(1, Math.floor(viewH * dpr));
    if (cursorCtx) cursorCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    syncSidebarAndLayout();
    resizeAmbientCanvasBacking();
  }

  const ambientJellies = [];

  function spawnAmbientJelly(randomY = true) {
    const w = Math.max(hostW, 320);
    const h = Math.max(hostH, 240);
    const scale = 0.58 + Math.random() * 0.92;
    return {
      x: 32 + Math.random() * Math.max(80, w - 64),
      y: randomY ? 42 + Math.random() * Math.max(80, h - 60) : h + 44 + Math.random() * 70,
      radius: 10.5 + scale * 11,
      vy: -(7 + Math.random() * 10.5),
      swayAmp: 12 + Math.random() * 20,
      swayFreq: 0.4 + Math.random() * 0.5,
      phase: Math.random() * Math.PI * 2,
      pulseSpeed: 1.55 + Math.random() * 1.1,
      alphaBias: 0.55 + Math.random() * 0.45,
      tentacleCount: 4 + Math.floor(Math.random() * 3)
    };
  }

  function syncAmbientJellyfishPopulation() {
    const target = state.effects.ambientCount;
    while (ambientJellies.length < target) {
      ambientJellies.push(spawnAmbientJelly(true));
    }
    if (ambientJellies.length > target) {
      ambientJellies.length = target;
    }
  }

  const pointer = {
    targetX: viewW * 0.65,
    targetY: viewH * 0.55,
    prevTargetX: viewW * 0.65,
    prevTargetY: viewH * 0.55,
    x: viewW * 0.65,
    y: viewH * 0.55,
    vx: 0,
    vy: 0,
    smoothVx: 0,
    smoothVy: 0,
    angle: 0,
    phase: 0,
    seen: false,
    overText: false,
    bubbleAccum: 0
  };

  const bubbles = [];

  function isTextInputElement(el) {
    if (!el || !(el instanceof Element)) return false;
    return Boolean(
      el.closest(
        'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="button"]):not([type="submit"]), textarea, [contenteditable="true"], [contenteditable=""], [role="textbox"], [role="combobox"], .monaco-editor .view-lines, .xterm-screen'
      )
    );
  }

  function onPointerMove(e) {
    pointer.targetX = e.clientX;
    pointer.targetY = e.clientY;
    pointer.overText = isTextInputElement(e.target);
    if (!pointer.seen) {
      pointer.prevTargetX = e.clientX;
      pointer.prevTargetY = e.clientY;
      pointer.x = e.clientX - 18;
      pointer.y = e.clientY - 14;
      pointer.seen = true;
    }
  }

  function onPointerLeaveWindow() {
    if (state.effects.cursorMode === 'custom') {
      pointer.seen = false;
    }
  }

  function drawJellyfish(ctx, opts) {
    const { x, y, radius, angle, phase, alpha, rgb, glowStrength, tentacleCount, hotspotAtApex } = opts;
    if (alpha <= 0.01) return;

    const pulse = Math.sin(phase);
    const bellW = radius * (1 + pulse * 0.10);
    const bellH = radius * (0.76 - pulse * 0.07);
    const yShift = hotspotAtApex ? bellH * 0.92 : 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Outer bioluminescent aura
    const haloRadius = radius * (2.2 + glowStrength * 0.48);
    const halo = ctx.createRadialGradient(0, yShift - bellH * 0.1, radius * 0.1, 0, yShift, haloRadius);
    halo.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.min(0.60, alpha * 0.48 * glowStrength)})`);
    halo.addColorStop(0.5, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.min(0.28, alpha * 0.18 * glowStrength)})`);
    halo.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, yShift, haloRadius, 0, Math.PI * 2);
    ctx.fill();

    // Organic trailing tentacles
    ctx.lineCap = 'round';
    const count = tentacleCount || 5;
    for (let i = 0; i < count; i++) {
      const frac = count === 1 ? 0 : (i / (count - 1)) * 2 - 1;
      const startX = frac * bellW * 0.60;
      const startY = yShift + bellH * 0.14;
      const len = radius * (1.8 + (i % 2 === 0 ? 0.5 : 0.2));
      const wave1 = Math.sin(phase * 1.3 + i * 1.1) * radius * 0.30;
      const wave2 = Math.cos(phase * 1.1 + i * 0.9) * radius * 0.38;

      const tGrad = ctx.createLinearGradient(startX, startY, startX + wave2, startY + len);
      tGrad.addColorStop(0, `rgba(210, 248, 255, ${alpha * 0.78})`);
      tGrad.addColorStop(0.45, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha * 0.54})`);
      tGrad.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);

      ctx.strokeStyle = tGrad;
      ctx.lineWidth = Math.max(0.85, radius * 0.075);
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.bezierCurveTo(
        startX + wave1,
        startY + len * 0.36,
        startX - wave1 * 0.7,
        startY + len * 0.68,
        startX + wave2,
        startY + len
      );
      ctx.stroke();
    }

    // Translucent dome bell
    const bellGrad = ctx.createRadialGradient(0, yShift - bellH * 0.35, radius * 0.08, 0, yShift, bellW * 1.15);
    bellGrad.addColorStop(0, `rgba(232, 253, 255, ${Math.min(0.96, alpha * 0.96)})`);
    bellGrad.addColorStop(0.45, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Math.min(0.90, alpha * 0.76)})`);
    bellGrad.addColorStop(1, `rgba(${Math.round(rgb.r * 0.35)}, ${Math.round(rgb.g * 0.55)}, ${Math.round(rgb.b * 0.8)}, ${alpha * 0.26})`);

    ctx.fillStyle = bellGrad;
    ctx.beginPath();
    ctx.moveTo(-bellW, yShift + bellH * 0.14);
    ctx.bezierCurveTo(
      -bellW * 0.98,
      yShift - bellH * 1.15,
      bellW * 0.98,
      yShift - bellH * 1.15,
      bellW,
      yShift + bellH * 0.14
    );
    ctx.quadraticCurveTo(bellW * 0.48, yShift + bellH * 0.34, 0, yShift + bellH * 0.18);
    ctx.quadraticCurveTo(-bellW * 0.48, yShift + bellH * 0.34, -bellW, yShift + bellH * 0.14);
    ctx.closePath();
    ctx.fill();

    // Specular rim along top curve of bell
    ctx.strokeStyle = `rgba(232, 253, 255, ${alpha * 0.65})`;
    ctx.lineWidth = Math.max(0.85, radius * 0.065);
    ctx.beginPath();
    ctx.arc(0, yShift - bellH * 0.02, bellW * 0.72, Math.PI * 1.18, Math.PI * 1.82);
    ctx.stroke();

    if (hotspotAtApex) {
      ctx.fillStyle = `rgba(240, 254, 255, ${Math.min(1, alpha * 0.95)})`;
      ctx.beginPath();
      ctx.arc(0, 0, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function clearCanvases() {
    if (ambientCtx) ambientCtx.clearRect(0, 0, hostW, hostH);
    if (cursorCtx) cursorCtx.clearRect(0, 0, viewW, viewH);
  }

  function shouldAnimateCanvas() {
    if (destroyed || document.hidden || !state.enabled || prefersReducedMotion) return false;
    return Boolean(state.effects.ambientJellyfish || state.effects.cursorMode !== 'off');
  }

  function emitBubble(originX, originY, vxHint, vyHint, spread) {
    if (bubbles.length >= 44) return;
    bubbles.push({
      x: originX + (Math.random() - 0.5) * spread,
      y: originY + (Math.random() - 0.5) * 6,
      vx: -vxHint * 0.12 + (Math.random() - 0.5) * 14,
      vy: -12 - Math.random() * 18 - Math.max(0, -vyHint * 0.08),
      r: 1.0 + Math.random() * 2.0,
      life: 1.0,
      decay: 0.95 + Math.random() * 0.75
    });
  }

  function stepAndDrawBubbles(dt, rgb) {
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= b.decay * dt;
      if (b.life <= 0) {
        bubbles.splice(i, 1);
        continue;
      }
      const bAlpha = b.life * 0.75;
      cursorCtx.fillStyle = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${bAlpha * 0.55})`;
      cursorCtx.beginPath();
      cursorCtx.arc(b.x, b.y, b.r * 2.0, 0, Math.PI * 2);
      cursorCtx.fill();

      cursorCtx.fillStyle = `rgba(225, 252, 255, ${bAlpha})`;
      cursorCtx.beginPath();
      cursorCtx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      cursorCtx.fill();
    }
  }

  function tick(now) {
    rafId = null;
    if (!shouldAnimateCanvas()) {
      clearCanvases();
      return;
    }

    const dt = lastFrameTime ? Math.min(0.05, Math.max(0.001, (now - lastFrameTime) / 1000)) : 0.016;
    lastFrameTime = now;

    const rgb = hexToRgb(state.colors.primaryGlow);
    const glowStrength = state.colors.glowIntensity;

    const targetDim = isActiveChat ? ACTIVE_CHAT_DIM_FACTOR : 1.0;
    currentDimFactor = lerp(currentDimFactor, targetDim, Math.min(1, dt * 4.5));

    // --- 1. Ambient Background Jellyfish (Mounted inside center workspace host) ---
    if (ambientCtx && hostW > 0 && hostH > 0) {
      ambientCtx.clearRect(0, 0, hostW, hostH);

      if (state.effects.ambientJellyfish) {
        const baseOpacity = state.effects.ambientOpacity * currentDimFactor;
        for (let i = 0; i < ambientJellies.length; i++) {
          const j = ambientJellies[i];
          j.phase += j.pulseSpeed * dt;
          const thrust = 1 + Math.max(0, Math.sin(j.phase)) * 0.42;
          j.y += j.vy * thrust * dt;
          const swayX = Math.sin(j.phase * j.swayFreq + i) * j.swayAmp * dt;
          j.x += swayX;

          // Smooth top fade before reaching the header boundary
          let edgeFade = 1.0;
          if (j.y < 56) {
            edgeFade = Math.max(0, (j.y + j.radius) / (56 + j.radius));
          }

          if (j.y < -j.radius * 3.8) {
            Object.assign(j, spawnAmbientJelly(false));
          }
          if (j.x < -48) j.x = hostW + 32;
          if (j.x > hostW + 48) j.x = -32;

          const tilt = Math.atan2(swayX, Math.abs(j.vy * dt) + 0.001) * 0.42;
          drawJellyfish(ambientCtx, {
            x: j.x,
            y: j.y,
            radius: j.radius,
            angle: tilt,
            phase: j.phase,
            alpha: baseOpacity * j.alphaBias * edgeFade,
            rgb,
            glowStrength,
            tentacleCount: j.tentacleCount,
            hotspotAtApex: false
          });
        }
      }
    }

    // --- 2. Cursor Jellyfish (Custom Cursor or Delayed Follower) ---
    if (cursorCtx) {
      cursorCtx.clearRect(0, 0, viewW, viewH);
      const mode = state.effects.cursorMode;

      if (mode === 'custom' && pointer.seen) {
        const rawVx = (pointer.targetX - pointer.prevTargetX) / Math.max(dt, 0.004);
        const rawVy = (pointer.targetY - pointer.prevTargetY) / Math.max(dt, 0.004);
        pointer.prevTargetX = pointer.targetX;
        pointer.prevTargetY = pointer.targetY;

        pointer.smoothVx = lerp(pointer.smoothVx, rawVx, Math.min(1, dt * 14));
        pointer.smoothVy = lerp(pointer.smoothVy, rawVy, Math.min(1, dt * 14));

        const speedPx = Math.hypot(pointer.smoothVx, pointer.smoothVy);
        pointer.phase += (2.8 + Math.min(5.0, speedPx * 0.006)) * dt;

        let desiredAngle = -0.22;
        if (speedPx > 28) {
          const moveAngle = Math.atan2(pointer.smoothVy, pointer.smoothVx) + Math.PI / 2;
          desiredAngle = Math.max(-0.95, Math.min(0.95, Math.sin(moveAngle) * 0.85));
        }
        pointer.angle = lerp(pointer.angle, desiredAngle, Math.min(1, dt * 12));

        if (!pointer.overText) {
          pointer.bubbleAccum += speedPx * dt;
          if (pointer.bubbleAccum > 14) {
            pointer.bubbleAccum = 0;
            const tailDist = state.effects.cursorSize * 0.95;
            const tailX = pointer.targetX - Math.sin(pointer.angle) * tailDist;
            const tailY = pointer.targetY + Math.cos(pointer.angle) * tailDist;
            emitBubble(tailX, tailY, pointer.smoothVx * 0.02, pointer.smoothVy * 0.02, state.effects.cursorSize * 0.45);
          }
        }

        stepAndDrawBubbles(dt, rgb);

        if (!pointer.overText) {
          drawJellyfish(cursorCtx, {
            x: pointer.targetX,
            y: pointer.targetY,
            radius: state.effects.cursorSize * 0.46,
            angle: pointer.angle,
            phase: pointer.phase,
            alpha: 0.96,
            rgb,
            glowStrength: glowStrength * 1.15,
            tentacleCount: 5,
            hotspotAtApex: true
          });
        }
      } else if (mode === 'follower' && pointer.seen) {
        const rate = 1 - Math.pow(1 - state.effects.cursorSmoothness, dt * 60);
        const offsetTargetX = pointer.targetX - state.effects.cursorSize * 0.65;
        const offsetTargetY = pointer.targetY - state.effects.cursorSize * 0.65;
        const dx = offsetTargetX - pointer.x;
        const dy = offsetTargetY - pointer.y;

        pointer.vx = dx * rate;
        pointer.vy = dy * rate;
        pointer.x += pointer.vx;
        pointer.y += pointer.vy;

        const speed = Math.hypot(pointer.vx, pointer.vy);
        pointer.phase += (2.8 + Math.min(4.2, speed * 0.35)) * dt;

        let desiredAngle = 0;
        if (speed > 0.35) {
          desiredAngle = Math.atan2(pointer.vy, pointer.vx) + Math.PI / 2;
          desiredAngle = Math.max(-0.85, Math.min(0.85, Math.sin(desiredAngle) * 0.75));
        }
        pointer.angle = lerp(pointer.angle, desiredAngle, Math.min(1, dt * 8));

        pointer.bubbleAccum += speed;
        if (pointer.bubbleAccum > 9) {
          pointer.bubbleAccum = 0;
          emitBubble(pointer.x, pointer.y + state.effects.cursorSize * 0.42, pointer.vx, pointer.vy, state.effects.cursorSize * 0.6);
        }

        stepAndDrawBubbles(dt, rgb);

        drawJellyfish(cursorCtx, {
          x: pointer.x,
          y: pointer.y,
          radius: state.effects.cursorSize * 0.46,
          angle: pointer.angle,
          phase: pointer.phase,
          alpha: 0.92,
          rgb,
          glowStrength: glowStrength * 1.15,
          tentacleCount: 5,
          hotspotAtApex: false
        });
      }
    }

    rafId = requestAnimationFrame(tick);
  }

  function ensureAnimationLoopState() {
    if (shouldAnimateCanvas()) {
      if (!rafId) {
        lastFrameTime = 0;
        rafId = requestAnimationFrame(tick);
      }
    } else {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      clearCanvases();
    }
  }

  function onVisibilityChange() {
    ensureAnimationLoopState();
  }

  function onReducedMotionChange(e) {
    prefersReducedMotion = Boolean(e.matches);
    applyThemeStyles();
  }

  // ==========================================================================
  // 5. Floating Settings Trigger & Dark-Glass Live Customizer Panel
  // ==========================================================================

  let triggerBtn = null;
  let panelEl = null;
  let toastEl = null;
  let confirmBoxEl = null;
  const controls = {};

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.setAttribute('data-visible', 'true');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.setAttribute('data-visible', 'false');
    }, 3200);
  }

  function setPanelOpen(nextOpen) {
    panelOpen = Boolean(nextOpen);
    if (panelEl) {
      panelEl.setAttribute('data-open', panelOpen ? 'true' : 'false');
    }
    if (triggerBtn) {
      triggerBtn.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
    }
    if (!panelOpen && confirmBoxEl) {
      confirmBoxEl.setAttribute('data-visible', 'false');
    }
  }

  function buildJellyfishIconSvg(cls) {
    return (
      `<svg class="${cls}" viewBox="0 0 24 24" fill="none" aria-hidden="true">` +
      '<path d="M5 11.5C5 7.36 8.13 4 12 4s7 3.36 7 7.5c0 .9-.7 1.5-1.6 1.5H6.6C5.7 13 5 12.4 5 11.5Z" stroke="currentColor" stroke-width="1.65" fill="currentColor" fill-opacity="0.22"/>' +
      '<path d="M8.5 13.5c0 2.5-.9 4.2-.6 6.2M12 13.5c0 2.7.5 4.4 0 6.5M15.5 13.5c0 2.5.9 4.2.6 6.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '</svg>'
    );
  }

  function createToggleRow(id, label, checked, onChange) {
    const row = document.createElement('div');
    row.className = 'ocean-row';

    const lbl = document.createElement('label');
    lbl.className = 'ocean-row-label';
    lbl.htmlFor = id;
    lbl.textContent = label;

    const sw = document.createElement('label');
    sw.className = 'ocean-switch';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.checked = Boolean(checked);
    input.addEventListener('change', () => onChange(input.checked));

    const track = document.createElement('span');
    track.className = 'ocean-switch-track';
    track.setAttribute('aria-hidden', 'true');

    sw.appendChild(input);
    sw.appendChild(track);
    row.appendChild(lbl);
    row.appendChild(sw);
    return { row, input };
  }

  function createSliderRow(id, label, min, max, step, value, formatter, onChange) {
    const wrap = document.createElement('div');
    wrap.className = 'ocean-slider-group';

    const head = document.createElement('div');
    head.className = 'ocean-slider-head';

    const lbl = document.createElement('label');
    lbl.htmlFor = id;
    lbl.textContent = label;

    const valSpan = document.createElement('span');
    valSpan.className = 'ocean-slider-val';
    valSpan.textContent = formatter(value);

    const input = document.createElement('input');
    input.type = 'range';
    input.id = id;
    input.className = 'ocean-range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);

    input.addEventListener('input', () => {
      const n = Number(input.value);
      valSpan.textContent = formatter(n);
      onChange(n);
    });

    head.appendChild(lbl);
    head.appendChild(valSpan);
    wrap.appendChild(head);
    wrap.appendChild(input);
    return { wrap, input, valSpan, formatter };
  }

  function createDecimalSliderRow(id, label, min, max, step, value, onChange, onCommit) {
    const wrap = document.createElement('div');
    wrap.className = 'ocean-slider-group';

    const head = document.createElement('div');
    head.className = 'ocean-slider-head';

    const lbl = document.createElement('label');
    lbl.htmlFor = `${id}-num`;
    lbl.textContent = label;

    const numWrap = document.createElement('div');
    numWrap.className = 'ocean-num-wrap';

    const numInput = document.createElement('input');
    numInput.type = 'text';
    numInput.inputMode = 'decimal';
    numInput.id = `${id}-num`;
    numInput.className = 'ocean-num-input';
    numInput.value = formatDecimal(value);
    numInput.setAttribute('aria-label', `${label} percentage`);

    const unit = document.createElement('span');
    unit.className = 'ocean-num-unit';
    unit.textContent = '%';

    numWrap.appendChild(numInput);
    numWrap.appendChild(unit);

    const input = document.createElement('input');
    input.type = 'range';
    input.id = id;
    input.className = 'ocean-range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(round2(value));

    input.addEventListener('input', () => {
      const n = round2(clampNum(input.value, min, max, value));
      numInput.value = formatDecimal(n);
      onChange(n);
    });

    numInput.addEventListener('input', () => {
      const raw = numInput.value.trim().replace(',', '.');
      if (raw === '' || raw === '-' || raw === '.' || raw === '-.' || raw.endsWith('.')) return;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return;
      const clamped = round2(clampNum(parsed, min, max, value));
      input.value = String(clamped);
      onChange(clamped);
    });

    const commitNumeric = () => {
      const raw = numInput.value.trim().replace(',', '.');
      const parsed = raw === '' ? Number(input.value) : Number(raw);
      const clamped = round2(clampNum(parsed, min, max, Number(input.value)));
      numInput.value = formatDecimal(clamped);
      input.value = String(clamped);
      onCommit(clamped);
    };

    numInput.addEventListener('blur', commitNumeric);
    numInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitNumeric();
        numInput.blur();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const delta = (e.shiftKey ? 1.0 : 0.1) * (e.key === 'ArrowUp' ? 1 : -1);
        const cur = Number(numInput.value.trim().replace(',', '.'));
        const base = Number.isFinite(cur) ? cur : Number(input.value);
        const next = round2(clampNum(base + delta, min, max, base));
        numInput.value = formatDecimal(next);
        input.value = String(next);
        onChange(next);
      }
    });

    head.appendChild(lbl);
    head.appendChild(numWrap);
    wrap.appendChild(head);
    wrap.appendChild(input);
    return { wrap, input, numInput };
  }

  function setDecimalSliderControl(ctrl, val) {
    if (!ctrl) return;
    const r = round2(val);
    ctrl.input.value = String(r);
    if (document.activeElement !== ctrl.numInput) {
      ctrl.numInput.value = formatDecimal(r);
    }
  }

  async function processMascotFile(file) {
    if (!file) throw new Error('No file selected.');
    if (file.size > 25 * 1024 * 1024) {
      throw new Error('Image is larger than 25 MB. Choose a smaller file.');
    }

    // Check magic bytes to preserve animated GIFs without flattening frames
    let isGif = false;
    try {
      const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
      isGif = head.length >= 4 && head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38;
    } catch {}

    if (isGif) {
      if (file.size > 12 * 1024 * 1024) {
        throw new Error('Animated GIF is larger than 12 MB.');
      }
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          let res = typeof reader.result === 'string' ? reader.result : '';
          if (res.startsWith('data:application/octet-stream;base64,')) {
            res = res.replace('data:application/octet-stream;base64,', 'data:image/gif;base64,');
          }
          if (!res.startsWith('data:image/')) {
            reject(new Error('Unsupported GIF encoding.'));
            return;
          }
          resolve(res);
        };
        reader.onerror = () => reject(new Error('Failed to read GIF file.'));
        reader.readAsDataURL(file);
      });
      return { dataUrl, filename: file.name, optimized: false };
    }

    // Decode static images (PNG/WebP/JPEG/AVIF, including large 4K AI/SynthID PNGs or mismatched MIME)
    // via ObjectURL -> Image -> offscreen canvas so transparency is preserved and output stays fast & compact.
    const objUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode image. Ensure it is a valid PNG, WebP, GIF, or JPEG.'));
        el.src = objUrl;
      });

      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      if (!natW || !natH) {
        throw new Error('Image has invalid dimensions.');
      }

      const MAX_DIM = 720;
      const scale = Math.min(1, MAX_DIM / Math.max(natW, natH));
      const outW = Math.max(1, Math.round(natW * scale));
      const outH = Math.max(1, Math.round(natH * scale));

      const off = document.createElement('canvas');
      off.width = outW;
      off.height = outH;
      const ctx = off.getContext('2d', { alpha: true });
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, outW, outH);
      ctx.drawImage(img, 0, 0, outW, outH);

      let dataUrl = off.toDataURL('image/webp', 0.92);
      let outExt = '.webp';
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = off.toDataURL('image/png');
        outExt = '.png';
      }

      const stem = (file.name || 'mascot').replace(/\.[^.]+$/, '') || 'mascot';
      const resized = scale < 1 || file.size > 1024 * 1024;
      return { dataUrl, filename: `${stem}${outExt}`, optimized: resized };
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  function buildSettingsUI() {
    settingsRoot.innerHTML = '';

    triggerBtn = document.createElement('button');
    triggerBtn.id = 'ocean-settings-trigger';
    triggerBtn.type = 'button';
    triggerBtn.setAttribute('aria-haspopup', 'dialog');
    triggerBtn.setAttribute('aria-expanded', 'false');
    triggerBtn.setAttribute('aria-controls', 'ocean-settings-panel');
    triggerBtn.innerHTML = `${buildJellyfishIconSvg('ocean-trigger-icon')}<span>Theme Settings</span>`;
    triggerBtn.addEventListener('click', () => setPanelOpen(!panelOpen));

    panelEl = document.createElement('section');
    panelEl.id = 'ocean-settings-panel';
    panelEl.setAttribute('role', 'dialog');
    panelEl.setAttribute('aria-label', 'Abyssal Gravity Customizer');
    panelEl.setAttribute('data-open', 'false');

    const header = document.createElement('div');
    header.className = 'ocean-panel-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'ocean-panel-title-wrap';
    titleWrap.innerHTML = `${buildJellyfishIconSvg('ocean-trigger-icon')}<h2 class="ocean-panel-title">Abyssal Gravity</h2>`;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ocean-panel-close';
    closeBtn.setAttribute('aria-label', 'Close theme settings');
    closeBtn.innerHTML =
      '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
      '<path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>' +
      '</svg>';
    closeBtn.addEventListener('click', () => {
      setPanelOpen(false);
      triggerBtn.focus();
    });

    header.appendChild(titleWrap);
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'ocean-panel-body';

    toastEl = document.createElement('div');
    toastEl.className = 'ocean-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    body.appendChild(toastEl);

    // --- Section 1: Master Switch ---
    const secMaster = document.createElement('div');
    secMaster.className = 'ocean-section';
    const masterToggle = createToggleRow('ocean-ctrl-enabled', 'Enable Abyssal Gravity', state.enabled, (val) => {
      state.enabled = val;
      applyThemeStyles();
      persistConfig(true);
    });
    controls.enabled = masterToggle.input;
    secMaster.appendChild(masterToggle.row);
    body.appendChild(secMaster);

    // --- Section 2: Colors & Bioluminescence ---
    const secColor = document.createElement('div');
    secColor.className = 'ocean-section';
    const secColorTitle = document.createElement('div');
    secColorTitle.className = 'ocean-section-label';
    secColorTitle.textContent = 'Colors & Bioluminescence';
    secColor.appendChild(secColorTitle);

    const presetGrid = document.createElement('div');
    presetGrid.className = 'ocean-presets';
    controls.presetBtns = [];
    for (const preset of COLOR_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ocean-preset-btn';
      btn.title = preset.label;
      btn.setAttribute('data-hex', preset.hex);
      btn.setAttribute('data-active', state.colors.primaryGlow.toLowerCase() === preset.hex ? 'true' : 'false');
      btn.innerHTML = `<span class="ocean-preset-dot" style="background:${preset.hex};"></span><span>${preset.name}</span>`;
      btn.addEventListener('click', () => {
        state.colors.primaryGlow = preset.hex;
        syncControlsFromState();
        applyThemeStyles();
        persistConfig(true);
      });
      presetGrid.appendChild(btn);
      controls.presetBtns.push(btn);
    }
    secColor.appendChild(presetGrid);

    const colorRow = document.createElement('div');
    colorRow.className = 'ocean-color-row';
    const colorLbl = document.createElement('label');
    colorLbl.className = 'ocean-row-label';
    colorLbl.htmlFor = 'ocean-ctrl-color-hex';
    colorLbl.textContent = 'Primary Glow Color';

    const colorControls = document.createElement('div');
    colorControls.className = 'ocean-color-controls';

    const hexInput = document.createElement('input');
    hexInput.type = 'text';
    hexInput.id = 'ocean-ctrl-color-hex';
    hexInput.className = 'ocean-hex-input';
    hexInput.value = state.colors.primaryGlow;
    hexInput.maxLength = 7;
    hexInput.spellcheck = false;
    hexInput.setAttribute('aria-label', 'Primary glow hex color');

    const swatchBtn = document.createElement('button');
    swatchBtn.type = 'button';
    swatchBtn.id = 'ocean-ctrl-color';
    swatchBtn.className = 'ocean-color-swatch';
    swatchBtn.setAttribute('aria-expanded', 'false');
    swatchBtn.setAttribute('aria-label', 'Toggle custom color picker');
    const swatchFill = document.createElement('span');
    swatchFill.className = 'ocean-color-swatch-fill';
    swatchFill.style.background = state.colors.primaryGlow;
    swatchBtn.appendChild(swatchFill);

    colorControls.appendChild(hexInput);
    colorControls.appendChild(swatchBtn);
    colorRow.appendChild(colorLbl);
    colorRow.appendChild(colorControls);
    secColor.appendChild(colorRow);

    // Inline dark-glass HSV color picker (never overflows or clips off the right screen edge!)
    const pickerBox = document.createElement('div');
    pickerBox.className = 'ocean-color-picker';
    pickerBox.setAttribute('data-open', 'false');

    const svBox = document.createElement('div');
    svBox.className = 'ocean-sv-box';
    const svWhite = document.createElement('div');
    svWhite.className = 'ocean-sv-white';
    const svBlack = document.createElement('div');
    svBlack.className = 'ocean-sv-black';
    const svThumb = document.createElement('div');
    svThumb.className = 'ocean-sv-thumb';
    svBox.appendChild(svWhite);
    svBox.appendChild(svBlack);
    svBox.appendChild(svThumb);

    const hueSlider = document.createElement('input');
    hueSlider.type = 'range';
    hueSlider.className = 'ocean-hue-range';
    hueSlider.min = '0';
    hueSlider.max = '360';
    hueSlider.step = '1';
    hueSlider.setAttribute('aria-label', 'Glow color hue');

    pickerBox.appendChild(svBox);
    pickerBox.appendChild(hueSlider);
    secColor.appendChild(pickerBox);

    const initRgb = hexToRgb(state.colors.primaryGlow);
    let pickerHsv = rgbToHsv(initRgb.r, initRgb.g, initRgb.b);

    function renderColorPickerVisuals(syncHexField = true) {
      svBox.style.backgroundColor = `hsl(${Math.round(pickerHsv.h)}, 100%, 50%)`;
      svThumb.style.left = `${(pickerHsv.s * 100).toFixed(1)}%`;
      svThumb.style.top = `${((1 - pickerHsv.v) * 100).toFixed(1)}%`;
      hueSlider.value = String(Math.round(pickerHsv.h));
      swatchFill.style.background = state.colors.primaryGlow;
      if (syncHexField && document.activeElement !== hexInput) {
        hexInput.value = state.colors.primaryGlow;
      }
    }

    function applyPickerColor(immediatePersist = false) {
      state.colors.primaryGlow = hsvToHex(pickerHsv.h, pickerHsv.s, pickerHsv.v);
      renderColorPickerVisuals(true);
      updatePresetHighlight();
      applyThemeStyles();
      persistConfig(immediatePersist);
    }

    function updateSvFromPointer(e, immediatePersist = false) {
      const rect = svBox.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pickerHsv.s = clampNum((e.clientX - rect.left) / rect.width, 0, 1, pickerHsv.s);
      pickerHsv.v = clampNum(1 - (e.clientY - rect.top) / rect.height, 0, 1, pickerHsv.v);
      applyPickerColor(immediatePersist);
    }

    svBox.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        svBox.setPointerCapture(e.pointerId);
      } catch {}
      updateSvFromPointer(e, false);
    });
    svBox.addEventListener('pointermove', (e) => {
      if (e.buttons !== 1) return;
      updateSvFromPointer(e, false);
    });
    svBox.addEventListener('pointerup', (e) => {
      try {
        svBox.releasePointerCapture(e.pointerId);
      } catch {}
      updateSvFromPointer(e, true);
    });

    hueSlider.addEventListener('input', () => {
      pickerHsv.h = clampNum(hueSlider.value, 0, 360, pickerHsv.h);
      applyPickerColor(false);
    });
    hueSlider.addEventListener('change', () => {
      persistConfig(true);
    });

    swatchBtn.addEventListener('click', () => {
      const nextOpen = pickerBox.getAttribute('data-open') !== 'true';
      pickerBox.setAttribute('data-open', nextOpen ? 'true' : 'false');
      swatchBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
      if (nextOpen) renderColorPickerVisuals(true);
    });

    hexInput.addEventListener('input', () => {
      let raw = hexInput.value.trim();
      if (!raw.startsWith('#')) raw = `#${raw}`;
      if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
        raw = `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
      }
      if (isValidHex(raw)) {
        state.colors.primaryGlow = raw.toLowerCase();
        const rgbVal = hexToRgb(state.colors.primaryGlow);
        pickerHsv = rgbToHsv(rgbVal.r, rgbVal.g, rgbVal.b);
        renderColorPickerVisuals(false);
        updatePresetHighlight();
        applyThemeStyles();
        persistConfig(false);
      }
    });
    hexInput.addEventListener('blur', () => {
      hexInput.value = state.colors.primaryGlow;
      persistConfig(true);
    });
    hexInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        hexInput.blur();
      }
    });

    controls.primaryGlow = {
      setHex(hex) {
        const clean = isValidHex(hex) ? hex.toLowerCase() : DEFAULT_CONFIG.colors.primaryGlow;
        const rgbVal = hexToRgb(clean);
        pickerHsv = rgbToHsv(rgbVal.r, rgbVal.g, rgbVal.b);
        renderColorPickerVisuals(true);
      }
    };
    renderColorPickerVisuals(true);

    const depthSlider = createSliderRow(
      'ocean-ctrl-depth',
      'Background Darkness / Depth',
      0.5,
      1.0,
      0.02,
      state.colors.backgroundDepth,
      (v) => `${Math.round(v * 100)}%`,
      (v) => {
        state.colors.backgroundDepth = v;
        applyThemeStyles();
        persistConfig(false);
      }
    );
    controls.backgroundDepth = depthSlider;
    secColor.appendChild(depthSlider.wrap);

    const glowSlider = createSliderRow(
      'ocean-ctrl-glow',
      'Glow Intensity',
      0.1,
      1.5,
      0.05,
      state.colors.glowIntensity,
      (v) => `${Math.round(v * 100)}%`,
      (v) => {
        state.colors.glowIntensity = v;
        applyThemeStyles();
        persistConfig(false);
      }
    );
    controls.glowIntensity = glowSlider;
    secColor.appendChild(glowSlider.wrap);
    body.appendChild(secColor);

    // --- Section 3: Interactive Effects & 3-Mode Jellyfish Cursor ---
    const secFx = document.createElement('div');
    secFx.className = 'ocean-section';
    const secFxTitle = document.createElement('div');
    secFxTitle.className = 'ocean-section-label';
    secFxTitle.textContent = 'Atmosphere & Cursor Effects';
    secFx.appendChild(secFxTitle);

    const cursorModeLbl = document.createElement('div');
    cursorModeLbl.className = 'ocean-row-sub';
    cursorModeLbl.textContent = 'Jellyfish Cursor Mode';
    secFx.appendChild(cursorModeLbl);

    const cursorSegmented = document.createElement('div');
    cursorSegmented.className = 'ocean-segmented';
    cursorSegmented.setAttribute('role', 'group');
    cursorSegmented.setAttribute('aria-label', 'Jellyfish Cursor Mode');
    controls.cursorModeBtns = [];
    for (const opt of CURSOR_MODES) {
      const segBtn = document.createElement('button');
      segBtn.type = 'button';
      segBtn.className = 'ocean-seg-btn';
      segBtn.setAttribute('data-mode', opt.value);
      segBtn.setAttribute('aria-pressed', state.effects.cursorMode === opt.value ? 'true' : 'false');
      segBtn.textContent = opt.label;
      segBtn.addEventListener('click', () => {
        state.effects.cursorMode = opt.value;
        state.effects.cursorJellyfish = opt.value !== 'off';
        syncControlsFromState();
        applyThemeStyles();
        persistConfig(true);
      });
      cursorSegmented.appendChild(segBtn);
      controls.cursorModeBtns.push(segBtn);
    }
    secFx.appendChild(cursorSegmented);

    const curSizeSlider = createSliderRow(
      'ocean-ctrl-cur-size',
      'Cursor Jellyfish Size',
      18,
      42,
      1,
      state.effects.cursorSize,
      (v) => `${Math.round(v)}px`,
      (v) => {
        state.effects.cursorSize = Math.round(v);
        persistConfig(false);
      }
    );
    controls.cursorSize = curSizeSlider;
    secFx.appendChild(curSizeSlider.wrap);

    const curSmoothSlider = createSliderRow(
      'ocean-ctrl-cur-smooth',
      'Follower Smoothness / Delay',
      0.04,
      0.28,
      0.01,
      state.effects.cursorSmoothness,
      (v) => `${Math.round(v * 100)}%`,
      (v) => {
        state.effects.cursorSmoothness = v;
        persistConfig(false);
      }
    );
    controls.cursorSmoothness = curSmoothSlider;
    secFx.appendChild(curSmoothSlider.wrap);

    const ambToggle = createToggleRow('ocean-ctrl-amb', 'Ambient Jellyfish', state.effects.ambientJellyfish, (v) => {
      state.effects.ambientJellyfish = v;
      applyThemeStyles();
      persistConfig(true);
    });
    controls.ambientJellyfish = ambToggle.input;
    secFx.appendChild(ambToggle.row);

    const ambCountSlider = createSliderRow(
      'ocean-ctrl-amb-count',
      'Ambient Count',
      2,
      20,
      1,
      state.effects.ambientCount,
      (v) => `${Math.round(v)}`,
      (v) => {
        state.effects.ambientCount = Math.round(v);
        syncAmbientJellyfishPopulation();
        persistConfig(false);
      }
    );
    controls.ambientCount = ambCountSlider;
    secFx.appendChild(ambCountSlider.wrap);

    const ambOpacitySlider = createSliderRow(
      'ocean-ctrl-amb-opacity',
      'Ambient Opacity (Auto-Dims in Chat)',
      0.15,
      1.0,
      0.05,
      state.effects.ambientOpacity,
      (v) => `${Math.round(v * 100)}%`,
      (v) => {
        state.effects.ambientOpacity = v;
        persistConfig(false);
      }
    );
    controls.ambientOpacity = ambOpacitySlider;
    secFx.appendChild(ambOpacitySlider.wrap);

    const divToggle = createToggleRow('ocean-ctrl-div', 'Glowing Sidebar Divider', state.effects.sidebarDividerGlow, (v) => {
      state.effects.sidebarDividerGlow = v;
      applyThemeStyles();
      persistConfig(true);
    });
    controls.sidebarDividerGlow = divToggle.input;
    secFx.appendChild(divToggle.row);

    const waveToggle = createToggleRow('ocean-ctrl-wave', 'Wave Glow Animation', state.effects.waveGlow, (v) => {
      state.effects.waveGlow = v;
      state.effects.sidebarDividerPulse = v;
      syncControlsFromState();
      applyThemeStyles();
      persistConfig(true);
    });
    controls.waveGlow = waveToggle.input;
    secFx.appendChild(waveToggle.row);

    const waveSpeedSlider = createSliderRow(
      'ocean-ctrl-wave-speed',
      'Wave Speed (Cycle Duration)',
      3.0,
      12.0,
      0.5,
      state.effects.waveSpeed,
      (v) => `${Number(v).toFixed(1)}s`,
      (v) => {
        state.effects.waveSpeed = v;
        applyThemeStyles();
        persistConfig(false);
      }
    );
    controls.waveSpeed = waveSpeedSlider;
    secFx.appendChild(waveSpeedSlider.wrap);

    const raysToggle = createToggleRow('ocean-ctrl-rays', 'Underwater Volumetric Rays', state.effects.volumetricRays, (v) => {
      state.effects.volumetricRays = v;
      applyThemeStyles();
      persistConfig(true);
    });
    controls.volumetricRays = raysToggle.input;
    secFx.appendChild(raysToggle.row);

    const trafficToggle = createToggleRow('ocean-ctrl-traffic', 'macOS Traffic-Light Buttons', state.effects.macTrafficLights, (v) => {
      state.effects.macTrafficLights = v;
      applyThemeStyles();
      persistConfig(true);
    });
    controls.macTrafficLights = trafficToggle.input;
    secFx.appendChild(trafficToggle.row);
    body.appendChild(secFx);

    // --- Section 4: Optional Custom Mascot / Sticker ---
    const secMascot = document.createElement('div');
    secMascot.className = 'ocean-section';
    const secMascotTitle = document.createElement('div');
    secMascotTitle.className = 'ocean-section-label';
    secMascotTitle.textContent = 'Custom Mascot / Sticker (Optional)';
    secMascot.appendChild(secMascotTitle);

    const mascotToggle = createToggleRow('ocean-ctrl-mascot', 'Show Mascot', state.mascot.enabled, (v) => {
      state.mascot.enabled = v;
      syncSidebarAndLayout();
      persistConfig(true);
      if (v && !state.mascot.imageData) {
        showToast('Select a PNG, WebP, or GIF image to display your mascot.');
      }
    });
    controls.mascotEnabled = mascotToggle.input;
    secMascot.appendChild(mascotToggle.row);

    const mascotStatus = document.createElement('div');
    mascotStatus.className = 'ocean-mascot-status';
    const mascotStatusText = document.createElement('span');
    const mascotThumb = document.createElement('img');
    mascotThumb.className = 'ocean-mascot-thumb';
    mascotThumb.alt = 'Mascot preview';
    mascotThumb.style.display = 'none';
    mascotStatus.appendChild(mascotStatusText);
    mascotStatus.appendChild(mascotThumb);
    controls.mascotStatusText = mascotStatusText;
    controls.mascotThumb = mascotThumb;
    secMascot.appendChild(mascotStatus);

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/png,image/webp,image/gif,image/jpeg,image/avif,.png,.webp,.gif,.jpg,.jpeg,.avif';
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files && fileInput.files[0];
      fileInput.value = '';
      if (!file) return;
      try {
        const result = await processMascotFile(file);
        state.mascot.imageData = result.dataUrl;
        state.mascot.imagePath = result.filename;
        state.mascot.enabled = true;
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch {}
        const bridged = sendBridge({ action: 'uploadMascot', filename: result.filename, dataUrl: result.dataUrl });
        if (!bridged) {
          persistConfig(true);
        }
        syncControlsFromState();
        syncSidebarAndLayout();
        showToast(
          result.optimized
            ? `Mascot optimized & saved: ${file.name}`
            : `Mascot saved: ${file.name}`
        );
      } catch (err) {
        showToast(err && err.message ? err.message : 'Failed to load mascot image.');
      }
    });
    secMascot.appendChild(fileInput);

    const mascotActions = document.createElement('div');
    mascotActions.className = 'ocean-mascot-actions';

    const pickImgBtn = document.createElement('button');
    pickImgBtn.type = 'button';
    pickImgBtn.className = 'ocean-btn';
    pickImgBtn.textContent = 'Choose Image (PNG/WebP/GIF)';
    pickImgBtn.addEventListener('click', () => fileInput.click());

    const clearImgBtn = document.createElement('button');
    clearImgBtn.type = 'button';
    clearImgBtn.className = 'ocean-btn';
    clearImgBtn.textContent = 'Remove';
    clearImgBtn.style.flex = '0 0 auto';
    clearImgBtn.addEventListener('click', () => {
      state.mascot.imageData = '';
      state.mascot.imagePath = '';
      state.mascot.enabled = false;
      sendBridge({ action: 'deleteMascot' });
      syncControlsFromState();
      syncSidebarAndLayout();
      persistConfig(true);
      showToast('Mascot image removed.');
    });
    controls.clearImgBtn = clearImgBtn;

    mascotActions.appendChild(pickImgBtn);
    mascotActions.appendChild(clearImgBtn);
    secMascot.appendChild(mascotActions);

    const posLbl = document.createElement('label');
    posLbl.className = 'ocean-row-sub';
    posLbl.htmlFor = 'ocean-ctrl-mascot-pos';
    posLbl.textContent = 'Mascot Position';
    secMascot.appendChild(posLbl);

    const posSelect = document.createElement('select');
    posSelect.id = 'ocean-ctrl-mascot-pos';
    posSelect.className = 'ocean-select';
    const positions = [
      { value: 'sidebar-divider', label: 'Above Settings / Sidebar Divider' },
      { value: 'bottom-right', label: 'Bottom Right' },
      { value: 'bottom-left', label: 'Bottom Left' },
      { value: 'custom', label: 'Custom Offset (X/Y)' }
    ];
    for (const p of positions) {
      const opt = document.createElement('option');
      opt.value = p.value;
      opt.textContent = p.label;
      posSelect.appendChild(opt);
    }
    posSelect.value = state.mascot.position;
    posSelect.addEventListener('change', () => {
      state.mascot.position = posSelect.value;
      customXyRow.style.display = state.mascot.position === 'custom' ? 'grid' : 'none';
      syncSidebarAndLayout();
      persistConfig(true);
    });
    controls.mascotPosition = posSelect;
    secMascot.appendChild(posSelect);

    const customXyRow = document.createElement('div');
    customXyRow.className = 'ocean-custom-xy';
    customXyRow.style.display = state.mascot.position === 'custom' ? 'grid' : 'none';

    const customXSlider = createDecimalSliderRow(
      'ocean-ctrl-mascot-x',
      'Offset X',
      -10,
      100,
      0.01,
      state.mascot.customX,
      (v) => {
        state.mascot.customX = v;
        syncSidebarAndLayout();
        persistConfig(false);
      },
      (v) => {
        state.mascot.customX = v;
        syncSidebarAndLayout();
        persistConfig(true);
      }
    );
    const customYSlider = createDecimalSliderRow(
      'ocean-ctrl-mascot-y',
      'Offset Y',
      -10,
      100,
      0.01,
      state.mascot.customY,
      (v) => {
        state.mascot.customY = v;
        syncSidebarAndLayout();
        persistConfig(false);
      },
      (v) => {
        state.mascot.customY = v;
        syncSidebarAndLayout();
        persistConfig(true);
      }
    );
    controls.customXyRow = customXyRow;
    controls.customX = customXSlider;
    controls.customY = customYSlider;
    customXyRow.appendChild(customXSlider.wrap);
    customXyRow.appendChild(customYSlider.wrap);
    secMascot.appendChild(customXyRow);

    const scaleSlider = createSliderRow(
      'ocean-ctrl-mascot-scale',
      'Mascot Scale',
      0.4,
      2.0,
      0.05,
      state.mascot.scale,
      (v) => `${Math.round(v * 100)}%`,
      (v) => {
        state.mascot.scale = v;
        syncSidebarAndLayout();
        persistConfig(false);
      }
    );
    controls.mascotScale = scaleSlider;
    secMascot.appendChild(scaleSlider.wrap);

    const mascotOpacitySlider = createSliderRow(
      'ocean-ctrl-mascot-opacity',
      'Mascot Opacity',
      0.15,
      1.0,
      0.05,
      state.mascot.opacity,
      (v) => `${Math.round(v * 100)}%`,
      (v) => {
        state.mascot.opacity = v;
        syncSidebarAndLayout();
        persistConfig(false);
      }
    );
    controls.mascotOpacity = mascotOpacitySlider;
    secMascot.appendChild(mascotOpacitySlider.wrap);
    body.appendChild(secMascot);

    // --- Section 5: Utilities & Clean Uninstall ---
    const secUtil = document.createElement('div');
    secUtil.className = 'ocean-section';
    const secUtilTitle = document.createElement('div');
    secUtilTitle.className = 'ocean-section-label';
    secUtilTitle.textContent = 'Utilities';
    secUtil.appendChild(secUtilTitle);

    const utilRow1 = document.createElement('div');
    utilRow1.className = 'ocean-mascot-actions';

    const openFolderBtn = document.createElement('button');
    openFolderBtn.type = 'button';
    openFolderBtn.className = 'ocean-btn';
    openFolderBtn.textContent = 'Open Theme Folder';
    openFolderBtn.addEventListener('click', () => {
      const sent = sendBridge({ action: 'openFolder' });
      showToast(sent ? 'Opening ~/.gemini/antigravity/ocean-theme/' : 'Folder path: ~/.gemini/antigravity/ocean-theme/');
    });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'ocean-btn';
    resetBtn.textContent = 'Reset Default';
    resetBtn.addEventListener('click', () => {
      state = deepMergeConfig(DEFAULT_CONFIG);
      sendBridge({ action: 'resetDefault' });
      syncControlsFromState();
      applyThemeStyles();
      persistConfig(true);
      showToast('Theme configuration reset to defaults.');
    });

    utilRow1.appendChild(openFolderBtn);
    utilRow1.appendChild(resetBtn);
    secUtil.appendChild(utilRow1);

    const uninstallBtn = document.createElement('button');
    uninstallBtn.type = 'button';
    uninstallBtn.className = 'ocean-btn ocean-btn-danger';
    uninstallBtn.textContent = 'Uninstall Theme';
    uninstallBtn.addEventListener('click', () => {
      confirmBoxEl.setAttribute('data-visible', 'true');
    });
    secUtil.appendChild(uninstallBtn);

    confirmBoxEl = document.createElement('div');
    confirmBoxEl.className = 'ocean-confirm-box';
    confirmBoxEl.setAttribute('data-visible', 'false');

    const confirmText = document.createElement('div');
    confirmText.textContent = 'Remove theme injection, stop background watcher, and restore default Antigravity appearance?';

    const confirmBtns = document.createElement('div');
    confirmBtns.className = 'ocean-mascot-actions';

    const cancelUninstallBtn = document.createElement('button');
    cancelUninstallBtn.type = 'button';
    cancelUninstallBtn.className = 'ocean-btn';
    cancelUninstallBtn.textContent = 'Cancel';
    cancelUninstallBtn.addEventListener('click', () => {
      confirmBoxEl.setAttribute('data-visible', 'false');
    });

    const confirmUninstallBtn = document.createElement('button');
    confirmUninstallBtn.type = 'button';
    confirmUninstallBtn.className = 'ocean-btn ocean-btn-danger';
    confirmUninstallBtn.textContent = 'Confirm Uninstall';
    confirmUninstallBtn.addEventListener('click', () => {
      const sent = sendBridge({ action: 'uninstall' });
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {}
      if (!sent) {
        showToast('Uninstalling theme overlay from current window...');
      }
      setTimeout(() => {
        if (typeof window.__oceanThemeTeardown === 'function') {
          window.__oceanThemeTeardown();
        }
      }, 120);
    });

    confirmBtns.appendChild(cancelUninstallBtn);
    confirmBtns.appendChild(confirmUninstallBtn);
    confirmBoxEl.appendChild(confirmText);
    confirmBoxEl.appendChild(confirmBtns);
    secUtil.appendChild(confirmBoxEl);
    body.appendChild(secUtil);

    panelEl.appendChild(header);
    panelEl.appendChild(body);
    settingsRoot.appendChild(panelEl);
    settingsRoot.appendChild(triggerBtn);

    syncControlsFromState();
  }

  function updatePresetHighlight() {
    if (!controls.presetBtns) return;
    const current = state.colors.primaryGlow.toLowerCase();
    for (const btn of controls.presetBtns) {
      btn.setAttribute('data-active', btn.getAttribute('data-hex') === current ? 'true' : 'false');
    }
  }

  function setSliderControl(ctrl, val) {
    if (!ctrl) return;
    ctrl.input.value = String(val);
    ctrl.valSpan.textContent = ctrl.formatter(val);
  }

  function syncControlsFromState() {
    if (!controls.enabled) return;
    controls.enabled.checked = state.enabled;
    if (controls.primaryGlow && typeof controls.primaryGlow.setHex === 'function') {
      controls.primaryGlow.setHex(state.colors.primaryGlow);
    }
    updatePresetHighlight();
    setSliderControl(controls.backgroundDepth, state.colors.backgroundDepth);
    setSliderControl(controls.glowIntensity, state.colors.glowIntensity);

    if (controls.cursorModeBtns) {
      for (const btn of controls.cursorModeBtns) {
        btn.setAttribute('aria-pressed', btn.getAttribute('data-mode') === state.effects.cursorMode ? 'true' : 'false');
      }
    }
    setSliderControl(controls.cursorSize, state.effects.cursorSize);
    setSliderControl(controls.cursorSmoothness, state.effects.cursorSmoothness);
    controls.cursorSize.wrap.style.display = state.effects.cursorMode === 'off' ? 'none' : 'flex';
    controls.cursorSmoothness.wrap.style.display = state.effects.cursorMode === 'follower' ? 'flex' : 'none';

    controls.ambientJellyfish.checked = state.effects.ambientJellyfish;
    setSliderControl(controls.ambientCount, state.effects.ambientCount);
    setSliderControl(controls.ambientOpacity, state.effects.ambientOpacity);

    controls.sidebarDividerGlow.checked = state.effects.sidebarDividerGlow;
    controls.waveGlow.checked = state.effects.waveGlow;
    setSliderControl(controls.waveSpeed, state.effects.waveSpeed);
    controls.waveSpeed.wrap.style.display = state.effects.waveGlow ? 'flex' : 'none';
    controls.volumetricRays.checked = state.effects.volumetricRays;
    controls.macTrafficLights.checked = state.effects.macTrafficLights;

    controls.mascotEnabled.checked = state.mascot.enabled;
    controls.mascotPosition.value = state.mascot.position;
    controls.customXyRow.style.display = state.mascot.position === 'custom' ? 'grid' : 'none';
    setDecimalSliderControl(controls.customX, state.mascot.customX);
    setDecimalSliderControl(controls.customY, state.mascot.customY);
    setSliderControl(controls.mascotScale, state.mascot.scale);
    setSliderControl(controls.mascotOpacity, state.mascot.opacity);

    if (state.mascot.imageData) {
      controls.mascotStatusText.textContent = state.mascot.imagePath || 'Custom mascot loaded';
      controls.mascotThumb.src = state.mascot.imageData;
      controls.mascotThumb.style.display = 'block';
      controls.clearImgBtn.disabled = false;
    } else {
      controls.mascotStatusText.textContent = 'No mascot image selected';
      controls.mascotThumb.removeAttribute('src');
      controls.mascotThumb.style.display = 'none';
      controls.clearImgBtn.disabled = true;
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && panelOpen) {
      setPanelOpen(false);
      if (triggerBtn) triggerBtn.focus();
    }
  }

  function onDocumentClick(e) {
    if (!panelOpen) return;
    if (!settingsRoot.contains(e.target)) {
      setPanelOpen(false);
    }
  }

  // ==========================================================================
  // 6. Lifecycle, Observers & Public Hot-Reload Hooks
  // ==========================================================================

  function attachSidebarObserver() {
    if (sidebarResizeObserver) {
      sidebarResizeObserver.disconnect();
      sidebarResizeObserver = null;
    }
    const sidebar = findSidebarElement();
    if (sidebar && typeof ResizeObserver === 'function') {
      sidebarResizeObserver = new ResizeObserver(scheduleLayoutSync);
      sidebarResizeObserver.observe(sidebar);
    }
  }

  function scheduleDomRescan() {
    if (domScanTimer || destroyed) return;
    domScanTimer = setTimeout(() => {
      domScanTimer = null;
      if (destroyed) return;
      if (!settingsRoot.isConnected && document.body) {
        mountGlobalOverlays();
      }
      attachSidebarObserver();
      syncSidebarAndLayout();
    }, 180);
  }

  const domMutationObserver = new MutationObserver(() => {
    scheduleDomRescan();
  });

  function start() {
    if (pendingCssText) {
      ensureStyleTag(pendingCssText);
      pendingCssText = '';
    }
    mountGlobalOverlays();
    mountWorkspaceAmbientLayers();
    buildSettingsUI();
    resizeCanvases();
    applyThemeStyles();
    attachSidebarObserver();

    window.addEventListener('resize', resizeCanvases, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onPointerLeaveWindow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('click', onDocumentClick);

    if (reducedMotionQuery && typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', onReducedMotionChange);
    }

    if (document.body) {
      domMutationObserver.observe(document.body, { childList: true, subtree: true });
    }
  }

  window.__oceanThemeApplyCss = function (cssText) {
    if (destroyed) return;
    ensureStyleTag(cssText);
  };

  window.__oceanThemeApplyConfig = function (nextConfig) {
    if (destroyed) return;
    state = deepMergeConfig(nextConfig);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
    syncControlsFromState();
    applyThemeStyles();
  };

  window.__oceanThemeTeardown = function () {
    destroyed = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (layoutRafId) cancelAnimationFrame(layoutRafId);
    if (domScanTimer) clearTimeout(domScanTimer);
    if (saveTimer) clearTimeout(saveTimer);
    if (toastTimer) clearTimeout(toastTimer);
    rafId = null;
    layoutRafId = null;
    domScanTimer = null;

    if (hostResizeObserver) {
      hostResizeObserver.disconnect();
      hostResizeObserver = null;
    }
    if (sidebarResizeObserver) {
      sidebarResizeObserver.disconnect();
      sidebarResizeObserver = null;
    }
    domMutationObserver.disconnect();

    window.removeEventListener('resize', resizeCanvases);
    window.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('mouseleave', onPointerLeaveWindow);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('click', onDocumentClick);
    if (reducedMotionQuery && typeof reducedMotionQuery.removeEventListener === 'function') {
      reducedMotionQuery.removeEventListener('change', onReducedMotionChange);
    }

    for (const id of [
      'ocean-theme-style',
      'ocean-rays-layer',
      'ocean-jellyfish-canvas',
      'ocean-cursor-canvas',
      'ocean-sidebar-divider',
      'ocean-traffic-lights',
      'ocean-mascot-layer',
      'ocean-settings-root'
    ]) {
      const el = document.getElementById(id);
      if (el) el.remove();
    }

    for (const attr of [
      'data-ocean-canvas-host',
      'data-ocean-hero-logo',
      'data-ocean-suggestion',
      'data-ocean-inspector',
      'data-ocean-tb-clear'
    ]) {
      document.querySelectorAll(`[${attr}]`).forEach((el) => el.removeAttribute(attr));
    }

    const root = document.documentElement;
    if (root) {
      root.removeAttribute('data-ocean-theme');
      root.removeAttribute('data-ocean-divider');
      root.removeAttribute('data-ocean-wave');
      root.removeAttribute('data-ocean-traffic');
      root.removeAttribute('data-ocean-traffic-mounted');
      root.removeAttribute('data-ocean-cursor');
      for (const prop of [
        '--ocean-accent',
        '--ocean-accent-rgb',
        '--ocean-accent-deep',
        '--ocean-glow-intensity',
        '--ocean-wave-speed',
        '--ocean-bg-depth',
        '--ocean-bg-base',
        '--ocean-bg-sidebar',
        '--ocean-bg-surface',
        '--ocean-bg-elevated'
      ]) {
        root.style.removeProperty(prop);
      }
    }

    delete window.__oceanThemeApplyCss;
    delete window.__oceanThemeApplyConfig;
    delete window.__oceanThemeTeardown;
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})(typeof __OCEAN_BOOT_PAYLOAD__ !== 'undefined' ? __OCEAN_BOOT_PAYLOAD__ : null);
