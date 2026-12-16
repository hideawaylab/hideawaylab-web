"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
    group: "core",
    match: (p: string) => p === "/",
    icon: Home,
    activeClass: "border-white/30 bg-white/12 text-white",
    idleClass: "text-zinc-400 hover:text-white",
  },
  {
    href: "/passport",
    label: "여권사진 AI",
    badge: "APP",
    group: "app",
    match: (p: string) => p.startsWith("/passport"),
    icon: Camera,
    activeClass: "border-cyan-400/50 bg-cyan-500/18 text-cyan-200",
    idleClass: "text-cyan-300/85 hover:bg-cyan-500/10 hover:text-cyan-200",
  },
  {
    href: "/stepcook",
    label: "스텝쿡 레시피",
    badge: "APP",
    group: "app",
    match: (p: string) => p.startsWith("/stepcook"),
    icon: ChefHat,
    activeClass: "border-emerald-400/50 bg-emerald-500/18 text-emerald-200",
    idleClass: "text-emerald-300/85 hover:bg-emerald-500/10 hover:text-emerald-200",
  },
  {
    href: "/workspace?pipeline=app",
    label: "앱 개발 스튜디오",
    group: "pipeline",
    match: (p: string) => p.startsWith("/workspace"),
    icon: Rocket,
    activeClass: "border-emerald-400/40 bg-emerald-500/12 text-emerald-200",
    idleClass: "text-zinc-300 hover:bg-white/6 hover:text-emerald-200",
  },
  {
    href: "/workspace?pipeline=youtube",
    label: "유튜브 제작",
    group: "pipeline",
    match: () => false,
    icon: Clapperboard,
    activeClass: "border-rose-400/40 bg-rose-500/15 text-rose-200",
    idleClass: "text-zinc-300 hover:bg-rose-500/10 hover:text-rose-200",
  },
  {
    href: "/history",
    label: "히스토리",
    group: "core",
    match: (p: string) => p.startsWith("/history"),
    icon: History,
    activeClass: "border-sky-400/40 bg-sky-500/15 text-sky-200",
    idleClass: "text-zinc-400 hover:bg-white/6 hover:text-sky-200",
  },
] as const;

export function NavbarQuickTabs() {
  const pathname = usePathname() || "/";

  return (
    <div className="border-t border-white/8 bg-[#0b0d11]/90">
      <div className="mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto px-4 py-2 sm:px-6">
        {QUICK_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = tab.match(pathname);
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
