import vm from "node:vm";
import { auditAppPreservation, stripSandboxedShim } from "./app-html";
import type { AppLayerBlueprint, LayerPatchMergeResult } from "./app-layers";

export interface AppQaReport {
  passed: boolean;
  checkedAt: string;
  architecture: "layered" | "monolithic";
  scriptCount: number;
  syntaxErrors: string[];
  runtimeErrors: string[];
  reflectionErrors: string[];
  preservationWarnings: string[];
  interactiveElementCount: number;
  layerSummary?: {
    totalLayers: number;
    addedLayerIds: string[];
    updatedLayerIds: string[];
    untouchedLayerIds: string[];
  };
  attemptsUsed: number;
}

interface MockElement {
  tagName: string;
  id: string;
  className: string;
  innerHTML: string;
  textContent: string;
  value: string;
  checked: boolean;
  disabled: boolean;
  hidden: boolean;
  dataset: Record<string, string>;
  style: Record<string, string>;
  attributes: Record<string, string>;
  children: MockElement[];
  parentNode: MockElement | null;
  classList: {
    add: (...cls: string[]) => void;
    remove: (...cls: string[]) => void;
    toggle: (cls: string, force?: boolean) => boolean;
    contains: (cls: string) => boolean;
  };
  addEventListener: (ev: string, fn: (...args: unknown[]) => void) => void;
  removeEventListener: () => void;
  setAttribute: (k: string, v: string) => void;
  getAttribute: (k: string) => string | null;
  removeAttribute: (k: string) => void;
  appendChild: (el: MockElement) => MockElement;
  prepend: (...els: unknown[]) => void;
  append: (...els: unknown[]) => void;
  remove: () => void;
  querySelector: (sel: string) => MockElement | null;
  querySelectorAll: (sel: string) => MockElement[];
  closest: () => MockElement | null;
  focus: () => void;
  blur: () => void;
  click: () => void;
  reset: () => void;
  submit: () => void;
  scrollIntoView: () => void;
  getBoundingClientRect: () => {
    top: number;
    left: number;
    width: number;
    height: number;
    right: number;
    bottom: number;
  };
}

