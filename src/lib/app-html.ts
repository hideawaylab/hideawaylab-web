export interface ParsedGeneratedHtml {
  appName: string | null;
  summary: string | null;
  features: string[];
  htmlCode: string;
}

export interface HtmlStructureFingerprint {
  charCount: number;
  domIds: string[];
  functionNames: string[];
  interactiveLabels: string[];
}

export interface PreservationAuditResult {
  passed: boolean;
  explicitRemovalRequested: boolean;
  hasOmissionPlaceholders: boolean;
  prevCharCount: number;
  nextCharCount: number;
  lengthRatio: number;
  retainedFunctionRatio: number;
  retainedIdRatio: number;
  missingFunctions: string[];
  missingIds: string[];
  missingLabels: string[];
  reasons: string[];
}

export const HL_STORAGE_MESSAGE_TYPE = "hl-storage-sync" as const;

export interface SandboxedStorageBridgeOptions {
  /** Stable per-project storage namespace (e.g. `hl_app_data:task-010`). */
  storageNamespace?: string;
  /** Pre-hydrated localStorage entries read from host browser before iframe boot. */
  initialLocalStorage?: Record<string, string>;
  /** Pre-hydrated sessionStorage entries read from host browser before iframe boot. */
  initialSessionStorage?: Record<string, string>;
}

export function getAppStorageNamespace(taskId: string): string {
  const cleanId = taskId.toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return `hl_app_data:${cleanId || "default"}`;
}

function serializeSafeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function buildSafeStorageShim(options?: SandboxedStorageBridgeOptions): string {
  const namespace = options?.storageNamespace ?? "";
  const initialLocal = options?.initialLocalStorage ?? {};
  const initialSession = options?.initialSessionStorage ?? {};

  const configJson = serializeSafeInlineJson({
    type: HL_STORAGE_MESSAGE_TYPE,
    namespace,
    localStorage: initialLocal,
    sessionStorage: initialSession,
  });

  return `<!-- HL_STORAGE_SHIM_START --><script>
(function () {
  var cfg = ${configJson};
  function canUseNative(kind) {
    try {
      var s = window[kind];
      var k = "__hl_test__";
      s.setItem(k, "1");
      s.removeItem(k);
      return s;
    } catch (e) {
      return null;
    }
  }
  function notifyHost(kind, op, key, value) {
    if (!cfg.namespace || !window.parent || window.parent === window) return;
    try {
      window.parent.postMessage({
        type: cfg.type,
        namespace: cfg.namespace,
        kind: kind,
        op: op,
        key: key,
        value: value
      }, "*");
    } catch (e) {}
  }
  var nativeLocal = canUseNative("localStorage");
  var nativeSession = canUseNative("sessionStorage");
  function makeSafeStore(kind, nativeStore, initialEntries) {
    var mem = Object.create(null);
    if (initialEntries && typeof initialEntries === "object") {
      var initKeys = Object.keys(initialEntries);
      for (var i = 0; i < initKeys.length; i++) {
        var ik = initKeys[i];
        if (typeof initialEntries[ik] === "string") {
          mem[ik] = initialEntries[ik];
        }
      }
    }
    var api = {
      getItem: function (key) {
        var k = String(key);
        if (nativeStore) {
          try { return nativeStore.getItem(k); } catch (e) {}
        }
        return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null;
      },
      setItem: function (key, val) {
        var k = String(key);
        var str = String(val);
        if (nativeStore) {
          try { nativeStore.setItem(k, str); return; } catch (e) {}
        }
        mem[k] = str;
        notifyHost(kind, "set", k, str);
      },
      removeItem: function (key) {
        var k = String(key);
        if (nativeStore) {
          try { nativeStore.removeItem(k); return; } catch (e) {}
        }
        if (Object.prototype.hasOwnProperty.call(mem, k)) {
          delete mem[k];
        }
        notifyHost(kind, "remove", k, null);
      },
      clear: function () {
        if (nativeStore) {
          try { nativeStore.clear(); return; } catch (e) {}
        }
        mem = Object.create(null);
        notifyHost(kind, "clear", null, null);
      },
      key: function (index) {
        if (nativeStore) {
          try { return nativeStore.key(index); } catch (e) {}
        }
        var keys = Object.keys(mem);
        return index >= 0 && index < keys.length ? keys[index] : null;
      }
    };
    Object.defineProperty(api, "length", {
      enumerable: false,
      get: function () {
        if (nativeStore) {
          try { return nativeStore.length; } catch (e) {}
        }
        return Object.keys(mem).length;
      }
    });
    if (typeof Proxy !== "function") {
      return api;
    }
    return new Proxy(api, {
      get: function (target, prop) {
        if (prop in target) {
          var v = target[prop];
          return typeof v === "function" ? v.bind(target) : v;
        }
        if (typeof prop === "string") {
          var got = target.getItem(prop);
          return got === null ? undefined : got;
        }
        return undefined;
      },
      set: function (target, prop, value) {
        if (typeof prop === "string" && !(prop in target)) {
          target.setItem(prop, value);
          return true;
        }
        return true;
      },
      deleteProperty: function (target, prop) {
        if (typeof prop === "string" && !(prop in target)) {
          target.removeItem(prop);
        }
        return true;
      },
      has: function (target, prop) {
        if (prop in target) return true;
        if (typeof prop === "string") {
          return target.getItem(prop) !== null;
        }
        return false;
      },
      ownKeys: function () {
        if (nativeStore) {
          try { return Object.keys(nativeStore); } catch (e) {}
        }
        return Object.keys(mem);
      },
      getOwnPropertyDescriptor: function (target, prop) {
        if (typeof prop === "string" && target.getItem(prop) !== null) {
          return { enumerable: true, configurable: true, value: target.getItem(prop) };
        }
        return Object.getOwnPropertyDescriptor(target, prop);
      }
    });
  }
  window.__hlLocalStorage = makeSafeStore("localStorage", nativeLocal, cfg.localStorage);
  window.__hlSessionStorage = makeSafeStore("sessionStorage", nativeSession, cfg.sessionStorage);
  if (!nativeLocal) {
    try {
      Object.defineProperty(window, "localStorage", {
        configurable: true,
        get: function () { return window.__hlLocalStorage; }
      });
    } catch (e) {}
  }
  if (!nativeSession) {
    try {
      Object.defineProperty(window, "sessionStorage", {
        configurable: true,
        get: function () { return window.__hlSessionStorage; }
      });
    } catch (e) {}
  }
})();
</script><!-- HL_STORAGE_SHIM_END -->`;
}

/**
 * Detects and repairs HTML that was accidentally saved as a raw JSON-escaped string
 * (containing literal `\n` and `\"` sequences instead of real newlines and quotes).
 */
export function repairCorruptedHtml(html: string): string {
  const trimmed = html.trim();
  if (!trimmed) return trimmed;

  const escapedNewlineCount = (trimmed.match(/\\n/g) ?? []).length;
  const escapedQuoteCount = (trimmed.match(/\\"/g) ?? []).length;

  // Heuristic: broken JSON-escaped HTML has many literal \n and \" right inside tags/markup.
  const looksJsonEscaped =
    escapedNewlineCount >= 5 &&
    (escapedQuoteCount >= 3 || /\\n\s*</.test(trimmed));

  if (!looksJsonEscaped) {
    return trimmed;
  }

  // Strip trailing broken JSON suffix like `"}` if present after </html> or end of string.
  let fixed = trimmed
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");

  const closeIdx = fixed.search(/<\/html>/i);
  if (closeIdx >= 0) {
    fixed = fixed.slice(0, closeIdx + "</html>".length).trim();
  } else {
    fixed = fixed.replace(/"\s*\}\s*$/, "").trim();
  }

  return fixed;
}

export function isBrokenOrTruncatedHtml(html: string): boolean {
  const repaired = repairCorruptedHtml(html);
  const lower = repaired.toLowerCase();
  return !lower.includes("<html") || !lower.includes("</html>");
}

export function parseFeatureList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const items: string[] = [];
  for (const part of raw.split(/[|\n,;]+/)) {
    const cleaned = part
      .replace(/^[-*•\d.)\s]+/, "")
      .trim()
      .slice(0, 80);
    if (cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      items.push(cleaned);
    }
  }
  return items.slice(0, 40);
}

export function mergeFeatureLists(
  existing: string[],
  incoming: string[]
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const item of [...existing, ...incoming]) {
    const cleaned = item.trim().slice(0, 80);
    if (cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(cleaned);
    }
  }
  return merged.slice(0, 50);
}

