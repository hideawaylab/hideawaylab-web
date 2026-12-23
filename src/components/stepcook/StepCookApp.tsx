"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ChefHat,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  Flame,
  Globe,
  Link2,
  Loader2,
  LogOut,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Share2,
  Smartphone,
  Sparkles,
  Star,
  StickyNote,
  Sun,
  Timer,
  Trash2,
  UserCheck,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  RECIPE_SITE_HUB,
  STEPCOOK_CATEGORIES,
  formatTimerSeconds,
  scaleIngredientAmount,
  type StepCookAccountState,
  type StepCookCategory,
  type StepCookRecipe,
  type StepCookRecipeInput,
} from "@/lib/stepcook-types";

interface StepCookAppProps {
  initialRecipes: StepCookRecipe[];
  initialAccount: StepCookAccountState;
  initialSharedRecipe: StepCookRecipe | null;
  needsClientCookieInit: boolean;
  geminiReady: boolean;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const QUICK_SEARCH_CHIPS = [
  "돼지고기 김치찌개",
  "스팸 마요 덮밥",
  "원팬 토마토 파스타",
  "부드러운 계란찜",
  "초간단 제육볶음",
  "간장 버터 계란밥",
] as const;

function playTimerDoneBeep() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [880, 1046.5, 1318.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.18;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  } catch {
    // Audio playback blocked by browser policy
  }
  try {
    navigator.vibrate?.([250, 120, 250, 120, 350]);
  } catch {
    // Vibration not supported
  }
}

