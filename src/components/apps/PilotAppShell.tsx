"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Download, Share, X } from "lucide-react";
import { SandboxedAppFrame } from "./SandboxedAppFrame";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface PilotAppShellProps {
  taskId: string;
  brandName: string;
  appName: string;
  versionLabel: string;
  htmlCode: string;
}

export function PilotAppShell({
  taskId,
  brandName,
  appName,
  versionLabel,
  htmlCode,
}: PilotAppShellProps) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [installedJustNow, setInstalledJustNow] = useState(false);

  useEffect(() => {
    // Register lightweight service worker so Chrome/Android/Edge treat this app as installable PWA.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Non-blocking: app still runs normally even if SW registration is unavailable.
      });
    }

    const standaloneMatch =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean(
        (window.navigator as Navigator & { standalone?: boolean }).standalone
      );
    setIsStandalone(standaloneMatch);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIos(/iphone|ipad|ipod/.test(ua));

    function onBeforeInstallPrompt(e: Event) {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    }

    function onAppInstalled() {
      setDeferredPrompt(null);
      setInstalledJustNow(true);
    }

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  async function handleInstallClick() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstalledJustNow(true);
      }
      setDeferredPrompt(null);
      return;
    }

    if (isIos) {
      setShowIosGuide(true);
    }
  }

  return (
    <div className="flex h-screen flex-col bg-[#090a0c] text-zinc-100">
      {/* Hide top chrome when launched as an installed standalone PWA on phone/desktop */}
      {!isStandalone && (
        <header className="relative flex h-12 shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[#0d0f14] px-4 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href="/"
              className="shrink-0 font-semibold text-emerald-300 hover:text-emerald-200"
            >
              {brandName}
            </Link>
            <span className="text-zinc-600">/</span>
            <span className="truncate font-medium text-white">{appName}</span>
            <span className="hidden rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300 sm:inline">
              {versionLabel}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {installedJustNow ? (
              <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200">
                <Check className="h-3.5 w-3.5" />
                <span>설치됨</span>
              </span>
            ) : deferredPrompt ? (
              <button
                type="button"
                onClick={() => void handleInstallClick()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-semibold text-zinc-950 transition hover:bg-emerald-400"
              >
                <Download className="h-3.5 w-3.5" />
                <span>앱 설치</span>
              </button>
            ) : isIos ? (
              <button
                type="button"
                onClick={() => setShowIosGuide((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-200"
              >
                <Share className="h-3 w-3" />
                <span>홈 화면에 설치</span>
              </button>
            ) : null}

            <Link
              href="/"
              className="hidden text-[11px] text-zinc-400 hover:text-white sm:inline"
            >
              hideawaylab.kr →
            </Link>
          </div>
        </header>
      )}

      {/* iOS Safari Add-to-Home-Screen Helper Banner */}
      {showIosGuide && !isStandalone && (
        <div className="flex items-center justify-between gap-3 border-b border-emerald-400/25 bg-emerald-950/70 px-4 py-2.5 text-xs text-emerald-100">
          <p className="leading-relaxed">
            <strong>아이폰 설치 방법:</strong> 사파리 하단의{" "}
            <strong>공유(↑) 버튼</strong>을 누른 뒤{" "}
            <strong>&ldquo;홈 화면에 추가&rdquo;</strong>를 선택하면 전체 화면
            앱으로 설치됩니다.
          </p>
          <button
            type="button"
            onClick={() => setShowIosGuide(false)}
            className="shrink-0 rounded p-1 text-emerald-300 hover:bg-white/10"
            aria-label="안내 닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Isolated sandbox (no allow-same-origin) with persistent host localStorage bridge */}
      <SandboxedAppFrame
        taskId={taskId}
        title={appName}
        rawHtml={htmlCode}
        className="h-full w-full flex-1 border-0 bg-white"
      />
    </div>
  );
}
