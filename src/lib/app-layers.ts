/**
 * Layered Module App Architecture for Hideaway Lab App Builder.
 * Separates Layer 0 (Core Shell, Theme, Persistent AppStore, Event Bus)
 * from isolated Feature Layers (Layer 1..N).
 * When updating one feature, untouched layers remain byte-for-byte identical,
 * preventing regressions across unrelated features.
 */

export interface AppFeatureLayer {
  id: string;
  name: string;
  icon: string;
  order: number;
  html: string;
  css: string;
  js: string;
  versionTag: string;
}

export interface AppLayerBlueprint {
  schemaVersion: 1;
  appName: string;
  tagline: string;
  accentColor: string;
  sharedStateKey: string;
  themeCss: string;
  layers: AppFeatureLayer[];
}

export interface LayerPatchMergeResult {
  blueprint: AppLayerBlueprint;
  addedLayerIds: string[];
  updatedLayerIds: string[];
  untouchedLayerIds: string[];
  removedLayerIds: string[];
}

export function sanitizeLayerId(raw: string, fallbackIndex: number): string {
  const clean = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return clean || `layer-${fallbackIndex + 1}`;
}

export function sanitizeAccentColor(raw: string | undefined): string {
  if (!raw) return "#10b981";
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  return "#10b981";
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function escapeInlineScriptClosing(code: string): string {
  return code.replace(/<\/script/gi, "<\\/script");
}

function escapeInlineStyleClosing(css: string): string {
  return css.replace(/<\/style/gi, "<\\/style");
}

/**
 * Normalizes LLM-produced layer objects into clean, safe AppFeatureLayer records.
 */
export function normalizeFeatureLayers(
  rawLayers: Array<Partial<AppFeatureLayer>>,
  versionTag: string
): AppFeatureLayer[] {
  const seen = new Set<string>();
  const normalized: AppFeatureLayer[] = [];

  for (let i = 0; i < rawLayers.length; i += 1) {
    const item = rawLayers[i];
    if (!item || typeof item !== "object") continue;
    let id = sanitizeLayerId(String(item.id ?? item.name ?? ""), i);
    while (seen.has(id)) {
      id = `${id}-${i + 1}`;
    }
    seen.add(id);

    const name =
      typeof item.name === "string" && item.name.trim()
        ? item.name.trim().slice(0, 32)
        : `기능 ${i + 1}`;
    const icon =
      typeof item.icon === "string" && item.icon.trim()
        ? item.icon.trim().slice(0, 4)
        : "•";
    const order =
      typeof item.order === "number" && Number.isFinite(item.order)
        ? item.order
        : i + 1;
    const html = typeof item.html === "string" ? item.html.trim() : "";
    const css = typeof item.css === "string" ? item.css.trim() : "";
    const js = typeof item.js === "string" ? item.js.trim() : "";

    if (!html && !js) continue;

    normalized.push({
      id,
      name,
      icon,
      order,
      html: html || `<div class="p-4 text-sm text-slate-600">${escapeHtmlText(name)}</div>`,
      css,
      js,
      versionTag:
        typeof item.versionTag === "string" && item.versionTag.trim()
          ? item.versionTag.trim()
          : versionTag,
    });
  }

  return normalized.sort((a, b) => a.order - b.order);
}

/**
 * Surgically merges touched/new layers onto an existing blueprint while keeping
 * every untouched layer byte-for-byte identical.
 */
export function mergeLayerPatch(params: {
  previous: AppLayerBlueprint;
  touchedLayers: Array<Partial<AppFeatureLayer>>;
  removeLayerIds?: string[];
  allowRemoval?: boolean;
  versionTag: string;
  updatedAppName?: string;
  updatedTagline?: string;
  updatedAccentColor?: string;
  updatedThemeCss?: string;
}): LayerPatchMergeResult {
  const prevById = new Map<string, AppFeatureLayer>();
  for (const layer of params.previous.layers) {
    prevById.set(layer.id, layer);
  }

  const removeSet = new Set(
    params.allowRemoval && Array.isArray(params.removeLayerIds)
      ? params.removeLayerIds.map((id) => id.trim()).filter(Boolean)
      : []
  );

  const incomingNormalized = normalizeFeatureLayers(
    params.touchedLayers,
    params.versionTag
  );
  const incomingById = new Map<string, AppFeatureLayer>();
  for (const l of incomingNormalized) {
    incomingById.set(l.id, { ...l, versionTag: params.versionTag });
  }

  const nextLayers: AppFeatureLayer[] = [];
  const addedLayerIds: string[] = [];
  const updatedLayerIds: string[] = [];
  const untouchedLayerIds: string[] = [];
  const removedLayerIds: string[] = [];

  for (const prevLayer of params.previous.layers) {
    if (removeSet.has(prevLayer.id)) {
      removedLayerIds.push(prevLayer.id);
      continue;
    }
    const replacement = incomingById.get(prevLayer.id);
    if (replacement) {
      nextLayers.push({
        ...replacement,
        order: prevLayer.order,
        versionTag: params.versionTag,
      });
      updatedLayerIds.push(prevLayer.id);
      incomingById.delete(prevLayer.id);
    } else {
      // Strictly preserve byte-for-byte untouched layer!
      nextLayers.push(prevLayer);
      untouchedLayerIds.push(prevLayer.id);
    }
  }

  let nextOrder =
    nextLayers.reduce((max, l) => Math.max(max, l.order), 0) + 1;
  for (const newLayer of incomingById.values()) {
    nextLayers.push({
      ...newLayer,
      order: nextOrder,
      versionTag: params.versionTag,
    });
    addedLayerIds.push(newLayer.id);
    nextOrder += 1;
  }

  const blueprint: AppLayerBlueprint = {
    schemaVersion: 1,
    appName: params.updatedAppName?.trim() || params.previous.appName,
    tagline: params.updatedTagline?.trim() || params.previous.tagline,
    accentColor: params.updatedAccentColor
      ? sanitizeAccentColor(params.updatedAccentColor)
      : params.previous.accentColor,
    sharedStateKey: params.previous.sharedStateKey,
    themeCss:
      typeof params.updatedThemeCss === "string" &&
      params.updatedThemeCss.trim().length > 0
        ? params.updatedThemeCss.trim()
        : params.previous.themeCss,
    layers: nextLayers.sort((a, b) => a.order - b.order),
  };

  return {
    blueprint,
    addedLayerIds,
    updatedLayerIds,
    untouchedLayerIds,
    removedLayerIds,
  };
}

/**
 * Deterministically composes Layer 0 Core Shell + isolated Feature Layers (1..N)
 * into a complete, self-contained HTML5 web app with per-layer error boundaries,
 * shared persistent AppStore (localStorage), and inter-layer AppBus.
 */
export function composeLayeredAppHtml(blueprint: AppLayerBlueprint): string {
  const orderedLayers = [...blueprint.layers].sort((a, b) => a.order - b.order);
  const accent = sanitizeAccentColor(blueprint.accentColor);
  const stateKey =
    blueprint.sharedStateKey.replace(/[^a-zA-Z0-9_-]/g, "") || "hideaway_app";

  const tabButtonsHtml = orderedLayers
    .map(
      (layer, idx) => `
        <button
          type="button"
          class="hl-tab-btn${idx === 0 ? " is-active" : ""}"
          data-hl-tab="${escapeHtmlAttr(layer.id)}"
          role="tab"
          aria-selected="${idx === 0 ? "true" : "false"}"
        >
          <span class="hl-tab-icon" aria-hidden="true">${escapeHtmlText(layer.icon)}</span>
          <span>${escapeHtmlText(layer.name)}</span>
        </button>`
    )
    .join("\n");

  const layerStylesHtml = orderedLayers
    .filter((l) => l.css.trim().length > 0)
    .map(
      (l) =>
        `  <style data-hl-layer-css="${escapeHtmlAttr(l.id)}">\n${escapeInlineStyleClosing(l.css)}\n  </style>`
    )
    .join("\n");

  const layerPanelsHtml = orderedLayers
    .map(
      (layer, idx) => `
      <section
        id="hl-layer-${escapeHtmlAttr(layer.id)}"
        data-hl-layer="${escapeHtmlAttr(layer.id)}"
        data-hl-layer-version="${escapeHtmlAttr(layer.versionTag)}"
        class="hl-layer-panel${idx === 0 ? " is-active" : ""}"
        ${idx === 0 ? "" : "hidden"}
      >
        ${layer.html}
      </section>`
    )
    .join("\n");

  const layerScriptsHtml = orderedLayers
    .map(
      (layer) => `
  <script data-hl-layer-js="${escapeHtmlAttr(layer.id)}">
  (function () {
    var layerId = ${JSON.stringify(layer.id)};
    var root = document.getElementById("hl-layer-" + layerId);
    if (!root) return;
    try {
      (function (root, store, bus, api) {
${escapeInlineScriptClosing(layer.js)}
      })(root, window.AppStore, window.AppBus, window.HideawayLayerAPI);
    } catch (err) {
      console.error("[Layer " + layerId + " error]", err);
      var banner = document.createElement("div");
      banner.className = "hl-layer-error";
      banner.textContent = "이 기능 레이어(" + layerId + ") 초기화 중 오류가 발생했습니다: " + (err && err.message ? err.message : String(err));
      root.prepend(banner);
    }
  })();
  </script>`
    )
    .join("\n");

  return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtmlText(blueprint.appName)}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style data-hl-core-css="true">
    :root {
      --hl-accent: ${accent};
      --hl-bg: #f8fafc;
      --hl-surface: #ffffff;
      --hl-border: #e2e8f0;
      --hl-text: #0f172a;
      --hl-muted: #64748b;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Pretendard", "Segoe UI", Roboto, sans-serif;
      background: var(--hl-bg);
      color: var(--hl-text);
      min-height: 100vh;
    }
    .hl-shell {
      max-width: 960px;
      margin: 0 auto;
      padding: 16px 16px 48px;
    }
    .hl-header {
      background: var(--hl-surface);
      border: 1px solid var(--hl-border);
      border-radius: 18px;
      padding: 18px 20px;
      margin-bottom: 14px;
      box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
    }
    .hl-title {
      margin: 0;
      font-size: 20px;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: var(--hl-text);
    }
    .hl-tagline {
      margin: 4px 0 0;
      font-size: 13px;
      color: var(--hl-muted);
    }
    .hl-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 14px;
    }
    .hl-tab-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 1px solid var(--hl-border);
      background: var(--hl-surface);
      color: #334155;
      border-radius: 12px;
      padding: 9px 14px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s ease;
    }
    .hl-tab-btn:hover {
      border-color: var(--hl-accent);
      color: var(--hl-text);
    }
    .hl-tab-btn.is-active {
      background: var(--hl-accent);
      border-color: var(--hl-accent);
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.12);
    }
    .hl-layer-panel {
      background: var(--hl-surface);
      border: 1px solid var(--hl-border);
      border-radius: 18px;
      padding: 20px;
      box-shadow: 0 2px 12px rgba(15, 23, 42, 0.04);
    }
    .hl-layer-panel[hidden] { display: none !important; }
    .hl-layer-error {
      background: #fef2f2;
      border: 1px solid #fecaca;
      color: #991b1b;
      border-radius: 10px;
      padding: 10px 12px;
      font-size: 12px;
      margin-bottom: 12px;
    }
    button, input, select, textarea { font-family: inherit; }