function createMockDomHarness(html: string) {
  const byId = new Map<string, MockElement>();
  const allElements: MockElement[] = [];
  const domReadyCallbacks: Array<() => void> = [];

  function makeElement(
    tag: string,
    id = "",
    attrs: Record<string, string> = {}
  ): MockElement {
    const classSet = new Set(
      (attrs.class ?? "")
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean)
    );
    const listeners = new Map<string, Array<(...args: unknown[]) => void>>();

    const el: MockElement = {
      tagName: tag.toUpperCase(),
      id,
      className: attrs.class ?? "",
      innerHTML: "",
      textContent: "",
      value: attrs.value ?? "",
      checked: false,
      disabled: false,
      hidden: Object.prototype.hasOwnProperty.call(attrs, "hidden"),
      dataset: {},
      style: {},
      attributes: { ...attrs },
      children: [],
      parentNode: null,
      classList: {
        add: (...cls) => {
          cls.forEach((c) => classSet.add(c));
          el.className = Array.from(classSet).join(" ");
        },
        remove: (...cls) => {
          cls.forEach((c) => classSet.delete(c));
          el.className = Array.from(classSet).join(" ");
        },
        toggle: (cls, force) => {
          if (force === true || (force === undefined && !classSet.has(cls))) {
            classSet.add(cls);
            el.className = Array.from(classSet).join(" ");
            return true;
          }
          classSet.delete(cls);
          el.className = Array.from(classSet).join(" ");
          return false;
        },
        contains: (cls) => classSet.has(cls),
      },
      addEventListener: (ev, fn) => {
        const list = listeners.get(ev) ?? [];
        list.push(fn);
        listeners.set(ev, list);
      },
      removeEventListener: () => {},
      setAttribute: (k, v) => {
        el.attributes[k] = String(v);
        if (k === "id") {
          el.id = String(v);
          byId.set(el.id, el);
        }
        if (k.startsWith("data-")) {
          el.dataset[k.slice(5)] = String(v);
        }
      },
      getAttribute: (k) =>
        Object.prototype.hasOwnProperty.call(el.attributes, k)
          ? el.attributes[k]
          : null,
      removeAttribute: (k) => {
        delete el.attributes[k];
        if (k === "hidden") el.hidden = false;
      },
      appendChild: (child) => {
        if (child && typeof child === "object") {
          child.parentNode = el;
          el.children.push(child);
        }
        return child;
      },
      prepend: (...items) => {
        for (const item of items) {
          if (item && typeof item === "object" && "tagName" in item) {
            const child = item as MockElement;
            child.parentNode = el;
            el.children.unshift(child);
          }
        }
      },
      append: (...items) => {
        for (const item of items) {
          if (item && typeof item === "object" && "tagName" in item) {
            const child = item as MockElement;
            child.parentNode = el;
            el.children.push(child);
          }
        }
      },
      remove: () => {},
      querySelector: (sel) => queryOne(sel),
      querySelectorAll: (sel) => queryAll(sel),
      closest: () => null,
      focus: () => {},
      blur: () => {},
      click: () => {
        const fns = listeners.get("click") ?? [];
        for (const fn of fns) {
          fn({ preventDefault: () => {}, stopPropagation: () => {}, target: el, currentTarget: el });
        }
      },
      reset: () => {},
      submit: () => {},
      scrollIntoView: () => {},
      getBoundingClientRect: () => ({
        top: 0,
        left: 0,
        width: 320,
        height: 48,
        right: 320,
        bottom: 48,
      }),
    };

    if (id) byId.set(id, el);
    allElements.push(el);
    return el;
  }

  function queryAll(selector: string): MockElement[] {
    const trimmed = selector.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("#")) {
      const found = byId.get(trimmed.slice(1));
      return found ? [found] : [];
    }
    const attrEq = trimmed.match(/^\[([a-zA-Z0-9_-]+)=["']?([^"'\]]+)["']?\]$/);
    if (attrEq) {
      const [, attr, val] = attrEq;
      return allElements.filter((el) => el.attributes[attr] === val);
    }
    const attrOnly = trimmed.match(/^\[([a-zA-Z0-9_-]+)\]$/);
    if (attrOnly) {
      const attr = attrOnly[1];
      return allElements.filter((el) =>
        Object.prototype.hasOwnProperty.call(el.attributes, attr)
      );
    }
    if (trimmed.startsWith(".")) {
      const cls = trimmed.slice(1);
      return allElements.filter((el) => el.classList.contains(cls));
    }
    if (/^[a-zA-Z0-9]+$/.test(trimmed)) {
      const upper = trimmed.toUpperCase();
      return allElements.filter((el) => el.tagName === upper);
    }
    // Complex selector fallback (e.g. `form button`, `.card input`)
    const idInside = trimmed.match(/#([A-Za-z0-9_-]+)/);
    if (idInside) {
      const found = byId.get(idInside[1]);
      return found ? [found] : [];
    }
    return [];
  }

  function queryOne(selector: string): MockElement | null {
    const matches = queryAll(selector);
    if (matches.length > 0) return matches[0];
    return null;
  }

  // Parse basic elements & attributes from HTML so real IDs and data-hl-* hooks exist during smoke run
  const tagRegex = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;
  for (const m of html.matchAll(tagRegex)) {
    const tag = m[1];
    const attrRaw = m[2] ?? "";
    const attrs: Record<string, string> = {};
    for (const am of attrRaw.matchAll(
      /([a-zA-Z0-9_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g
    )) {
      const key = am[1];
      const val = am[2] ?? am[3] ?? am[4] ?? "";
      attrs[key] = val;
    }
    makeElement(tag, attrs.id ?? "", attrs);
  }

  const bodyEl = makeElement("body");
  const headEl = makeElement("head");
  const docEl = makeElement("html");

  const memLocal = new Map<string, string>();
  const memSession = new Map<string, string>();

  function makeStorage(map: Map<string, string>) {
    return {
      getItem: (k: string) => (map.has(String(k)) ? map.get(String(k))! : null),
      setItem: (k: string, v: string) => {
        map.set(String(k), String(v));
      },
      removeItem: (k: string) => {
        map.delete(String(k));
      },
      clear: () => map.clear(),
      key: (i: number) => Array.from(map.keys())[i] ?? null,
      get length() {
        return map.size;
      },
    };
  }

  const capturedErrors: string[] = [];

  const mockDocument = {
    body: bodyEl,
    head: headEl,
    documentElement: docEl,
    readyState: "complete",
    title: "",
    getElementById: (id: string) => byId.get(id) ?? null,
    querySelector: (sel: string) => queryOne(sel),
    querySelectorAll: (sel: string) => queryAll(sel),
    getElementsByClassName: (cls: string) => queryAll(`.${cls}`),
    getElementsByTagName: (tag: string) => queryAll(tag),
    createElement: (tag: string) => makeElement(tag),
    createTextNode: (text: string) => ({ textContent: String(text) }),
    createDocumentFragment: () => makeElement("fragment"),
    addEventListener: (ev: string, fn: () => void) => {
      if (ev === "DOMContentLoaded" && typeof fn === "function") {
        domReadyCallbacks.push(fn);
      }
    },
    removeEventListener: () => {},
  };

  const sandbox: Record<string, unknown> = {
    console: {
      log: () => {},
      info: () => {},
      warn: () => {},
      error: (...args: unknown[]) => {
        const msg = args.map((a) => String(a)).join(" ");
        if (msg.includes("[Layer ") || msg.includes("ReferenceError") || msg.includes("SyntaxError")) {
          capturedErrors.push(msg.slice(0, 200));
        }
      },
    },
    document: mockDocument,
    localStorage: makeStorage(memLocal),
    sessionStorage: makeStorage(memSession),
    navigator: {
      userAgent: "HideawayQA/1.0",
      clipboard: { writeText: async () => {} },
    },
    location: { href: "https://hideawaylab.kr/apps/qa", pathname: "/apps/qa", search: "", hash: "" },
    history: { pushState: () => {}, replaceState: () => {} },
    alert: () => {},
    confirm: () => true,
    prompt: () => "",
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
      text: async () => "",
    }),
    URL: {
      createObjectURL: () => "blob:qa",
      revokeObjectURL: () => {},
    },
    Blob: class MockBlob {
      parts?: unknown[];
      opts?: unknown;
      constructor(parts?: unknown[], opts?: unknown) {
        this.parts = parts;
        this.opts = opts;
      }
    },
    speechSynthesis: {
      speak: () => {},
      cancel: () => {},
      getVoices: () => [],
    },
    SpeechSynthesisUtterance: class MockUtterance {
      text?: string;
      constructor(text?: string) {
        this.text = text;
      }
    },
    AudioContext: class MockAudioContext {},
    Event: class MockEvent {
      type: string;
      constructor(type: string) {
        this.type = type;
      }
    },
    CustomEvent: class MockCustomEvent {
      type: string;
      detail: unknown;
      constructor(type: string, init?: { detail?: unknown }) {
        this.type = type;
        this.detail = init?.detail;
      }
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    matchMedia: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    Intl,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Error,
    TypeError,
    RangeError,
    SyntaxError,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    btoa: (s: string) => Buffer.from(String(s), "utf8").toString("base64"),
    atob: (s: string) => Buffer.from(String(s), "base64").toString("utf8"),
  };

  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  return {
    sandbox,
    domReadyCallbacks,
    capturedErrors,
  };
}

