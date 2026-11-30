export interface ParsedGeneratedHtml {
  appName: string | null;
  summary: string | null;
  htmlCode: string;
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

/**
 * Extracts raw HTML from LLM output (supports optional APP_NAME/APP_SUMMARY comments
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
    htmlCode: repairCorruptedHtml(htmlCode),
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
