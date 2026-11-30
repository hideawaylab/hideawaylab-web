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
 * Extracts raw HTML from LLM output (supports optional APP_NAME/APP_SUMMARY comments
 * and strips markdown code fences or accidental JSON string escaping).
 */
export function extractGeneratedHtml(rawOutput: string): ParsedGeneratedHtml {
  let text = rawOutput.trim();

  // Strip surrounding markdown code fences if present.
  const fenced = text.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1] && fenced[1].toLowerCase().includes("<html")) {
    text = fenced[1].trim();
  }

  // Extract optional metadata comments placed before or inside the document.
  const nameMatch = rawOutput.match(/<!--\s*APP_NAME\s*:\s*([^-\n>]+?)\s*-->/i);
  const summaryMatch = rawOutput.match(
    /<!--\s*APP_SUMMARY\s*:\s*([\s\S]*?)\s*-->/i
  );

  // Locate the HTML document start.
  const doctypeIdx = text.search(/<!doctype\s+html>/i);
  const htmlTagIdx = text.search(/<html[\s>]/i);
  const startIdx = doctypeIdx >= 0 ? doctypeIdx : htmlTagIdx;

  let htmlCode = startIdx >= 0 ? text.slice(startIdx).trim() : "";

  // Trim anything after closing </html>
  const closeHtmlIdx = htmlCode.search(/<\/html>/i);
  if (closeHtmlIdx >= 0) {
    htmlCode = htmlCode.slice(0, closeHtmlIdx + "</html>".length).trim();
  }

  return {
    appName: nameMatch?.[1]?.trim() || null,
    summary: summaryMatch?.[1]?.trim() || null,
    htmlCode,
  };
}

/**
 * Ensures generated HTML runs cleanly inside an opaque-origin sandboxed iframe
 * (without `allow-same-origin`) by rewriting bare `localStorage`/`sessionStorage`
 * accesses inside `<script>` blocks to our safe fallback shim.
 */
export function prepareSandboxedAppHtml(rawHtml: string): string {
  let html = rawHtml.trim();

  // Rewrite localStorage / sessionStorage inside <script> blocks so sandboxed iframes never throw SecurityError.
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

  // Inject the safe storage shim right after <head> (or at the top of <html>).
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
