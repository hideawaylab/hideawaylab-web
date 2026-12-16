"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  Camera,
  ChefHat,
  Clapperboard,
  History,
  Home,
  Rocket,
} from "lucide-react";

const QUICK_TABS = [
  {
    href: "/",
    label: "홈 허브",
    match: (p: string, _pipeline: string | null) => p === "/",
    icon: Home,
    activeClass: "border-white/30 bg-white/12 text-white",
    idleClass: "text-zinc-400 hover:text-white",
  },
  {
    href: "/passport",
    label: "여권사진 AI",
    badge: "APP",
    match: (p: string) => p.startsWith("/passport"),
    icon: Camera,
    activeClass: "border-cyan-400/50 bg-cyan-500/18 text-cyan-200",
    idleClass: "text-cyan-300/85 hover:bg-cyan-500/10 hover:text-cyan-200",
  },
  {
    href: "/stepcook",
    label: "스텝쿡 레시피",
    badge: "APP",
    match: (p: string) => p.startsWith("/stepcook"),
    icon: ChefHat,
    activeClass: "border-emerald-400/50 bg-emerald-500/18 text-emerald-200",
    idleClass: "text-emerald-300/85 hover:bg-emerald-500/10 hover:text-emerald-200",
  },
  {
    href: "/workspace?pipeline=app",
    label: "앱 개발 스튜디오",
    match: (p: string, pipeline: string | null) =>
      p.startsWith("/workspace") && pipeline !== "youtube",
    icon: Rocket,
    activeClass: "border-emerald-400/45 bg-emerald-500/15 text-emerald-200",
    idleClass: "text-zinc-300 hover:bg-white/6 hover:text-emerald-200",
  },
  {
    href: "/workspace?pipeline=youtube",
    label: "유튜브 제작",
    match: (p: string, pipeline: string | null) =>
      p.startsWith("/workspace") && pipeline === "youtube",
    icon: Clapperboard,
    activeClass: "border-rose-400/45 bg-rose-500/18 text-rose-200",
    idleClass: "text-zinc-300 hover:bg-rose-500/10 hover:text-rose-200",
  },
  {
    href: "/history",
    label: "히스토리",
    match: (p: string) => p.startsWith("/history"),
    icon: History,
    activeClass: "border-sky-400/40 bg-sky-500/15 text-sky-200",
    idleClass: "text-zinc-400 hover:bg-white/6 hover:text-sky-200",
  },
] as const;

function NavbarQuickTabsInner() {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const pipeline = searchParams?.get("pipeline") ?? null;

  return (
    <div className="border-t border-white/8 bg-[#0b0d11]/90">
      <div className="mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto px-4 py-2 sm:px-6">
        {QUICK_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = tab.match(pathname, pipeline);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                active
                  ? tab.activeClass
                  : `border-transparent ${tab.idleClass}`
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              {"badge" in tab && tab.badge && (
                <span className="rounded bg-white/12 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-white/90">
                  {tab.badge}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export function NavbarQuickTabs() {
  return (
    <Suspense
      fallback={
        <div className="h-[46px] border-t border-white/8 bg-[#0b0d11]/90" />
      }
    >
      <NavbarQuickTabsInner />
    </Suspense>
  );
}