export function StepCookApp({
  initialRecipes,
  initialAccount,
  initialSharedRecipe,
  needsClientCookieInit,
  geminiReady,
}: StepCookAppProps) {
  const [recipes, setRecipes] = useState<StepCookRecipe[]>(initialRecipes);
  const [account, setAccount] = useState<StepCookAccountState>(initialAccount);
  const [sharedRecipe, setSharedRecipe] = useState<StepCookRecipe | null>(
    initialSharedRecipe
  );

  // Main 3 Tabs matching StepCook workflow
  const [activeTab, setActiveTab] = useState<"search" | "hub" | "library">(
    initialRecipes.length > 1 ? "library" : "search"
  );

  // Import / Search sub-mode
  const [importMode, setImportMode] = useState<
    "search" | "url" | "text" | "image"
  >("search");
  const [searchQuery, setSearchQuery] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const [importRawText, setImportRawText] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Site hub search keyword
  const [hubQuery, setHubQuery] = useState("");

  // Library filters
  const [categoryFilter, setCategoryFilter] = useState<
    "전체" | "즐겨찾기" | StepCookCategory
  >("전체");
  const [libraryQuery, setLibraryQuery] = useState("");

  // Active Cook Mode state
  const [cookingRecipe, setCookingRecipe] = useState<StepCookRecipe | null>(
    null
  );
  const [targetServings, setTargetServings] = useState<number>(2);
  const [currentStepIdx, setCurrentStepIdx] = useState<number>(0);
  const [checkedIngredients, setCheckedIngredients] = useState<
    Record<number, boolean>
  >({});
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [speaking, setSpeaking] = useState<boolean>(false);
  const [stepMemoDraft, setStepMemoDraft] = useState<string>("");
  const [savingStepMemo, setSavingStepMemo] = useState<boolean>(false);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);

  // Persistent Top Sticky Timer Bar
  const [timerSeconds, setTimerSeconds] = useState<number>(0);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [timerLabel, setTimerLabel] = useState<string>("조리 타이머");
  const [timerFinishedFlash, setTimerFinishedFlash] = useState<boolean>(false);

  // 1-Click PWA Install state
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(false);
  const [showInstallModal, setShowInstallModal] = useState<boolean>(false);

  // Hybrid Cloud Sync Auth modal
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authTab, setAuthTab] = useState<"register" | "login">("register");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authName, setAuthName] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Manual Recipe Creator modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualTitle, setManualTitle] = useState("");
  const [manualSubtitle, setManualSubtitle] = useState("");
  const [manualCategory, setManualCategory] = useState<StepCookCategory>("한식");
  const [manualServings, setManualServings] = useState(2);
  const [manualCookTime, setManualCookTime] = useState(20);
  const [manualIngredientsText, setManualIngredientsText] = useState(
    "계란 | 3개\n대파 | 1/2대\n간장 | 1큰술"
  );
  const [manualStepsText, setManualStepsText] = useState(
    "재료 손질하기 | 대파를 송송 썰고 계란을 풀어주세요 | 0\n볶아서 완성하기 | 팬에 기름을 두르고 중불에서 3분간 볶아주세요 | 180"
  );
  const [manualSaving, setManualSaving] = useState(false);

  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Issue persistent anonymous device cookie & hydrate starter recipe on first visit
  useEffect(() => {
    if (!needsClientCookieInit) return;
    let cancelled = false;
    void fetch("/api/stepcook/recipes", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            recipes?: StepCookRecipe[];
            account?: StepCookAccountState;
          } | null
        ) => {
          if (cancelled || !data) return;
          if (Array.isArray(data.recipes)) setRecipes(data.recipes);
          if (data.account) setAccount(data.account);
        }
      )
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [needsClientCookieInit]);

  // Register Service Worker & listen for Android/Chrome PWA install prompt
  useEffect(() => {
    const standalone =
      window.matchMedia?.("(display-mode: standalone)")?.matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
    setIsStandalone(Boolean(standalone));

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/stepcook-sw.js", { scope: "/stepcook" })
        .catch(() => {
          // Non-fatal if SW registration fails in dev/private mode
        });
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      showToast("스텝쿡 앱이 홈 화면에 설치되었습니다!");
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, [showToast]);

  // Persistent Timer countdown tick
  useEffect(() => {
    if (!timerRunning) return;
    if (timerSeconds <= 0) {
      setTimerRunning(false);
      setTimerFinishedFlash(true);
      playTimerDoneBeep();
      showToast(`⏰ ${timerLabel} 완료!`);
      window.setTimeout(() => setTimerFinishedFlash(false), 4000);
      return;
    }
    const id = window.setInterval(() => {
      setTimerSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, timerSeconds, timerLabel, showToast]);

  // Release WakeLock & Speech on unmount or exiting Cook Mode
  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    } catch {
      // Ignore
    }
    setWakeLockActive(false);
  }, []);

  useEffect(() => {
    if (!cookingRecipe) {
      void releaseWakeLock();
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // Ignore
      }
      setSpeaking(false);
    }
  }, [cookingRecipe, releaseWakeLock]);

  const toggleWakeLock = async () => {
    if (wakeLockActive) {
      await releaseWakeLock();
      return;
    }
    try {
      const nav = navigator as unknown as {
        wakeLock?: {
          request: (type: "screen") => Promise<{ release: () => Promise<void> }>;
        };
      };
      if (!nav.wakeLock) {
        showToast("이 브라우저는 화면 꺼짐 방지를 지원하지 않습니다.");
        return;
      }
      wakeLockRef.current = await nav.wakeLock.request("screen");
      setWakeLockActive(true);
      showToast("조리 중 화면 꺼짐 방지가 켜졌습니다.");
    } catch {
      showToast("화면 꺼짐 방지를 켜지 못했습니다.");
    }
  };

  const startStepTimer = (seconds: number, label: string) => {
    setTimerSeconds(seconds);
    setTimerLabel(label);
    setTimerFinishedFlash(false);
    setTimerRunning(true);
    showToast(`⏱️ ${label} (${formatTimerSeconds(seconds)}) 시작!`);
  };

  const openCookMode = (recipe: StepCookRecipe) => {
    setCookingRecipe(recipe);
    setTargetServings(recipe.servings || 2);
    setCurrentStepIdx(0);
    setCheckedIngredients({});
    setStepMemoDraft(recipe.steps[0]?.userMemo ?? "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // Sync per-step memo textarea whenever user switches active step
  useEffect(() => {
    if (!cookingRecipe) return;
    setStepMemoDraft(cookingRecipe.steps[currentStepIdx]?.userMemo ?? "");
  }, [cookingRecipe, currentStepIdx]);

  const handleSaveStepMemo = async () => {
    if (!cookingRecipe) return;
    setSavingStepMemo(true);
    const trimmedMemo = stepMemoDraft.trim().slice(0, 500);
    const nextSteps = cookingRecipe.steps.map((s, idx) =>
      idx === currentStepIdx
        ? {
            ...s,
            ...(trimmedMemo ? { userMemo: trimmedMemo } : { userMemo: undefined }),
          }
        : s
    );

    const isOwned = recipes.some((r) => r.id === cookingRecipe.id);
    try {
      if (isOwned) {
        const res = await fetch(`/api/stepcook/recipes/${cookingRecipe.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ steps: nextSteps }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          recipe?: StepCookRecipe;
          error?: string;
        };
        if (!res.ok || !data.recipe) {
          throw new Error(data.error || "메모 저장에 실패했습니다.");
        }
        setCookingRecipe(data.recipe);
        setRecipes((prev) =>
          prev.map((r) => (r.id === data.recipe!.id ? data.recipe! : r))
        );
        showToast(
          trimmedMemo
            ? `${currentStepIdx + 1}단계 나만의 메모가 저장되었습니다!`
            : `${currentStepIdx + 1}단계 메모가 비워졌습니다.`
        );
      } else {
        // Shared recipe not yet in user's library -> save a personal copy with the memo!
        const res = await fetch("/api/stepcook/recipes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: cookingRecipe.title,
            subtitle: cookingRecipe.subtitle,
            category: cookingRecipe.category,
            servings: cookingRecipe.servings,
            cookTimeMinutes: cookingRecipe.cookTimeMinutes,
            difficulty: cookingRecipe.difficulty,
            sourceType: "shared",
            sourceUrl: cookingRecipe.sourceUrl,
            sourceName: cookingRecipe.sourceName || "공유받은 레시피",
            thumbnailUrl: cookingRecipe.thumbnailUrl,
            ingredients: cookingRecipe.ingredients,
            steps: nextSteps,
            tips: cookingRecipe.tips,
          } satisfies StepCookRecipeInput),
        });
        const data = (await res.json().catch(() => ({}))) as {
          recipe?: StepCookRecipe;
          account?: StepCookAccountState;
          error?: string;
        };
        if (!res.ok || !data.recipe) {
          throw new Error(data.error || "보관함 저장에 실패했습니다.");
        }
        setCookingRecipe(data.recipe);
        setRecipes((prev) => [data.recipe!, ...prev]);
        if (data.account) setAccount(data.account);
        setSharedRecipe(null);
        showToast("내 보관함에 레시피와 단계 메모를 함께 저장했습니다!");
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "메모 저장 중 오류가 발생했습니다.");
    } finally {
      setSavingStepMemo(false);
    }
  };

  const speakCurrentStep = () => {
    if (!cookingRecipe) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      showToast("이 브라우저는 음성 안내를 지원하지 않습니다.");
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const step = cookingRecipe.steps[currentStepIdx];
    if (!step) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(
      `${step.order}단계, ${step.title}. ${step.instruction}${step.tip ? ` 팁: ${step.tip}` : ""}`
    );
    utter.lang = "ko-KR";
    utter.rate = 0.98;
    utter.onend = () => setSpeaking(false);
    utter.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utter);
  };

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
      }
      return;
    }
    setShowInstallModal(true);
  };

  // AI Search / URL / Raw Text / Photo Recipe Import
  const runAiImport = async (payload: {
    mode: "search" | "url" | "text" | "image";
    query?: string;
    url?: string;
    rawText?: string;
    imageBase64?: string;
    mimeType?: string;
  }) => {
    setImporting(true);
    setImportError(null);
    try {
      const res = await fetch("/api/stepcook/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, autoSave: true }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        recipe?: StepCookRecipe;
        account?: StepCookAccountState;
        error?: string;
      };
      if (!res.ok || !data.recipe) {
        throw new Error(data.error || "레시피 추출에 실패했습니다.");
      }
      setRecipes((prev) => [data.recipe!, ...prev]);
      if (data.account) setAccount(data.account);
      setSearchQuery("");
      setImportUrl("");
      setImportRawText("");
      showToast(`"${data.recipe.title}" 레시피가 자동 저장되었습니다!`);
      openCookMode(data.recipe);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "레시피 추출 중 오류가 발생했습니다."
      );
    } finally {
      setImporting(false);
    }
  };

  const handleImageFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setImportError("사진 파일은 최대 10MB까지 올릴 수 있습니다.");
      return;
    }

    // Compress photo to <= 1280px JPEG before sending to multimodal AI
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("이미지를 읽을 수 없습니다."));
        i.src = url;
      });
      URL.revokeObjectURL(url);

      const scale = Math.min(
        1,
        1280 / Math.max(img.naturalWidth, img.naturalHeight)
      );
      const c = document.createElement("canvas");
      c.width = Math.max(64, Math.round(img.naturalWidth * scale));
      c.height = Math.max(64, Math.round(img.naturalHeight * scale));
      const ctx = c.getContext("2d");
      if (!ctx) throw new Error("캔버스 초기화 실패");
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL("image/jpeg", 0.86);

      await runAiImport({
        mode: "image",
        imageBase64: dataUrl,
        mimeType: "image/jpeg",
      });
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "사진 분석 준비 중 오류가 발생했습니다."
      );
    }
  };

  const handleToggleFavorite = async (recipe: StepCookRecipe) => {
    const nextFav = !recipe.isFavorite;
    setRecipes((prev) =>
      prev.map((r) => (r.id === recipe.id ? { ...r, isFavorite: nextFav } : r))
    );
    if (cookingRecipe?.id === recipe.id) {
      setCookingRecipe({ ...cookingRecipe, isFavorite: nextFav });
    }
    try {
      await fetch(`/api/stepcook/recipes/${recipe.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isFavorite: nextFav }),
      });
    } catch {
      // Non-fatal
    }
  };

  const handleDeleteRecipe = async (recipeId: string) => {
    if (!window.confirm("이 레시피를 내 보관함에서 삭제할까요?")) return;
    try {
      const res = await fetch(`/api/stepcook/recipes/${recipeId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error();
      setRecipes((prev) => prev.filter((r) => r.id !== recipeId));
      setAccount((prev) => ({
        ...prev,
        recipeCount: Math.max(0, prev.recipeCount - 1),
      }));
      if (cookingRecipe?.id === recipeId) setCookingRecipe(null);
      showToast("레시피가 삭제되었습니다.");
    } catch {
      showToast("삭제 중 오류가 발생했습니다.");
    }
  };

  const handleShareRecipe = async (recipe: StepCookRecipe) => {
    const shareUrl = `${window.location.origin}/stepcook?share=${recipe.id}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      showToast("공유 링크가 복사되었습니다! 카톡에 붙여넣어 보내세요.");
    } catch {
      showToast(`공유 주소: ${shareUrl}`);
    }
  };

  const handleCloneSharedRecipe = async (recipe: StepCookRecipe) => {
    try {
      const payload: StepCookRecipeInput = {
        title: recipe.title,
        subtitle: recipe.subtitle,
        category: recipe.category,
        servings: recipe.servings,
        cookTimeMinutes: recipe.cookTimeMinutes,
        difficulty: recipe.difficulty,
        sourceType: "shared",
        sourceUrl: recipe.sourceUrl,
        sourceName: recipe.sourceName || "공유받은 레시피",
        thumbnailUrl: recipe.thumbnailUrl,
        ingredients: recipe.ingredients,
        steps: recipe.steps,
        tips: recipe.tips,
      };
      const res = await fetch("/api/stepcook/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        recipe?: StepCookRecipe;
        account?: StepCookAccountState;
      };
      if (res.ok && data.recipe) {
        setRecipes((prev) => [data.recipe!, ...prev]);
        if (data.account) setAccount(data.account);
        setSharedRecipe(null);
        setActiveTab("library");
        showToast("공유 레시피를 내 보관함에 담았습니다!");
      }
    } catch {
      showToast("보관함 저장 중 오류가 발생했습니다.");
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim()) return;
    setManualSaving(true);
    try {
      const ingredients = manualIngredientsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [name, amount, note] = line.split("|").map((p) => p.trim());
          return {
            name: name || line,
            amount: amount || "적당량",
            ...(note ? { note } : {}),
          };
        });

      const steps = manualStepsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, idx) => {
          const [title, instruction, secRaw] = line
            .split("|")
            .map((p) => p.trim());
          const sec = Number(secRaw);
          return {
            order: idx + 1,
            title: instruction ? title : `단계 ${idx + 1}`,
            instruction: instruction || title,
            ...(Number.isFinite(sec) && sec > 0 ? { timerSeconds: sec } : {}),
          };
        });

      const res = await fetch("/api/stepcook/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: manualTitle,
          subtitle: manualSubtitle,
          category: manualCategory,
          servings: manualServings,
          cookTimeMinutes: manualCookTime,
          difficulty: "쉬움",
          sourceType: "manual",
          sourceName: "직접 작성",
          ingredients,
          steps,
          tips: [],
        } satisfies StepCookRecipeInput),
      });
      const data = (await res.json()) as {
        recipe?: StepCookRecipe;
        account?: StepCookAccountState;
        error?: string;
      };
      if (!res.ok || !data.recipe) {
        throw new Error(data.error || "저장에 실패했습니다.");
      }
      setRecipes((prev) => [data.recipe!, ...prev]);
      if (data.account) setAccount(data.account);
      setManualOpen(false);
      setManualTitle("");
      setManualSubtitle("");
      setActiveTab("library");
      showToast("나만의 레시피가 저장되었습니다!");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "저장 중 오류 발생");
    } finally {
      setManualSaving(false);
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const res = await fetch("/api/stepcook/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: authTab,
          email: authEmail,
          password: authPassword,
          displayName: authName,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        account?: StepCookAccountState;
        recipes?: StepCookRecipe[];
        mergedCount?: number;
        error?: string;
      };
      if (!res.ok || !data.account) {
        throw new Error(data.error || "계정 연동에 실패했습니다.");
      }
      setAccount(data.account);
      if (data.recipes) setRecipes(data.recipes);
      setAuthModalOpen(false);
      setAuthPassword("");
      showToast(
        data.mergedCount && data.mergedCount > 0
          ? `클라우드 동기화 완료! 기존 레시피 ${data.mergedCount}건이 계정에 자동 합쳐졌습니다.`
          : "클라우드 동기화가 완료되었습니다!"
      );
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : "계정 처리 중 오류가 발생했습니다."
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/stepcook/auth", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    });
    window.location.reload();
  };

  const filteredRecipes = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    return recipes.filter((r) => {
      if (categoryFilter === "즐겨찾기" && !r.isFavorite) return false;
      if (
        categoryFilter !== "전체" &&
        categoryFilter !== "즐겨찾기" &&
        r.category !== categoryFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.subtitle.toLowerCase().includes(q) ||
        r.ingredients.some((i) => i.name.toLowerCase().includes(q))
      );
    });
  }, [recipes, categoryFilter, libraryQuery]);

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-24 pt-6 sm:px-6 md:pt-8">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-2xl border border-emerald-400/50 bg-zinc-950/95 px-4 py-2.5 text-xs font-semibold text-emerald-200 shadow-2xl shadow-black/70 backdrop-blur">
          {toast}
        </div>
      )}

      {/* Top Brand Header + 1-Click PWA Install + Cloud Sync Account */}
      <section className="rounded-3xl border border-emerald-400/25 bg-gradient-to-br from-emerald-500/[0.11] via-[#101419] to-[#0b0d12] p-5 shadow-2xl shadow-black/40 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="inline-flex items-center gap-2">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-400 text-zinc-950 shadow-lg shadow-emerald-500/25">
                <ChefHat className="h-5 w-5" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                    스텝쿡
                  </h1>
                  <span className="rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-200">
                    STEPCOOK
                  </span>
                </div>
                <p className="text-xs text-zinc-400">
                  순차적 스마트 레시피 · URL/사진 AI 추출 &amp; 영구 보관함
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 1-Click PWA App Install Button */}
            {!isStandalone && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 py-2 text-xs font-extrabold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-300"
              >
                <Download className="h-3.5 w-3.5" />
                <span>앱으로 설치하기</span>
              </button>
            )}

            {/* Hybrid Account Sync Button */}
            {account.mode === "account" ? (
              <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-xs">
                <UserCheck className="h-3.5 w-3.5 text-emerald-300" />
                <span className="max-w-[130px] truncate font-medium text-emerald-100">
                  {account.displayName || account.email}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="text-zinc-400 hover:text-white"
                  title="로그아웃"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthError(null);
                  setAuthModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:border-emerald-400/40 hover:bg-emerald-500/10"
              >
                <Cloud className="h-3.5 w-3.5 text-sky-300" />
                <span>로그인 · 기기 동기화</span>
              </button>
            )}
          </div>
        </div>

        {/* Persistent Sticky Kitchen Timer Strip */}
        <div
          className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 transition ${
            timerFinishedFlash
              ? "border-amber-400 bg-amber-500/25"
              : timerRunning
                ? "border-emerald-400/45 bg-emerald-500/12"
                : "border-white/10 bg-black/40"
          }`}
        >
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${
                timerRunning
                  ? "bg-emerald-400 text-zinc-950"
                  : "bg-white/10 text-zinc-300"
              }`}
            >
              <Timer className="h-4 w-4" />
            </span>
            <div>
              <p className="text-[11px] font-medium text-zinc-400">
                {timerRunning ? `타이머 작동중 · ${timerLabel}` : timerLabel}
              </p>
              <p className="font-mono text-2xl font-black leading-none tracking-wider text-white">
                {formatTimerSeconds(timerSeconds)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {([1, 3, 5, 10] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => startStepTimer(m * 60, `${m}분 빠른 타이머`)}
                className="rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 hover:border-emerald-400/40 hover:bg-emerald-500/15"
              >
                +{m}분
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                if (timerSeconds === 0) {
                  startStepTimer(180, "3분 기본 타이머");
                } else {
                  setTimerRunning((r) => !r);
                }
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-zinc-200"
            >
              {timerRunning ? (
                <>
                  <Pause className="h-3.5 w-3.5" />
                  <span>일시정지</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>시작</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setTimerRunning(false);
                setTimerSeconds(0);
                setTimerLabel("조리 타이머");
              }}
              className="inline-flex items-center justify-center rounded-lg border border-white/12 bg-white/5 p-1.5 text-zinc-300 hover:bg-white/10"
              aria-label="타이머 초기화"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Shared Recipe Incoming Banner (?share=<id>) */}
      {sharedRecipe && !cookingRecipe && (
        <section className="mt-4 rounded-2xl border border-amber-400/40 bg-amber-500/12 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="text-[11px] font-bold text-amber-300">
                공유받은 레시피가 도착했습니다
              </span>
              <h2 className="text-base font-bold text-white">
                {sharedRecipe.title}
              </h2>
              <p className="text-xs text-zinc-300">{sharedRecipe.subtitle}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => openCookMode(sharedRecipe)}
                className="rounded-xl bg-amber-400 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:bg-amber-300"
              >
                바로 요리하기
              </button>
              <button
                type="button"
                onClick={() => void handleCloneSharedRecipe(sharedRecipe)}
                className="rounded-xl border border-amber-300/40 bg-black/30 px-3.5 py-2 text-xs font-semibold text-amber-100 hover:bg-black/50"
              >
                내 보관함에 담기
              </button>
            </div>
          </div>
        </section>
      )}

      {/* FOCUSED STEP-BY-STEP COOK MODE */}
      {cookingRecipe ? (
        <section className="mt-6 space-y-5">
          {/* Cook Mode Header */}
          <div className="rounded-3xl border border-white/12 bg-[#0f1218] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setCookingRecipe(null)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10"
              >
                <ChevronLeft className="h-4 w-4" />
                <span>목록으로 돌아가기</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void toggleWakeLock()}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                    wakeLockActive
                      ? "border-amber-400/50 bg-amber-400/20 text-amber-200"
                      : "border-white/15 bg-white/5 text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span>화면 꺼짐 방지 {wakeLockActive ? "ON" : "OFF"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareRecipe(cookingRecipe)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>공유</span>
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-semibold text-emerald-200">
                    {cookingRecipe.category}
                  </span>
                  <span className="inline-flex items-center gap-1 text-zinc-400">
                    <Clock className="h-3.5 w-3.5" />
                    약 {cookingRecipe.cookTimeMinutes}분
                  </span>
                  <span className="inline-flex items-center gap-1 text-zinc-400">
                    <Flame className="h-3.5 w-3.5" />
                    {cookingRecipe.difficulty}
                  </span>
                  {cookingRecipe.sourceName && (
                    <span className="text-zinc-500">
                      · {cookingRecipe.sourceName}
                    </span>
                  )}
                </div>
                <h2 className="mt-2 text-2xl font-extrabold text-white">
                  {cookingRecipe.title}
                </h2>
                {cookingRecipe.subtitle && (
                  <p className="mt-1 text-xs text-zinc-400">
                    {cookingRecipe.subtitle}
                  </p>
                )}
              </div>

              {cookingRecipe.sourceUrl && (
                <a
                  href={cookingRecipe.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-sky-300 hover:bg-white/10"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>원본 출처 열기</span>
                </a>
              )}
            </div>
          </div>

          {/* Servings Auto-Scaler & Interactive Ingredient Checklist */}
          <div className="rounded-3xl border border-white/12 bg-[#0f1218] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-white">
                준비 재료 체크리스트
              </h3>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-zinc-400">인분 자동 환산:</span>
                {[1, 2, 3, 4, 6].map((srv) => (
                  <button
                    key={srv}
                    type="button"
                    onClick={() => setTargetServings(srv)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                      targetServings === srv
                        ? "bg-emerald-400 text-zinc-950"
                        : "bg-white/8 text-zinc-300 hover:bg-white/15"
                    }`}
                  >
                    {srv}인분
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3.5 grid gap-2 sm:grid-cols-2">
              {cookingRecipe.ingredients.map((ing, idx) => {
                const checked = Boolean(checkedIngredients[idx]);
                const scaled = scaleIngredientAmount(
                  ing.amount,
                  cookingRecipe.servings,
                  targetServings
                );
                return (
                  <button
                    key={`${ing.name}-${idx}`}
                    type="button"
                    onClick={() =>
                      setCheckedIngredients((prev) => ({
                        ...prev,
                        [idx]: !prev[idx],
                      }))
                    }
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                      checked
                        ? "border-emerald-400/35 bg-emerald-500/12 text-zinc-400 line-through"
                        : "border-white/10 bg-white/[0.03] text-zinc-100 hover:border-white/25"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <CheckCircle2
                        className={`h-4 w-4 shrink-0 ${
                          checked ? "text-emerald-400" : "text-zinc-600"
                        }`}
                      />
                      <span className="font-medium">{ing.name}</span>
                      {ing.note && (
                        <span className="text-[11px] text-zinc-500">
                          ({ing.note})
                        </span>
                      )}
                    </span>
                    <span className="shrink-0 font-mono font-bold text-emerald-300">
                      {scaled}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Giant Step-by-Step Active Cooking Card */}
          {(() => {
            const step = cookingRecipe.steps[currentStepIdx];
            if (!step) return null;
            const total = cookingRecipe.steps.length;
            return (
              <div className="rounded-3xl border border-emerald-400/40 bg-gradient-to-br from-emerald-500/[0.12] via-[#10141c] to-[#0b0e14] p-6 shadow-2xl">
                {/* Step Progress Pills */}
                <div className="mb-5 flex flex-wrap items-center gap-1.5">
                  {cookingRecipe.steps.map((s, idx) => (
                    <button
                      key={s.order}
                      type="button"
                      onClick={() => setCurrentStepIdx(idx)}
                      className={`h-2.5 flex-1 rounded-full transition ${
                        idx === currentStepIdx
                          ? "bg-emerald-400"
                          : idx < currentStepIdx
                            ? "bg-emerald-500/45"
                            : "bg-white/15"
                      }`}
                      aria-label={`${s.order}단계 이동`}
                    />
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="rounded-full bg-emerald-400 px-3 py-1 font-mono text-xs font-extrabold text-zinc-950">
                    STEP {step.order} / {total}
                  </span>

                  <button
                    type="button"
                    onClick={speakCurrentStep}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      speaking
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                        : "border-white/15 bg-white/8 text-zinc-200 hover:bg-white/15"
                    }`}
                  >
                    {speaking ? (
                      <>
                        <VolumeX className="h-3.5 w-3.5" />
                        <span>음성 멈추기</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" />
                        <span>음성으로 듣기</span>
                      </>
                    )}
                  </button>
                </div>

                <h3 className="mt-4 text-xl font-extrabold text-white sm:text-2xl">
                  {step.title}
                </h3>
                <p className="mt-3 break-keep text-base leading-relaxed text-zinc-100 sm:text-lg">
                  {step.instruction}
                </p>

                {step.tip && (
                  <div className="mt-4 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                    💡 <strong>쉐프 팁:</strong> {step.tip}
                  </div>
                )}

                {/* Per-Step Personal Memo Box (Persisted to SQLite DB) */}
                <div className="mt-4 rounded-2xl border border-emerald-400/25 bg-black/35 p-3.5">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-200">
                      <StickyNote className="h-3.5 w-3.5 text-emerald-300" />
                      <span>{step.order}단계 나만의 추가 메모</span>
                    </span>
                    <button
                      type="button"
                      disabled={
                        savingStepMemo ||
                        stepMemoDraft.trim() === (step.userMemo ?? "").trim()
                      }
                      onClick={() => void handleSaveStepMemo()}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-400 px-3 py-1 text-[11px] font-extrabold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-40"
                    >
                      {savingStepMemo ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Save className="h-3 w-3" />
                      )}
                      <span>
                        {stepMemoDraft.trim() === (step.userMemo ?? "").trim() &&
                        step.userMemo
                          ? "저장됨 ✓"
                          : "메모 저장"}
                      </span>
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={stepMemoDraft}
                    onChange={(e) => setStepMemoDraft(e.target.value)}
                    placeholder="예: 불을 약불로 줄여야 안 탐 / 간장은 반 스푼 덜 넣기 / 우리집 인덕션 6단 기준..."
                    className="w-full resize-none rounded-xl border border-white/10 bg-[#0b0d12] px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                  />
                </div>

                {typeof step.timerSeconds === "number" && step.timerSeconds > 0 && (
                  <div className="mt-5">
                    <button
                      type="button"
                      onClick={() =>
                        startStepTimer(
                          step.timerSeconds!,
                          `${step.order}단계: ${step.title}`
                        )
                      }
                      className="inline-flex items-center gap-2 rounded-2xl bg-amber-400 px-5 py-3 text-sm font-extrabold text-zinc-950 transition hover:bg-amber-300"
                    >
                      <Timer className="h-4 w-4" />
                      <span>
                        이 단계 타이머 시작 ({formatTimerSeconds(step.timerSeconds)})
                      </span>
                    </button>
                  </div>
                )}

                {/* Big Thumb-Friendly Next/Prev Buttons */}
                <div className="mt-6 grid grid-cols-2 gap-3 border-t border-white/10 pt-5">
                  <button
                    type="button"
                    disabled={currentStepIdx <= 0}
                    onClick={() => setCurrentStepIdx((i) => Math.max(0, i - 1))}
                    className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/15 bg-white/8 py-3.5 text-sm font-bold text-white transition hover:bg-white/15 disabled:opacity-35"
                  >
                    <ChevronLeft className="h-4 w-4" />
                    <span>이전 단계</span>
                  </button>
                  {currentStepIdx < total - 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentStepIdx((i) => Math.min(total - 1, i + 1))
                      }
                      className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-400 py-3.5 text-sm font-extrabold text-zinc-950 transition hover:bg-emerald-300"
                    >
                      <span>다음 단계</span>
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        showToast("🎉 요리 완성! 맛있게 드세요!");
                        setCookingRecipe(null);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-emerald-400 py-3.5 text-sm font-extrabold text-zinc-950 transition hover:bg-emerald-300"
                    >
                      <Check className="h-4 w-4" />
                      <span>요리 완료!</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Full Step List Overview */}
          <div className="rounded-3xl border border-white/10 bg-[#0e1117] p-5">
            <h4 className="mb-3 text-xs font-bold uppercase tracking-wider text-zinc-400">
              전체 조리 순서 한눈에 보기
            </h4>
            <div className="space-y-2">
              {cookingRecipe.steps.map((s, idx) => (
                <button
                  key={s.order}
                  type="button"
                  onClick={() => setCurrentStepIdx(idx)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left text-xs transition ${
                    idx === currentStepIdx
                      ? "border-emerald-400/50 bg-emerald-500/12 text-white"
                      : "border-white/8 bg-white/[0.02] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                  }`}
                >
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/10 font-mono text-[10px] font-bold">
                    {s.order}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-white">{s.title}</span>
                      {s.userMemo && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                          <StickyNote className="h-2.5 w-2.5" />
                          <span>내 메모</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-400">
                      {s.instruction}
                    </p>
                    {s.userMemo && (
                      <p className="mt-1 line-clamp-1 text-[11px] text-emerald-300/90">
                        📝 {s.userMemo}
                      </p>
                    )}
                  </div>
                  {s.timerSeconds ? (
                    <span className="shrink-0 font-mono text-[10px] text-amber-300">
                      ⏱ {formatTimerSeconds(s.timerSeconds)}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : (
        <>
          {/* 3 Main StepCook Tabs */}
          <nav className="mt-6 grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#0e1117] p-1.5">
            <button
              type="button"
              onClick={() => setActiveTab("search")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === "search"
                  ? "bg-emerald-400 text-zinc-950 shadow"
                  : "text-zinc-300 hover:bg-white/5 hover:text-white"
              }`}
            >
              <Search className="h-4 w-4" />
              <span>웹 검색 · 추출</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("hub")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === "hub"
                  ? "bg-emerald-400 text-zinc-950 shadow"
                  : "text-zinc-300 hover:bg-white/5 hover:text-white"
              }`}
            >
              <Globe className="h-4 w-4" />
              <span>사이트 허브</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("library")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition sm:text-sm ${
                activeTab === "library"
                  ? "bg-emerald-400 text-zinc-950 shadow"
                  : "text-zinc-300 hover:bg-white/5 hover:text-white"
              }`}
            >
              <BookOpen className="h-4 w-4" />
              <span>나만의 레시피 ({recipes.length})</span>
            </button>
          </nav>

          {/* TAB 1: Smart Search / URL Extractor / Photo Scanner */}
          {activeTab === "search" && (
            <section className="mt-5 rounded-3xl border border-white/12 bg-[#0f1218] p-5 sm:p-7">
              {/* Sub-mode switcher */}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setImportMode("search");
                    setImportError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    importMode === "search"
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                      : "border-white/12 bg-white/5 text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>요리명 · 재료 AI 검색</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportMode("url");
                    setImportError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    importMode === "url"
                      ? "border-rose-400 bg-rose-500/20 text-rose-200"
                      : "border-white/12 bg-white/5 text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>유튜브 · 블로그 URL</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportMode("text");
                    setImportError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    importMode === "text"
                      ? "border-amber-400 bg-amber-500/20 text-amber-200"
                      : "border-white/12 bg-white/5 text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>본문 텍스트 붙여넣기</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportMode("image");
                    setImportError(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                    importMode === "image"
                      ? "border-sky-400 bg-sky-500/20 text-sky-200"
                      : "border-white/12 bg-white/5 text-zinc-300 hover:bg-white/10"
                  }`}
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>캡처 · 요리책 사진</span>
                </button>
              </div>

              {importMode === "search" && (
                <div className="mt-5">
                  <h2 className="text-lg font-bold text-white">
                    웹 레시피 인앱 AI 검색
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    원하시는 요리명이나 냉장고 속 재료를 입력하면 AI가 계량·단계·타이머가 포함된 스텝쿡 카드로 자동 저장합니다.
                  </p>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (searchQuery.trim()) {
                        void runAiImport({ mode: "search", query: searchQuery });
                      }
                    }}
                    className="mt-4 flex flex-col gap-2.5 sm:flex-row"
                  >
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="예: 돼지고기 김치찌개, 계란 두부 간단 저녁"
                      className="flex-1 rounded-2xl border border-white/15 bg-black/45 px-4 py-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={importing || !geminiReady || !searchQuery.trim()}
                      className="inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-400 px-6 py-3.5 text-sm font-extrabold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-50"
                    >
                      {importing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>레시피 추출 중...</span>
                        </>
                      ) : (
                        <>
                          <Search className="h-4 w-4" />
                          <span>검색 · 자동 저장</span>
                        </>
                      )}
                    </button>
                  </form>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {QUICK_SEARCH_CHIPS.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={importing}
                        onClick={() => {
                          setSearchQuery(chip);
                          void runAiImport({ mode: "search", query: chip });
                        }}
                        className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300 transition hover:border-emerald-400/40 hover:bg-emerald-500/12 hover:text-emerald-200"
                      >
                        # {chip}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {importMode === "url" && (
                <div className="mt-5">
                  <h2 className="text-lg font-bold text-white">
                    유튜브 · 블로그 · 만개의레시피 링크 자동 가져오기
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    유튜브 요리 영상 링크나 레시피 사이트 URL을 붙여넣으면 오라클 서버가 본문·설명을 읽어 재료와 단계별 타이머로 자동 변환합니다.
                  </p>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (importUrl.trim()) {
                        void runAiImport({ mode: "url", url: importUrl });
                      }
                    }}
                    className="mt-4 flex flex-col gap-2.5 sm:flex-row"
                  >
                    <input
                      type="url"
                      value={importUrl}
                      onChange={(e) => setImportUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=... 또는 https://www.10000recipe.com/..."
                      className="flex-1 rounded-2xl border border-white/15 bg-black/45 px-4 py-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-rose-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={importing || !geminiReady || !importUrl.trim()}
                      className="inline-flex items-center justify-center gap-2 rounded-2xl bg-rose-500 px-6 py-3.5 text-sm font-extrabold text-white transition hover:bg-rose-400 disabled:opacity-50"
                    >
                      {importing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>URL 분석 중...</span>
                        </>
                      ) : (
                        <>
                          <Link2 className="h-4 w-4" />
                          <span>링크 자동 추출</span>
                        </>
                      )}
                    </button>
                  </form>
                </div>
              )}

              {importMode === "text" && (
                <div className="mt-5">
                  <h2 className="text-lg font-bold text-white">
                    블로그 · 카페 · 인스타 본문 텍스트 붙여넣기
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    로그인이나 보안으로 막힌 블로그·카페·인스타그램 글도 본문을 그대로 복사해 붙여넣으면 실제 내용만 정확히 정리해 저장합니다.
                  </p>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (importRawText.trim()) {
                        void runAiImport({
                          mode: "text",
                          rawText: importRawText,
                        });
                      }
                    }}
                    className="mt-4 space-y-3"
                  >
                    <textarea
                      rows={6}
                      value={importRawText}
                      onChange={(e) => setImportRawText(e.target.value)}
                      placeholder="블로그·유튜브 설명란·인스타 본문에서 복사한 레시피 내용을 그대로 붙여넣어 주세요..."
                      className="w-full rounded-2xl border border-white/15 bg-black/45 p-4 text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={
                        importing || !geminiReady || !importRawText.trim()
                      }
                      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-amber-400 px-6 py-3.5 text-sm font-extrabold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-50"
                    >
                      {importing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>원문 분석 및 저장 중...</span>
                        </>
                      ) : (
                        <>
                          <FileText className="h-4 w-4" />
                          <span>원문 텍스트로 레시피 추출 · 저장</span>
                        </>
                      )}
                    </button>
                  </form>
                </div>
              )}

              {importMode === "image" && (
                <div className="mt-5">
                  <h2 className="text-lg font-bold text-white">
                    인스타 캡처 · 요리책 사진 AI 스캔
                  </h2>
                  <p className="mt-1 text-xs text-zinc-400">
                    레시피가 적힌 화면 캡처나 요리책 사진을 올리면 AI가 글자를 읽어 순차 조리 카드로 바꿔 저장합니다.
                  </p>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleImageFileSelect}
                  />
                  <button
                    type="button"
                    disabled={importing || !geminiReady}
                    onClick={() => imageInputRef.current?.click()}
                    className="mt-4 flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-sky-400/35 bg-sky-500/[0.06] py-10 text-center transition hover:border-sky-400/60 hover:bg-sky-500/[0.11] disabled:opacity-50"
                  >
                    {importing ? (
                      <>
                        <Loader2 className="h-8 w-8 animate-spin text-sky-300" />
                        <span className="mt-3 text-sm font-bold text-sky-200">
                          사진 속 레시피를 AI가 읽고 있습니다...
                        </span>
                      </>
                    ) : (
                      <>
                        <Camera className="h-8 w-8 text-sky-300" />
                        <span className="mt-3 text-sm font-bold text-white">
                          레시피 사진 / 캡처 선택하기
                        </span>
                        <span className="mt-1 text-xs text-zinc-400">
                          JPG · PNG · WEBP 지원 · 서버 이미지 보관 0초
                        </span>
                      </>
                    )}
                  </button>
                </div>
              )}

              {importError && (
                <div className="mt-4 rounded-xl border border-rose-400/40 bg-rose-500/12 p-3 text-xs text-rose-200">
                  {importError}
                </div>
              )}
            </section>
          )}

          {/* TAB 2: Curated Recipe Site Hub */}
          {activeTab === "hub" && (
            <section className="mt-5 space-y-4">
              <div className="rounded-3xl border border-white/12 bg-[#0f1218] p-5">
                <h2 className="text-base font-bold text-white">
                  인기 레시피 사이트 통합 허브
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  아래에서 요리명을 입력하고 원하는 사이트를 열면 바로 검색됩니다. 마음에 드는 레시피 주소를 복사해{" "}
                  <strong className="text-emerald-300">[웹 검색 · 추출 → URL 가져오기]</strong>에
                  붙여넣으세요!
                </p>
                <input
                  type="text"
                  value={hubQuery}
                  onChange={(e) => setHubQuery(e.target.value)}
                  placeholder="허브에서 바로 검색할 요리명 (예: 제육볶음, 파스타)"
                  className="mt-3 w-full rounded-xl border border-white/15 bg-black/45 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none"
                />

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {RECIPE_SITE_HUB.map((site) => {
                    const targetHref = hubQuery.trim()
                      ? site.searchUrlTemplate.replace(
                          "{q}",
                          encodeURIComponent(hubQuery.trim())
                        )
                      : site.url;
                    return (
                      <a
                        key={site.id}
                        href={targetHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-emerald-400/45 hover:bg-emerald-500/[0.07]"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-bold text-white group-hover:text-emerald-300">
                              {site.name}
                            </span>
                            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-zinc-300">
                              {site.badge}
                            </span>
                          </div>
                          <p className="mt-2 break-keep text-xs leading-relaxed text-zinc-400">
                            {site.description}
                          </p>
                        </div>
                        <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                          <span>
                            {hubQuery.trim()
                              ? `"${hubQuery.trim()}" 바로 검색하기`
                              : "사이트 열기"}
                          </span>
                          <ExternalLink className="h-3.5 w-3.5" />
                        </span>
                      </a>
                    );
                  })}
                </div>
              </div>
            </section>
          )}

          {/* TAB 3: My Permanent Recipe Library */}
          {activeTab === "library" && (
            <section className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={libraryQuery}
                    onChange={(e) => setLibraryQuery(e.target.value)}
                    placeholder="저장된 레시피 · 재료 검색..."
                    className="w-full rounded-xl border border-white/12 bg-[#0f1218] py-2.5 pl-10 pr-4 text-xs text-white placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setManualOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-extrabold text-zinc-950 transition hover:bg-emerald-300"
                >
                  <Plus className="h-4 w-4" />
                  <span>직접 레시피 작성</span>
                </button>
              </div>

              {/* Category Chips */}
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {(["전체", "즐겨찾기", ...STEPCOOK_CATEGORIES] as const).map(
                  (cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        categoryFilter === cat
                          ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                          : "border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white"
                      }`}
                    >
                      {cat === "즐겨찾기" ? "★ 즐겨찾기" : cat}
                    </button>
                  )
                )}
              </div>

              {filteredRecipes.length === 0 ? (
                <div className="rounded-3xl border border-dashed border-white/15 bg-[#0e1117] p-10 text-center">
                  <p className="text-sm font-semibold text-zinc-300">
                    조건에 맞는 저장 레시피가 없습니다.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("search")}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-zinc-950"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>AI로 첫 레시피 찾아 저장하기</span>
                  </button>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  {filteredRecipes.map((recipe) => (
                    <div
                      key={recipe.id}
                      className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#0f1218] p-5 transition hover:border-emerald-400/35"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="rounded-full bg-emerald-500/18 px-2 py-0.5 font-semibold text-emerald-200">
                              {recipe.category}
                            </span>
                            <span className="text-zinc-400">
                              ⏱ {recipe.cookTimeMinutes}분 · {recipe.servings}인분 ·{" "}
                              {recipe.steps.length}단계
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleFavorite(recipe)}
                            className="text-zinc-400 hover:text-amber-300"
                            aria-label="즐겨찾기"
                          >
                            <Star
                              className={`h-4 w-4 ${
                                recipe.isFavorite
                                  ? "fill-amber-400 text-amber-400"
                                  : ""
                              }`}
                            />
                          </button>
                        </div>

                        <h3 className="mt-2.5 text-base font-bold text-white">
                          {recipe.title}
                        </h3>
                        {recipe.subtitle && (
                          <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
                            {recipe.subtitle}
                          </p>
                        )}

                        <div className="mt-3 flex flex-wrap gap-1">
                          {recipe.ingredients.slice(0, 5).map((ing, i) => (
                            <span
                              key={`${ing.name}-${i}`}
                              className="rounded-md bg-white/[0.05] px-2 py-0.5 text-[10px] text-zinc-300"
                            >
                              {ing.name}
                            </span>
                          ))}
                          {recipe.ingredients.length > 5 && (
                            <span className="px-1 text-[10px] text-zinc-500">
                              +{recipe.ingredients.length - 5}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 flex items-center gap-2 border-t border-white/8 pt-3.5">
                        <button
                          type="button"
                          onClick={() => openCookMode(recipe)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-400 py-2.5 text-xs font-extrabold text-zinc-950 transition hover:bg-emerald-300"
                        >
                          <ChefHat className="h-3.5 w-3.5" />
                          <span>순차 조리 시작</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleShareRecipe(recipe)}
                          className="inline-flex items-center justify-center rounded-xl border border-white/12 bg-white/5 p-2.5 text-zinc-300 hover:bg-white/10"
                          title="공유 링크 복사"
                        >
                          <Share2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteRecipe(recipe.id)}
                          className="inline-flex items-center justify-center rounded-xl border border-white/12 bg-white/5 p-2.5 text-zinc-400 hover:border-rose-400/40 hover:text-rose-300"
                          title="삭제"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* MODAL 1: PWA Home Screen Install Guide (iOS Safari / Fallback) */}
      {showInstallModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-emerald-400/35 bg-[#10141b] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-white">
                <Smartphone className="h-5 w-5 text-emerald-300" />
                <span>스텝쿡 홈 화면 앱으로 설치하기</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowInstallModal(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-300">
              매번 주소를 입력하지 않고 일반 앱처럼 아이콘을 눌러 바로 여실 수 있습니다.
            </p>
            <div className="mt-4 space-y-3 text-xs">
              <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5">
                <p className="font-bold text-emerald-300">
                  안드로이드 (크롬 · 삼성 인터넷)
                </p>
                <p className="mt-1 text-zinc-300">
                  브라우저 우측 상단 <strong>메뉴(⋮) → 「앱 설치」 또는 「홈 화면에 추가」</strong>를 누르면 바로 앱 아이콘이 생성됩니다.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/40 p-3.5">
                <p className="font-bold text-sky-300">아이폰 (Safari)</p>
                <p className="mt-1 text-zinc-300">
                  화면 하단 가운데 <strong>공유 버튼(⬆️) → 「홈 화면에 추가」 → 「추가」</strong>를 누르세요.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowInstallModal(false)}
              className="mt-5 w-full rounded-xl bg-emerald-400 py-2.5 text-xs font-extrabold text-zinc-950"
            >
              확인했습니다
            </button>
          </div>
        </div>
      )}

      {/* MODAL 2: Hybrid Cloud Sync Account (Email + Password) */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-sky-400/35 bg-[#10141b] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-base font-bold text-white">
                <Cloud className="h-5 w-5 text-sky-300" />
                <span>내 레시피 클라우드 동기화</span>
              </h3>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              지금 이 기기에 저장된 레시피{" "}
              <strong className="text-emerald-300">{recipes.length}건</strong>이
              계정에 자동으로 합쳐져, PC·태블릿·새 폰 어디서나 그대로 불러올 수 있습니다.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-black/40 p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthTab("register");
                  setAuthError(null);
                }}
                className={`rounded-lg py-2 text-xs font-bold ${
                  authTab === "register"
                    ? "bg-sky-400 text-zinc-950"
                    : "text-zinc-400"
                }`}
              >
                10초 간편 가입
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab("login");
                  setAuthError(null);
                }}
                className={`rounded-lg py-2 text-xs font-bold ${
                  authTab === "login"
                    ? "bg-sky-400 text-zinc-950"
                    : "text-zinc-400"
                }`}
              >
                기존 계정 로그인
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="mt-4 space-y-3">
              {authTab === "register" && (
                <input
                  type="text"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="닉네임 (선택)"
                  className="w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-sky-400 focus:outline-none"
                />
              )}
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="이메일 주소"
                className="w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-sky-400 focus:outline-none"
              />
              <input
                type="password"
                required
                minLength={6}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="비밀번호 (6자 이상)"
                className="w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-sky-400 focus:outline-none"
              />

              {authError && (
                <p className="text-xs text-rose-300">{authError}</p>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-xl bg-sky-400 py-3 text-xs font-extrabold text-zinc-950 transition hover:bg-sky-300 disabled:opacity-60"
              >
                {authBusy
                  ? "처리 중..."
                  : authTab === "register"
                    ? "가입하고 내 레시피 동기화"
                    : "로그인하고 내 레시피 불러오기"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL 3: Manual Recipe Writer */}
      {manualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm">
          <div className="my-8 w-full max-w-lg rounded-3xl border border-white/15 bg-[#10141b] p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white">
                나만의 레시피 직접 작성
              </h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="mt-4 space-y-3 text-xs">
              <input
                type="text"
                required
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                placeholder="요리 이름 (예: 우리집 특제 된장찌개)"
                className="w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none"
              />
              <input
                type="text"
                value={manualSubtitle}
                onChange={(e) => setManualSubtitle(e.target.value)}
                placeholder="한 줄 설명 (선택)"
                className="w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400 focus:outline-none"
              />

              <div className="grid grid-cols-3 gap-2">
                <select
                  value={manualCategory}
                  onChange={(e) =>
                    setManualCategory(e.target.value as StepCookCategory)
                  }
                  className="rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-white"
                >
                  {STEPCOOK_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={manualServings}
                  onChange={(e) => setManualServings(Number(e.target.value))}
                  className="rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-white"
                  placeholder="인분"
                />
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={manualCookTime}
                  onChange={(e) => setManualCookTime(Number(e.target.value))}
                  className="rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-white"
                  placeholder="조리시간(분)"
                />
              </div>

              <label className="block">
                <span className="mb-1 block text-zinc-400">
                  재료 (한 줄에 하나: `재료명 | 수량`)
                </span>
                <textarea
                  rows={4}
                  value={manualIngredientsText}
                  onChange={(e) => setManualIngredientsText(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-black/45 p-3 font-mono text-xs text-white focus:border-emerald-400 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-zinc-400">
                  조리 순서 (한 줄에 하나: `단계제목 | 설명 | 타이머(초)`)
                </span>
                <textarea
                  rows={4}
                  value={manualStepsText}
                  onChange={(e) => setManualStepsText(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-black/45 p-3 font-mono text-xs text-white focus:border-emerald-400 focus:outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={manualSaving}
                className="w-full rounded-xl bg-emerald-400 py-3 text-xs font-extrabold text-zinc-950 hover:bg-emerald-300 disabled:opacity-60"
              >
                {manualSaving ? "저장 중..." : "내 레시피 보관함에 저장"}
              </button>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
