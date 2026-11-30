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

const SAFE_STORAGE_SHIM = `<script>
(function () {
  var mem = Object.create(null);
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
  var nativeLocal = canUseNative("localStorage");
  var nativeSession = canUseNative("sessionStorage");
  function makeSafeStore(nativeStore) {
    return {
      getItem: function (key) {
        if (nativeStore) {
          try { return nativeStore.getItem(key); } catch (e) {}
        }
        return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null;
      },
      setItem: function (key, val) {
        var str = String(val);
        if (nativeStore) {
          try { nativeStore.setItem(key, str); return; } catch (e) {}
        }
        mem[key] = str;
      },
      removeItem: function (key) {
        if (nativeStore) {
          try { nativeStore.removeItem(key); return; } catch (e) {}
        }
        delete mem[key];
      },
      clear: function () {
        if (nativeStore) {
          try { nativeStore.clear(); return; } catch (e) {}
        }
        mem = Object.create(null);
      }
    };
  }
  window.__hlLocalStorage = makeSafeStore(nativeLocal);
  window.__hlSessionStorage = makeSafeStore(nativeSession);
})();
</script>`;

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

/**
 * Ensures generated HTML runs cleanly inside an opaque-origin sandboxed iframe
 * (without `allow-same-origin`) by rewriting bare `localStorage`/`sessionStorage`
 * accesses inside `<script>` blocks to our safe fallback shim.
 */
export function prepareSandboxedAppHtml(rawHtml: string): string {
  let html = repairCorruptedHtml(rawHtml);

  // Avoid double-injecting if already prepared.
  if (html.includes("window.__hlLocalStorage")) {
    return html;
  }

  html = html.replace(
    /(<script(?![^>]*\bsrc=)[^>]*>)([\s\S]*?)(<\/script>)/gi,
    (_full, openTag: string, body: string, closeTag: string) => {
      const safeBody = body
        .replace(/\bwindow\.localStorage\b/g, "window.__hlLocalStorage")
        .replace(/\blocalStorage\b/g, "window.__hlLocalStorage")
        .replace(/\bwindow\.sessionStorage\b/g, "window.__hlSessionStorage")
        .replace(/\bsessionStorage\b/g, "window.__hlSessionStorage");
      return `${openTag}${safeBody}${closeTag}`;
    }
  );

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (match) => `${match}\n${SAFE_STORAGE_SHIM}`);
  } else if (/<html[^>]*>/i.test(html)) {
    html = html.replace(
      /<html[^>]*>/i,
      (match) => `${match}\n<head>${SAFE_STORAGE_SHIM}</head>`
    );
  } else {
    html = `${SAFE_STORAGE_SHIM}\n${html}`;
  }

  return html;
}
