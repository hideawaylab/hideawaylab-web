"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";

interface GuestStartButtonProps {
  targetPath?: string;
  label?: string;
  className?: string;
  showIcon?: boolean;
}

export function GuestStartButton({
  targetPath = "/workspace?pipeline=app",
  label = "게스트로 무료 체험",
  className = "inline-flex items-center justify-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-4 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-60",
  showIcon = true,
}: GuestStartButtonProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function handleStartGuest() {
    if (loading) return;
    setLoading(true);
    try {
      await fetch("/api/workspace/guest", { method: "POST" });
      router.push(targetPath);
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleStartGuest()}
      disabled={loading}
      className={className}
    >
      {loading ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : showIcon ? (
        <Sparkles className="h-3.5 w-3.5" />
      ) : null}
      <span>{loading ? "게스트 세션 여는 중..." : label}</span>
    </button>
  );
}
