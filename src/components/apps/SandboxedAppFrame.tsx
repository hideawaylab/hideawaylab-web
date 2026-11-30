"use client";

import { useEffect, useRef, useState } from "react";
import {
  getAppStorageNamespace,
  HL_STORAGE_MESSAGE_TYPE,
  prepareSandboxedAppHtml,
} from "@/lib/app-html";

const MAX_APP_STORAGE_CHARS = 3_500_000;

interface StorageSyncMessage {
  type?: unknown;
  namespace?: unknown;
  kind?: unknown;
  op?: unknown;
  key?: unknown;
  value?: unknown;
}

function readStoredMap(
  storage: Storage,
  namespace: string
): Record<string, string> {
  try {
    const raw = storage.getItem(namespace);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const entries: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string") {
        entries[k] = v;
      }
    }
    return entries;
  } catch {
    return {};
  }
}

function writeStoredMap(
  storage: Storage,
  namespace: string,
  map: Record<string, string>
): void {
  try {
    const serialized = JSON.stringify(map);
    if (serialized.length > MAX_APP_STORAGE_CHARS) {
      console.warn(
        `[Hideaway Storage Bridge] Skipped write for ${namespace}: exceeded ${MAX_APP_STORAGE_CHARS} chars.`
      );
      return;
    }
    storage.setItem(namespace, serialized);
  } catch (err) {
    console.warn(
      `[Hideaway Storage Bridge] Failed to persist ${namespace}:`,
      err
    );
  }
}

interface SandboxedAppFrameProps {
  /** Project ID (e.g. TASK-010) used to keep user data stable across app version upgrades. */
  taskId: string;
  rawHtml: string;
  title: string;
  className?: string;
}

/**
 * Renders an AI-generated web app inside a strictly sandboxed iframe (no `allow-same-origin`)
 * while transparently persisting its `localStorage` and `sessionStorage` data in the user's
 * browser under a per-project namespace (`hl_app_data:<taskId>`).
 */
export function SandboxedAppFrame({
  taskId,
  rawHtml,
  title,
  className,
}: SandboxedAppFrameProps) {
  const storageNamespace = getAppStorageNamespace(taskId);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const localMirrorRef = useRef<Record<string, string>>({});
  const sessionMirrorRef = useRef<Record<string, string>>({});
  const [hydratedSrcDoc, setHydratedSrcDoc] = useState<string | null>(null);

  useEffect(() => {
    const initialLocal = readStoredMap(window.localStorage, storageNamespace);
    const initialSession = readStoredMap(
      window.sessionStorage,
      storageNamespace
    );
    localMirrorRef.current = { ...initialLocal };
    sessionMirrorRef.current = { ...initialSession };

    const prepared = prepareSandboxedAppHtml(rawHtml, {
      storageNamespace,
      initialLocalStorage: initialLocal,
      initialSessionStorage: initialSession,
    });
    setHydratedSrcDoc(prepared);
  }, [rawHtml, storageNamespace]);

  useEffect(() => {
    function handleStorageMessage(event: MessageEvent) {
      if (
        !iframeRef.current ||
        event.source !== iframeRef.current.contentWindow
      ) {
        return;
      }

      const data = event.data as StorageSyncMessage | null;
      if (
        !data ||
        typeof data !== "object" ||
        data.type !== HL_STORAGE_MESSAGE_TYPE ||
        data.namespace !== storageNamespace
      ) {
        return;
      }

      const isLocal = data.kind === "localStorage";
      const isSession = data.kind === "sessionStorage";
      if (!isLocal && !isSession) {
        return;
      }

      const mirror = isLocal
        ? localMirrorRef.current
        : sessionMirrorRef.current;
      const targetStorage = isLocal
        ? window.localStorage
        : window.sessionStorage;

      if (data.op === "set" && typeof data.key === "string") {
        mirror[data.key] = typeof data.value === "string" ? data.value : String(data.value ?? "");
        writeStoredMap(targetStorage, storageNamespace, mirror);
      } else if (data.op === "remove" && typeof data.key === "string") {
        delete mirror[data.key];
        writeStoredMap(targetStorage, storageNamespace, mirror);
      } else if (data.op === "clear") {
        if (isLocal) {
          localMirrorRef.current = {};
          writeStoredMap(targetStorage, storageNamespace, localMirrorRef.current);
        } else {
          sessionMirrorRef.current = {};
          writeStoredMap(
            targetStorage,
            storageNamespace,
            sessionMirrorRef.current
          );
        }
      }
    }

    window.addEventListener("message", handleStorageMessage);
    return () => {
      window.removeEventListener("message", handleStorageMessage);
    };
  }, [storageNamespace]);

  if (hydratedSrcDoc === null) {
    return (
      <div
        className={`flex items-center justify-center bg-[#0d1015] text-xs text-zinc-400 ${className ?? "h-full w-full flex-1"}`}
      >
        저장된 앱 데이터를 불러오는 중...
      </div>
    );
  }

  return (
    <iframe
      ref={iframeRef}
      title={title}
      srcDoc={hydratedSrcDoc}
      sandbox="allow-scripts allow-forms allow-downloads allow-popups"
      className={className ?? "h-full w-full flex-1 border-0 bg-white"}
    />
  );
}