/**
 * Extracts raw HTML from LLM output (supports optional APP_NAME/APP_SUMMARY/APP_FEATURES comments
 * and strips markdown code fences or accidental JSON string escaping).
 */
export function extractGeneratedHtml(rawOutput: string): ParsedGeneratedHtml {
  let text = repairCorruptedHtml(rawOutput.trim());

  // Strip surrounding markdown code fences if present.
  const fenced = text.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1] && fenced[1].toLowerCase().includes("<html")) {
    text = fenced[1].trim();
  }

  const nameMatch = rawOutput.match(/<!--\s*APP_NAME\s*:\s*([^-\n>]+?)\s*-->/i);
  const summaryMatch = rawOutput.match(
    /<!--\s*APP_SUMMARY\s*:\s*([\s\S]*?)\s*-->/i
  );
  const featuresMatch = rawOutput.match(
    /<!--\s*APP_FEATURES\s*:\s*([\s\S]*?)\s*-->/i
  );

  const doctypeIdx = text.search(/<!doctype\s+html>/i);
  const htmlTagIdx = text.search(/<html[\s>]/i);
  const startIdx = doctypeIdx >= 0 ? doctypeIdx : htmlTagIdx;

  let htmlCode = startIdx >= 0 ? text.slice(startIdx).trim() : "";

  const closeHtmlIdx = htmlCode.search(/<\/html>/i);
  if (closeHtmlIdx >= 0) {
    htmlCode = htmlCode.slice(0, closeHtmlIdx + "</html>".length).trim();
  }

  return {
    appName: nameMatch?.[1]?.trim() || null,
    summary: summaryMatch?.[1]?.trim() || null,
    features: parseFeatureList(featuresMatch?.[1]),
    htmlCode: repairCorruptedHtml(htmlCode),
  };
}

/**
 * Removes our injected opaque-origin storage shim before feeding previous HTML back to an LLM
 * so the model sees clean idiomatic source without redundant boilerplate.
 */