function extractInlineScripts(cleanHtml: string): Array<{ label: string; code: string }> {
  const scripts: Array<{ label: string; code: string }> = [];
  let idx = 0;
  for (const m of cleanHtml.matchAll(
    /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi
  )) {
    const attrs = m[1] ?? "";
    const code = (m[2] ?? "").trim();
    if (!code) continue;
    // Skip JSON-LD or non-JS template scripts
    if (/type\s*=\s*["']application\/(ld\+)?json["']/i.test(attrs)) continue;
    const layerAttr = attrs.match(/data-hl-layer-js\s*=\s*["']([^"']+)["']/i);
    const label = layerAttr?.[1]
      ? `layer:${layerAttr[1]}`
      : /data-hl-core-js/i.test(attrs)
        ? "core-shell"
        : `script#${idx + 1}`;
    scripts.push({ label, code });
    idx += 1;
  }
  return scripts;
}

/**
 * Runs the 3-Stage Automated QA Verification Gate before saving/publishing a revision:
 * 1) Real V8 JS Syntax compilation check (every script / layer)
 * 2) Isolated virtual-DOM runtime smoke execution (catches boot crashes & ReferenceErrors)
 * 3) Actual change reflection & layer/feature preservation audit (blocks empty/fake revisions)
 */
export function runAppQaGate(params: {
  htmlCode: string;
  prompt: string;
  previousHtml?: string | null;
  blueprint?: AppLayerBlueprint | null;
  mergeResult?: LayerPatchMergeResult | null;
  attemptsUsed?: number;
}): AppQaReport {
  const cleanHtml = stripSandboxedShim(params.htmlCode);
  const syntaxErrors: string[] = [];
  const runtimeErrors: string[] = [];
  const reflectionErrors: string[] = [];
  const preservationWarnings: string[] = [];

  const lower = cleanHtml.toLowerCase();
  if (!lower.includes("<html") || !lower.includes("</html>")) {
    syntaxErrors.push("HTML 문서가 <html>...</html>로 완전하게 닫히지 않았습니다.");
  }

  const interactiveMatches = cleanHtml.match(
    /<(?:button|input|select|textarea|form)\b/gi
  );
  const interactiveElementCount = interactiveMatches?.length ?? 0;
  if (interactiveElementCount === 0) {
    reflectionErrors.push(
      "실제 사용자가 클릭·입력할 수 있는 인터랙티브 요소(button/input/form)가 없습니다."
    );
  }

  // Stage 1: Real V8 JavaScript Syntax Check
  const scripts = extractInlineScripts(cleanHtml);
  const compiledScripts: Array<{ label: string; script: vm.Script }> = [];

  if (params.blueprint) {
    for (const layer of params.blueprint.layers) {
      if (!layer.js.trim()) continue;
      try {
        new vm.Script(`(function(root, store, bus, api) {\n${layer.js}\n});`, {
          filename: `${layer.id}.js`,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        syntaxErrors.push(`레이어(${layer.id}) JS 문법 오류: ${msg}`);
      }
    }
  }

  for (const item of scripts) {
    try {
      const compiled = new vm.Script(item.code, {
        filename: `${item.label}.js`,
      });
      compiledScripts.push({ label: item.label, script: compiled });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      syntaxErrors.push(`스크립트(${item.label}) 문법 오류: ${msg}`);
    }
  }

  // Stage 2: Isolated Runtime Smoke Execution
  if (syntaxErrors.length === 0 && compiledScripts.length > 0) {
    const harness = createMockDomHarness(cleanHtml);
    const context = vm.createContext(harness.sandbox);

    for (const item of compiledScripts) {
      try {
        item.script.runInContext(context, { timeout: 1200 });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        runtimeErrors.push(`스크립트(${item.label}) 실행 오류: ${msg}`);
      }
    }

    for (const cb of harness.domReadyCallbacks) {
      try {
        cb();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        runtimeErrors.push(`초기화(DOMContentLoaded) 실행 오류: ${msg}`);
      }
    }

    for (const loggedErr of harness.capturedErrors) {
      if (!runtimeErrors.includes(loggedErr)) {
        runtimeErrors.push(loggedErr);
      }
    }
  }

  // Stage 3: Actual Change Reflection & Preservation Check
  if (params.previousHtml) {
    const cleanPrev = stripSandboxedShim(params.previousHtml);
    if (cleanPrev === cleanHtml) {
      reflectionErrors.push(
        "이전 버전과 코드가 100% 동일합니다. 요청한 수정 사항이 전혀 반영되지 않아 리비전을 올리지 않습니다."
      );
    }

    if (params.mergeResult) {
      const totalTouched =
        params.mergeResult.addedLayerIds.length +
        params.mergeResult.updatedLayerIds.length +
        params.mergeResult.removedLayerIds.length;
      if (totalTouched === 0 && cleanPrev === cleanHtml) {
        reflectionErrors.push(
          "수정되거나 추가된 기능 레이어가 0개입니다. 실제 변경을 반영해야 합니다."
        );
      }
    } else {
      const preservation = auditAppPreservation({
        prevHtml: cleanPrev,
        nextHtml: cleanHtml,
        prompt: params.prompt,
      });
      if (preservation.hasOmissionPlaceholders) {
        reflectionErrors.push(
          "새 코드에 '기존 코드 생략/동일' 형태의 미완성 주석이 포함되어 있습니다."
        );
      }
      if (!preservation.passed) {
        preservationWarnings.push(...preservation.reasons);
      }
    }
  }

  const passed =
    syntaxErrors.length === 0 &&
    runtimeErrors.length === 0 &&
    reflectionErrors.length === 0;

  return {
    passed,
    checkedAt: new Date().toISOString(),
    architecture: params.blueprint ? "layered" : "monolithic",
    scriptCount: scripts.length,
    syntaxErrors,
    runtimeErrors,
    reflectionErrors,
    preservationWarnings,
    interactiveElementCount,
    layerSummary: params.blueprint
      ? {
          totalLayers: params.blueprint.layers.length,
          addedLayerIds: params.mergeResult?.addedLayerIds ?? params.blueprint.layers.map((l) => l.id),
          updatedLayerIds: params.mergeResult?.updatedLayerIds ?? [],
          untouchedLayerIds: params.mergeResult?.untouchedLayerIds ?? [],
        }
      : undefined,
    attemptsUsed: params.attemptsUsed ?? 1,
  };
}
