import Link from "next/link";
import { Lock } from "lucide-react";
import { siteConfig } from "@/config/site";
import { GuestStartButton } from "./GuestStartButton";
import { NavbarQuickTabs } from "./NavbarQuickTabs";

export function BrandMark() {
  return (
    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-400/30 bg-emerald-500/10 text-emerald-300 shadow-[0_0_20px_rgba(16,185,129,0.15)]">
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path
          d="M4 5.5V18.5M20 5.5V18.5M4 12H13.5M13.5 12L17.5 8M13.5 12L17.5 16"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

export function Navbar() {
  return (
    <header className="sticky top-0 z-50 border-b border-white/8 bg-[#090a0c]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          className="group flex shrink-0 items-center gap-2.5 text-sm font-semibold tracking-tight text-white"
        >
          <BrandMark />
          <div className="flex flex-col leading-none">
            <span className="text-[15px] font-semibold tracking-tight text-white">
              {siteConfig.brand.nameEn}
            </span>
            <span className="mt-0.5 text-[11px] font-normal text-zinc-400">
              AI Apps &amp; Studio Hub
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          <GuestStartButton
            targetPath="/workspace?pipeline=app"
            label="게스트 체험"
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-60"
          />
          <Link
            href="/workspace"
            className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-100 transition hover:border-white/30 hover:bg-white/10"
          >
            <Lock className="h-3.5 w-3.5 text-zinc-300" />
            <span className="hidden sm:inline">CEO 워크스페이스</span>
            <span className="sm:hidden">CEO</span>
          </Link>
        </div>
      </div>

      {/* Persistent Quick-Navigation Tab Strip (PC & Mobile 1-Tap Access to All Apps & Pipelines) */}
      <NavbarQuickTabs />
    </header>
  );
}