export function stripSandboxedShim(html: string): string {
  let cleaned = repairCorruptedHtml(html);
  cleaned = cleaned.replace(
    /<!--\s*HL_STORAGE_SHIM_START\s*-->[\s\S]*?<!--\s*HL_STORAGE_SHIM_END\s*-->\s*/gi,
    ""
  );
  cleaned = cleaned.replace(
    /<script>\s*\(function\s*\(\)\s*\{[\s\S]*?window\.__hlLocalStorage[\s\S]*?<\/script>\s*/gi,
    ""
  );
  cleaned = cleaned
    .replace(/\bwindow\.__hlLocalStorage\b/g, "localStorage")
    .replace(/\bwindow\.__hlSessionStorage\b/g, "sessionStorage");
  return cleaned.trim();
}

export function extractHtmlStructureFingerprint(
  html: string
): HtmlStructureFingerprint {
  const clean = stripSandboxedShim(html);

  const idSet = new Set<string>();
  for (const match of clean.matchAll(/\bid\s*=\s*["']([A-Za-z0-9_-]{2,60})["']/g)) {
    const id = match[1];
    if (!id.startsWith("__hl")) {
      idSet.add(id);
    }
  }

  const fnSet = new Set<string>();
  const scriptBlocks = Array.from(
    clean.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)
  );
  for (const block of scriptBlocks) {
    const body = block[1] ?? "";
    for (const m of body.matchAll(
      /\b(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]{1,50})\s*\(/g
    )) {
      fnSet.add(m[1]);
    }
    for (const m of body.matchAll(
      /\b(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]{1,50})\s*=\s*(?:async\s*)?(?:\([^)]*\)\s*=>|function\s*\()/g
    )) {
      fnSet.add(m[1]);
    }
    for (const m of body.matchAll(
      /\bwindow\.([A-Za-z_$][A-Za-z0-9_$]{1,50})\s*=\s*(?:async\s*)?(?:\(|function)/g
    )) {
      if (!m[1].startsWith("__hl")) {
        fnSet.add(m[1]);
      }
    }
  }

  const labelSet = new Set<string>();
  for (const m of clean.matchAll(/<(?:button|a)\b[^>]*>([\s\S]*?)<\/(?:button|a)>/gi)) {
    const label = (m[1] ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (label.length >= 2 && label.length <= 36) {
      labelSet.add(label);
    }
  }

  return {
    charCount: clean.length,
    domIds: Array.from(idSet),
    functionNames: Array.from(fnSet),
    interactiveLabels: Array.from(labelSet),
  };
}

const EXPLICIT_REMOVAL_PATTERN =
  /(삭제|제거|없애|빼줘|빼고|지워|초기화|단순화|간소화|줄여|비워|remove|delete|drop|strip|reset|simplify)/i;

const OMISSION_PLACEHOLDER_PATTERNS: RegExp[] = [
  /\/\/[^\n]*(?:기존\s*코드|이전\s*코드|나머지\s*코드|이하\s*생략|생략됨|동일하게\s*유지|existing\s+code|rest\s+of\s+(?:the\s+)?code|same\s+as\s+before|omitted\s+for\s+brevity)/i,
  /<!--[^>]*(?:기존\s*코드|이전\s*코드|나머지|이하\s*생략|생략됨|existing\s+code|same\s+as\s+before|omitted)[^>]*-->/i,
  /\/\*[\s\S]{0,80}(?:기존\s*코드|이하\s*생략|생략됨|rest\s+of\s+code|same\s+as\s+before)[\s\S]{0,80}\*\//i,
];

/**
 * Compares previous vs newly generated HTML to catch accidental feature/code loss or lazy
 * placeholder omissions during incremental updates.
 */
export function auditAppPreservation(params: {
  prevHtml: string;
  nextHtml: string;
  prompt: string;
}): PreservationAuditResult {
  const prevFp = extractHtmlStructureFingerprint(params.prevHtml);
  const nextFp = extractHtmlStructureFingerprint(params.nextHtml);
  const cleanNext = stripSandboxedShim(params.nextHtml);

  const explicitRemovalRequested = EXPLICIT_REMOVAL_PATTERN.test(params.prompt);
  const hasOmissionPlaceholders = OMISSION_PLACEHOLDER_PATTERNS.some((re) =>
    re.test(cleanNext)
  );

  const nextIdSet = new Set(nextFp.domIds);
  const nextFnSet = new Set(nextFp.functionNames);
  const nextLabelSet = new Set(nextFp.interactiveLabels);

  const missingIds = prevFp.domIds.filter((id) => !nextIdSet.has(id));
  const missingFunctions = prevFp.functionNames.filter(
    (fn) => !nextFnSet.has(fn)
  );
  const missingLabels = prevFp.interactiveLabels.filter(
    (lbl) => !nextLabelSet.has(lbl)
  );

  const lengthRatio =
    prevFp.charCount > 0 ? nextFp.charCount / prevFp.charCount : 1;
  const retainedFunctionRatio =
    prevFp.functionNames.length > 0
      ? (prevFp.functionNames.length - missingFunctions.length) /
        prevFp.functionNames.length
      : 1;
  const retainedIdRatio =
    prevFp.domIds.length > 0
      ? (prevFp.domIds.length - missingIds.length) / prevFp.domIds.length
      : 1;

  const reasons: string[] = [];

  if (hasOmissionPlaceholders) {
    reasons.push(
      "새 코드 안에 '기존 코드 생략/동일' 형태의 미완성 생략 주석이 포함되어 있습니다."
    );
  }

  if (!explicitRemovalRequested) {
    if (prevFp.charCount >= 1800 && lengthRatio < 0.72) {
      reasons.push(
        `전체 코드 분량이 이전 버전 대비 ${Math.round(lengthRatio * 100)}% 수준으로 급감했습니다 (${prevFp.charCount.toLocaleString()}자 → ${nextFp.charCount.toLocaleString()}자).`
      );
    }
    if (prevFp.functionNames.length >= 4 && retainedFunctionRatio < 0.65) {
      reasons.push(
        `기존 JavaScript 함수 ${prevFp.functionNames.length}개 중 ${missingFunctions.length}개가 누락되었습니다 (${missingFunctions.slice(0, 8).join(", ")}).`
      );
    }
    if (prevFp.domIds.length >= 4 && retainedIdRatio < 0.6) {
      reasons.push(
        `기존 UI 요소 ID ${prevFp.domIds.length}개 중 ${missingIds.length}개가 누락되었습니다 (${missingIds.slice(0, 8).join(", ")}).`
      );
    }
  }

  return {
    passed: reasons.length === 0,
    explicitRemovalRequested,
    hasOmissionPlaceholders,
    prevCharCount: prevFp.charCount,
    nextCharCount: nextFp.charCount,
    lengthRatio,
    retainedFunctionRatio,
    retainedIdRatio,
    missingFunctions,
    missingIds,
    missingLabels,
    reasons,
  };
}

function rewriteStorageIdentifiers(code: string): string {
  return code
    .replace(
      /\b(?:window|globalThis|self)\.localStorage\b/g,
      "window.__hlLocalStorage"
    )
    .replace(/\blocalStorage\b/g, "window.__hlLocalStorage")
    .replace(
      /\b(?:window|globalThis|self)\.sessionStorage\b/g,
      "window.__hlSessionStorage"
    )
    .replace(/\bsessionStorage\b/g, "window.__hlSessionStorage");
}

/**
 * Ensures generated HTML runs cleanly inside an opaque-origin sandboxed iframe
 * (without `allow-same-origin`) while persisting `localStorage`/`sessionStorage`
 * through a pre-hydrated + postMessage host storage bridge.
 * Always strips any older baked-in shim first so previously generated apps inherit
 * persistent storage automatically without needing regeneration.
 */
export function prepareSandboxedAppHtml(
  rawHtml: string,
  options?: SandboxedStorageBridgeOptions
): string {
  let html = stripSandboxedShim(rawHtml);

  html = html.replace(
    /(<script(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (_full, openTag: string, body: string, closeTag: string) =>
      `${openTag}${rewriteStorageIdentifiers(body)}${closeTag}`
  );

  // Also rewrite inline event handlers like onclick="localStorage.clear()"
  html = html.replace(
    /(\bon[a-z]+\s*=\s*")([^"]*\b(?:localStorage|sessionStorage)\b[^"]*)(")/gi,
    (_full, prefix: string, expr: string, suffix: string) =>
      `${prefix}${rewriteStorageIdentifiers(expr)}${suffix}`
  );
  html = html.replace(
    /(\bon[a-z]+\s*=\s*')([^']*\b(?:localStorage|sessionStorage)\b[^']*)(')/gi,
    (_full, prefix: string, expr: string, suffix: string) =>
      `${prefix}${rewriteStorageIdentifiers(expr)}${suffix}`
  );

  const shim = buildSafeStorageShim(options);

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (match) => `${match}\n${shim}`);
  } else if (/<html[^>]*>/i.test(html)) {
    html = html.replace(
      /<html[^>]*>/i,
      (match) => `${match}\n<head>${shim}</head>`
    );
  } else {
    html = `${shim}\n${html}`;
  }

  return html;
}