${escapeInlineStyleClosing(blueprint.themeCss)}
  </style>
${layerStylesHtml}
</head>
<body>
  <div class="hl-shell">
    <header class="hl-header">
      <h1 class="hl-title">${escapeHtmlText(blueprint.appName)}</h1>
      <p class="hl-tagline">${escapeHtmlText(blueprint.tagline)}</p>
    </header>
    <nav class="hl-tabs" role="tablist" aria-label="앱 기능 레이어">
${tabButtonsHtml}
    </nav>
    <main class="hl-layers-root">
${layerPanelsHtml}
    </main>
  </div>

  <script data-hl-core-js="true">
  (function () {
    var BASE_KEY = ${JSON.stringify(stateKey)};
    var listeners = Object.create(null);

    window.AppStore = {
      get: function (subKey, fallbackValue) {
        try {
          var raw = localStorage.getItem(BASE_KEY + ":" + subKey);
          if (raw === null) return fallbackValue;
          return JSON.parse(raw);
        } catch (e) {
          return fallbackValue;
        }
      },
      set: function (subKey, value) {
        try {
          localStorage.setItem(BASE_KEY + ":" + subKey, JSON.stringify(value));
        } catch (e) {}
      },
      remove: function (subKey) {
        try {
          localStorage.removeItem(BASE_KEY + ":" + subKey);
        } catch (e) {}
      }
    };

    window.AppBus = {
      on: function (eventName, handler) {
        if (!listeners[eventName]) listeners[eventName] = [];
        listeners[eventName].push(handler);
      },
      emit: function (eventName, payload) {
        var list = listeners[eventName] || [];
        for (var i = 0; i < list.length; i++) {
          try { list[i](payload); } catch (e) { console.error(e); }
        }
      }
    };

    function activateLayer(layerId) {
      var buttons = document.querySelectorAll("[data-hl-tab]");
      var panels = document.querySelectorAll("[data-hl-layer]");
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        var match = b.getAttribute("data-hl-tab") === layerId;
        b.classList.toggle("is-active", match);
        b.setAttribute("aria-selected", match ? "true" : "false");
      }
      for (var j = 0; j < panels.length; j++) {
        var p = panels[j];
        var pMatch = p.getAttribute("data-hl-layer") === layerId;
        p.classList.toggle("is-active", pMatch);
        if (pMatch) p.removeAttribute("hidden");
        else p.setAttribute("hidden", "");
      }
      window.AppStore.set("__active_tab__", layerId);
      window.AppBus.emit("layer:activated", layerId);
    }

    window.HideawayLayerAPI = {
      switchTo: activateLayer,
      getActiveLayer: function () {
        return window.AppStore.get("__active_tab__", ${JSON.stringify(orderedLayers[0]?.id ?? "")});
      }
    };

    var tabButtons = document.querySelectorAll("[data-hl-tab]");
    for (var k = 0; k < tabButtons.length; k++) {
      (function (btn) {
        btn.addEventListener("click", function () {
          var id = btn.getAttribute("data-hl-tab");
          if (id) activateLayer(id);
        });
      })(tabButtons[k]);
    }

    var savedTab = window.AppStore.get("__active_tab__", null);
    if (savedTab && document.getElementById("hl-layer-" + savedTab)) {
      activateLayer(savedTab);
    }
  })();
  </script>
${layerScriptsHtml}
</body>
</html>`;
}
