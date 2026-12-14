"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Clapperboard,
  Copy,
  Download,
  FileText,
  Film,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  Music,
  Save,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
  Wand2,
} from "lucide-react";
import type {
  YoutubeAspectRatio,
  YoutubeAudioMixConfig,
  YoutubeClipRecord,
  YoutubeDraftRecord,
  YoutubeEditableScene,
  YoutubeOriginalAudioMode,
  YoutubeRenderJobRecord,
  YoutubeSubtitlePosition,
  YoutubeSubtitlePreset,
  YoutubeSubtitleSize,
  YoutubeSubtitleStyleConfig,
  YoutubeVideoRecord,
} from "@/lib/db";
import type { YoutubeRenderEnvironment } from "@/lib/youtube-studio";

const INITIAL_AUDIO_MIX: YoutubeAudioMixConfig = {
  originalAudioMode: "duck",
  originalVolume: 35,
  narrationVolume: 100,
  bgmClipId: null,
  bgmVolume: 22,
};

const INITIAL_SUBTITLE_STYLE: YoutubeSubtitleStyleConfig = {
  enabled: true,
  preset: "clean",
  position: "bottom",
  fontSize: "md",
  textColor: "#FFFFFF",
  outlineColor: "#000000",
  bgBox: false,
};

const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4MB chunks for safe 300MB+ video uploads

const SUBTITLE_COLOR_SWATCHES = [
  { hex: "#FFFFFF", label: "화이트" },
  { hex: "#FFE066", label: "옐로우" },
  { hex: "#6EE7B7", label: "민트" },
  { hex: "#7DD3FC", label: "스카이" },
] as const;

interface YoutubeStudioPanelProps {
  taskId: string;
  taskTitle?: string;
  isAuthenticated: boolean;
  isGuest: boolean;
  hasGeminiApiKey: boolean;
  isOpenAiConnected?: boolean;
  initialVideos: YoutubeVideoRecord[];
  initialRenderEnv: YoutubeRenderEnvironment | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)}GB`;
}

export function YoutubeStudioPanel({
  taskId,
  taskTitle = "유튜브 영상",
  isAuthenticated,
  isGuest,
  hasGeminiApiKey,
  isOpenAiConnected = false,
  initialVideos,
  initialRenderEnv,
}: YoutubeStudioPanelProps) {
  const clipInputRef = useRef<HTMLInputElement | null>(null);
  const bgmInputRef = useRef<HTMLInputElement | null>(null);

  const [isLoadingStudio, setIsLoadingStudio] = useState(true);
  const [renderEnv, setRenderEnv] = useState<YoutubeRenderEnvironment | null>(
    initialRenderEnv
  );
  const [clips, setClips] = useState<YoutubeClipRecord[]>([]);
  const [bgmClips, setBgmClips] = useState<YoutubeClipRecord[]>([]);
  const [diskUsageBytes, setDiskUsageBytes] = useState(0);
  const [draft, setDraft] = useState<YoutubeDraftRecord | null>(null);
  const [videos, setVideos] = useState<YoutubeVideoRecord[]>(initialVideos);
  const [selectedVideoId, setSelectedVideoId] = useState<number | null>(
    initialVideos[0]?.id ?? null
  );

  // Upload progress state
  const [uploadingStatus, setUploadingStatus] = useState<{
    fileName: string;
    percent: number;
    fileIndex: number;
    totalFiles: number;
  } | null>(null);

  // AI Draft generation state
  const [draftAspectRatio, setDraftAspectRatio] =
    useState<YoutubeAspectRatio>("16:9");
  const [draftVoice, setDraftVoice] = useState<"female" | "male" | "none">(
    "female"
  );
  const [draftPrompt, setDraftPrompt] = useState("");
  const [draftModel, setDraftModel] = useState<string>(
    isGuest ? "gemini-3.5-flash-lite" : "gemini-4-hydrogen"
  );
  const [isGeneratingDraft, setIsGeneratingDraft] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [draftSavedNotice, setDraftSavedNotice] = useState(false);
  const [rewritingSceneId, setRewritingSceneId] = useState<string | null>(null);

  // Background Render Job state
  const [activeJob, setActiveJob] = useState<YoutubeRenderJobRecord | null>(
    null
  );
  const [isStartingRender, setIsStartingRender] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const maxVisualClips = isGuest ? 4 : 25;
  const maxFileMbLabel = isGuest ? "15MB" : "300MB";
  const hasAnyAiKey = hasGeminiApiKey || (!isGuest && isOpenAiConnected);

  const activeVideo =
    videos.find((v) => v.id === selectedVideoId) ?? videos[0] ?? null;

  // Initial load of Clip Bin, Draft, Videos & Active Render Job
  useEffect(() => {
    if (!isAuthenticated) {
      setIsLoadingStudio(false);
      return;
    }
    let cancelled = false;
    async function loadStudioState() {
      try {
        const res = await fetch(`/api/workspace/tasks/${taskId}/youtube/clips`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          clips?: YoutubeClipRecord[];
          bgmClips?: YoutubeClipRecord[];
          draft?: YoutubeDraftRecord | null;
          videos?: YoutubeVideoRecord[];
          latestJob?: YoutubeRenderJobRecord | null;
          renderEnv?: YoutubeRenderEnvironment | null;
          diskUsageBytes?: number;
        };
        if (cancelled) return;
        if (data.clips) setClips(data.clips);
        if (data.bgmClips) setBgmClips(data.bgmClips);
        if (data.draft) {
          setDraft(data.draft);
          setDraftAspectRatio(data.draft.aspectRatio);
          setDraftVoice(data.draft.voice);
        }
        if (data.videos) {
          setVideos(data.videos);
          if (data.videos[0] && !selectedVideoId) {
            setSelectedVideoId(data.videos[0].id);
          }
        }
        if (data.renderEnv) setRenderEnv(data.renderEnv);
        if (typeof data.diskUsageBytes === "number") {
          setDiskUsageBytes(data.diskUsageBytes);
        }
        if (
          data.latestJob &&
          (data.latestJob.status === "queued" ||
            data.latestJob.status === "running")
        ) {
          setActiveJob(data.latestJob);
        }
      } catch {
        // Non-blocking initial load error
      } finally {
        if (!cancelled) setIsLoadingStudio(false);
      }
    }
    void loadStudioState();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, isAuthenticated]);

  // Poll active background render job every 2s until done/error
  useEffect(() => {
    if (
      !activeJob ||
      (activeJob.status !== "queued" && activeJob.status !== "running")
    ) {
      return;
    }
    const timer = setInterval(() => {
      void (async () => {
        try {
          const res = await fetch(
            `/api/workspace/tasks/${taskId}/youtube/render?jobId=${encodeURIComponent(activeJob.id)}`
          );
          if (!res.ok) return;
          const data = (await res.json()) as {
            job?: YoutubeRenderJobRecord | null;
            video?: YoutubeVideoRecord | null;
          };
          if (data.job) {
            setActiveJob(data.job);
            if (data.job.status === "done" && data.video) {
              setVideos((prev) => {
                const exists = prev.some((v) => v.id === data.video!.id);
                return exists ? prev : [data.video!, ...prev];
              });
              setSelectedVideoId(data.video.id);
            }
            if (data.job.status === "error" && data.job.errorMessage) {
              setErrorMsg(data.job.errorMessage);
            }
          }
        } catch {
          // Retry on next tick
        }
      })();
    }, 2000);

    return () => clearInterval(timer);
  }, [activeJob, taskId]);

  async function handleCopy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setErrorMsg("클립보드 복사에 실패했습니다.");
    }
  }

  /**
   * Uploads one or more large files sequentially in 4MB chunks with live progress bar.
   */
  async function uploadFilesChunked(
    fileList: File[],
    mediaRole: "clip" | "bgm"
  ) {
    if (!isAuthenticated || fileList.length === 0) return;
    setErrorMsg(null);

    for (let fIdx = 0; fIdx < fileList.length; fIdx += 1) {
      const file = fileList[fIdx];
      const totalChunks = Math.max(1, Math.ceil(file.size / CHUNK_SIZE_BYTES));
      const uploadId = `u_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      for (let cIdx = 0; cIdx < totalChunks; cIdx += 1) {
        const start = cIdx * CHUNK_SIZE_BYTES;
        const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
        const chunkBlob = file.slice(start, end);

        setUploadingStatus({
          fileName: file.name,
          percent: Math.round((cIdx / totalChunks) * 100),
          fileIndex: fIdx + 1,
          totalFiles: fileList.length,
        });

        const formData = new FormData();
        formData.append("mediaRole", mediaRole);
        formData.append("uploadId", uploadId);
        formData.append("fileName", file.name);
        formData.append("mimeType", file.type || "");
        formData.append("totalSize", String(file.size));
        formData.append("chunkIndex", String(cIdx));
        formData.append("totalChunks", String(totalChunks));
        formData.append("chunk", chunkBlob, file.name);

        const res = await fetch(
          `/api/workspace/tasks/${taskId}/youtube/clips/upload`,
          { method: "POST", body: formData }
        );
        const data = (await res.json()) as {
          complete?: boolean;
          clip?: YoutubeClipRecord;
          diskUsageBytes?: number;
          error?: string;
        };

        if (!res.ok) {
          setErrorMsg(
            data.error ?? `"${file.name}" 업로드 중 오류가 발생했습니다.`
          );
          setUploadingStatus(null);
          return;
        }

        if (data.complete && data.clip) {
          if (mediaRole === "bgm") {
            setBgmClips((prev) => [...prev, data.clip!]);
            // Automatically select first uploaded BGM in draft if none selected
            setDraft((prev) =>
              prev && !prev.audioMix.bgmClipId
                ? {
                    ...prev,
                    audioMix: { ...prev.audioMix, bgmClipId: data.clip!.id },
                  }
                : prev
            );
          } else {
            setClips((prev) => [...prev, data.clip!]);
          }
          if (typeof data.diskUsageBytes === "number") {
            setDiskUsageBytes(data.diskUsageBytes);
          }
        }
      }
    }

    setUploadingStatus(null);
  }

  async function handleClipInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const incoming = Array.from(e.target.files ?? []);
    if (clipInputRef.current) clipInputRef.current.value = "";
    if (incoming.length === 0) return;
    await uploadFilesChunked(incoming, "clip");
  }

  async function handleBgmInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const incoming = Array.from(e.target.files ?? []);
    if (bgmInputRef.current) bgmInputRef.current.value = "";
    if (incoming.length === 0) return;
    await uploadFilesChunked(incoming, "bgm");
  }

  async function handleReorderClip(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= clips.length) return;
    const next = [...clips];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setClips(next);

    try {
      await fetch(`/api/workspace/tasks/${taskId}/youtube/clips`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reorder",
          clipIds: next.map((c) => c.id),
        }),
      });
    } catch {
      // Non-blocking reorder error
    }
  }

  async function handleDeleteClip(clipId: number, isBgm: boolean) {
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/workspace/tasks/${taskId}/youtube/clips`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clipId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        diskUsageBytes?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error ?? "클립 삭제에 실패했습니다.");
        return;
      }
      if (isBgm) {
        setBgmClips((prev) => prev.filter((c) => c.id !== clipId));
        setDraft((prev) =>
          prev && prev.audioMix.bgmClipId === clipId
            ? { ...prev, audioMix: { ...prev.audioMix, bgmClipId: null } }
            : prev
        );
      } else {
        setClips((prev) => prev.filter((c) => c.id !== clipId));
        setDraft((prev) =>
          prev
            ? {
                ...prev,
                scenes: prev.scenes.filter((s) => s.clipId !== clipId),
              }
            : prev
        );
      }
      if (typeof data.diskUsageBytes === "number") {
        setDiskUsageBytes(data.diskUsageBytes);
      }
    } catch {
      setErrorMsg("클립 삭제 요청 중 오류가 발생했습니다.");
    }
  }

  async function handleClearAllSourceClips() {
    if (
      !window.confirm(
        "서버에 보관된 원본 영상/사진/BGM 클립을 모두 삭제해 디스크 공간을 비울까요?\n(이미 완성된 최종 MP4 영상은 삭제되지 않고 유지됩니다.)"
      )
    ) {
      return;
    }
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/workspace/tasks/${taskId}/youtube/clips`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearAllSourceClips: true }),
      });
      if (res.ok) {
        setClips([]);
        setBgmClips([]);
        setDiskUsageBytes(0);
      }
    } catch {
      setErrorMsg("원본 클립 정리 중 오류가 발생했습니다.");
    }
  }

  async function handleGenerateAiDraft() {
    if (!isAuthenticated || clips.length === 0) return;
    setErrorMsg(null);
    setIsGeneratingDraft(true);
    try {
      const res = await fetch(`/api/workspace/tasks/${taskId}/youtube/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "generate",
          aspectRatio: draftAspectRatio,
          voice: draftVoice,
          prompt: draftPrompt,
          model: isGuest ? "gemini-3.5-flash-lite" : draftModel,
        }),
      });
      const data = (await res.json()) as {
        draft?: YoutubeDraftRecord;
        error?: string;
      };
      if (!res.ok || !data.draft) {
        setErrorMsg(data.error ?? "AI 스토리보드 초안 생성에 실패했습니다.");
        return;
      }
      setDraft(data.draft);
    } catch {
      setErrorMsg("AI 초안 생성 중 네트워크 오류가 발생했습니다.");
    } finally {
      setIsGeneratingDraft(false);
    }
  }

  function handleStartManualDraft() {
    if (clips.length === 0) return;
    const manualScenes: YoutubeEditableScene[] = clips.map((c, idx) => ({
      id: `scene_${c.id}_${idx}`,
      clipId: c.id,
      enabled: true,
      durationSec:
        c.mediaKind === "video"
          ? Math.min(15, Math.max(3, c.durationSec || 6))
          : 4,
      trimStartSec: c.trimStartSec || 0,
      trimEndSec: c.trimEndSec || 0,
      subtitle: `${taskTitle} #${idx + 1}`,
      narration: "",
      motion: c.mediaKind === "image" ? "zoom-in" : "static",
    }));
    setDraft({
      taskId,
      aspectRatio: draftAspectRatio,
      voice: draftVoice,
      audioMix: {
        ...INITIAL_AUDIO_MIX,
        bgmClipId: bgmClips[0]?.id ?? null,
      },
      subtitleStyle: { ...INITIAL_SUBTITLE_STYLE },
      seo: {
        videoTitle: taskTitle,
        description: `${taskTitle}\n\n#유튜브 #브이로그`,
        tags: ["유튜브", "브이로그"],
        thumbnailCopy: taskTitle.slice(0, 24),
      },
      scenes: manualScenes,
      modelUsed: "대표자 직접 구성",
      updatedAt: new Date().toISOString(),
    });
  }

  async function handleSaveDraft(silent = false): Promise<boolean> {
    if (!draft || !isAuthenticated) return false;
    setIsSavingDraft(true);
    if (!silent) setErrorMsg(null);
    try {
      const res = await fetch(`/api/workspace/tasks/${taskId}/youtube/draft`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aspectRatio: draft.aspectRatio,
          voice: draft.voice,
          audioMix: draft.audioMix,
          subtitleStyle: draft.subtitleStyle,
          seo: draft.seo,
          scenes: draft.scenes,
        }),
      });
      const data = (await res.json()) as {
        draft?: YoutubeDraftRecord;
        error?: string;
      };
      if (!res.ok || !data.draft) {
        if (!silent) setErrorMsg(data.error ?? "편집 내용 저장에 실패했습니다.");
        return false;
      }
      setDraft(data.draft);
      if (!silent) {
        setDraftSavedNotice(true);
        setTimeout(() => setDraftSavedNotice(false), 2000);
      }
      return true;
    } catch {
      if (!silent) setErrorMsg("편집 내용 저장 중 오류가 발생했습니다.");
      return false;
    } finally {
      setIsSavingDraft(false);
    }
  }

  async function handleRewriteSceneWithAi(scene: YoutubeEditableScene) {
    if (!draft || !isAuthenticated) return;
    const clip = clips.find((c) => c.id === scene.clipId);
    const instruction = window.prompt(
      "이 장면의 자막과 나레이션을 어떻게 바꿀까요? (예: 좀 더 감성적으로, 재치 있게, 짧고 강렬하게)",
      "좀 더 자연스럽고 몰입감 있게 다듬어 줘"
    );
    if (instruction === null) return;

    setRewritingSceneId(scene.id);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/workspace/tasks/${taskId}/youtube/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rewrite_scene",
          currentSubtitle: scene.subtitle,
          currentNarration: scene.narration,
          clipName: clip?.originalName ?? "클립",
          instruction,
          model: isGuest ? "gemini-3.5-flash-lite" : draftModel,
        }),
      });
      const data = (await res.json()) as {
        subtitle?: string;
        narration?: string;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error ?? "AI 문구 다듬기에 실패했습니다.");
        return;
      }
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              scenes: prev.scenes.map((s) =>
                s.id === scene.id
                  ? {
                      ...s,
                      subtitle: data.subtitle ?? s.subtitle,
                      narration: data.narration ?? s.narration,
                    }
                  : s
              ),
            }
          : prev
      );
    } catch {
      setErrorMsg("AI 문구 다듬기 요청 중 오류가 발생했습니다.");
    } finally {
      setRewritingSceneId(null);
    }
  }

  function updateScene(
    sceneId: string,
    patch: Partial<YoutubeEditableScene>
  ) {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            scenes: prev.scenes.map((s) =>
              s.id === sceneId ? { ...s, ...patch } : s
            ),
          }
        : prev
    );
  }

  function moveScene(idx: number, delta: -1 | 1) {
    setDraft((prev) => {
      if (!prev) return prev;
      const target = idx + delta;
      if (target < 0 || target >= prev.scenes.length) return prev;
      const next = [...prev.scenes];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return { ...prev, scenes: next };
    });
  }

  function updateAudioMix(patch: Partial<YoutubeAudioMixConfig>) {
    setDraft((prev) =>
      prev ? { ...prev, audioMix: { ...prev.audioMix, ...patch } } : prev
    );
  }

  function updateSubtitleStyle(patch: Partial<YoutubeSubtitleStyleConfig>) {
    setDraft((prev) =>
      prev
        ? { ...prev, subtitleStyle: { ...prev.subtitleStyle, ...patch } }
        : prev
    );
  }

  async function handleStartAsyncRender() {
    if (!draft || !isAuthenticated) return;
    setErrorMsg(null);
    setIsStartingRender(true);
    try {
      const res = await fetch(`/api/workspace/tasks/${taskId}/youtube/render`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aspectRatio: draft.aspectRatio,
          voice: draft.voice,
          audioMix: draft.audioMix,
          subtitleStyle: draft.subtitleStyle,
          seo: draft.seo,
          scenes: draft.scenes,
        }),
      });
      const data = (await res.json()) as {
        job?: YoutubeRenderJobRecord;
        renderEnv?: YoutubeRenderEnvironment;
        error?: string;
      };
      if (data.renderEnv) setRenderEnv(data.renderEnv);
      if (!res.ok || !data.job) {
        setErrorMsg(data.error ?? "렌더링 시작에 실패했습니다.");
        return;
      }
      setActiveJob(data.job);
    } catch {
      setErrorMsg("렌더링 요청 중 네트워크 오류가 발생했습니다.");
    } finally {
      setIsStartingRender(false);
    }
  }

  const isRenderRunning =
    activeJob?.status === "queued" || activeJob?.status === "running";

  const estimatedTotalSec = draft
    ? draft.scenes
        .filter((s) => s.enabled)
        .reduce((sum, s) => {
          const trimDur =
            s.trimEndSec > s.trimStartSec ? s.trimEndSec - s.trimStartSec : 0;
          return sum + (trimDur > 0 ? trimDur : s.durationSec);
        }, 0)
    : 0;

  const samplePreviewSubtitle =
    draft?.scenes.find((s) => s.enabled && s.subtitle.trim())?.subtitle ||
    "여행의 하이라이트, 지금 시작합니다!";

  return (
    <div className="mt-5 space-y-5">
      {/* Top Engine & Disk Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0d1016] px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] font-semibold text-rose-300">
            YOUTUBE STUDIO PRO
          </span>
          {renderEnv && (
            <>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  renderEnv.ffmpegAvailable
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "bg-amber-500/20 text-amber-200"
                }`}
              >
                ffmpeg: {renderEnv.ffmpegAvailable ? "준비됨" : "미설치"}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  renderEnv.edgeTtsAvailable
                    ? "bg-emerald-500/20 text-emerald-200"
                    : "bg-white/10 text-zinc-400"
                }`}
              >
                무료 AI 음성:{" "}
                {renderEnv.edgeTtsAvailable ? "준비됨" : "미설치"}
              </span>
            </>
          )}
          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-zinc-300">
            <HardDrive className="h-3 w-3 text-sky-300" />
            보관함 {formatBytes(diskUsageBytes)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {renderEnv &&
            (!renderEnv.ffmpegAvailable || !renderEnv.edgeTtsAvailable) && (
              <button
                type="button"
                onClick={() => void handleCopy(renderEnv.installHint, "install")}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 font-mono text-[10px] text-amber-200 hover:bg-amber-500/20"
              >
                {copiedKey === "install" ? (
                  <Check className="h-3 w-3 text-emerald-300" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>
                  {copiedKey === "install"
                    ? "설치 명령 복사됨"
                    : "서버 ffmpeg 설치 복사"}
                </span>
              </button>
            )}
          {(clips.length > 0 || bgmClips.length > 0) && isAuthenticated && (
            <button
              type="button"
              disabled={isRenderRunning}
              onClick={() => void handleClearAllSourceClips()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200 disabled:opacity-40"
              title="완성된 MP4는 남기고, 용량이 큰 원본 클립/BGM 파일만 서버에서 삭제합니다."
            >
              <Trash2 className="h-3 w-3" />
              <span>원본 클립 정리</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-red-400/30 bg-red-500/10 p-3.5 text-xs text-red-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* STEP 1: Chunked Large Clip Bin + BGM Library */}
      <section className="no-print space-y-4 rounded-2xl border border-rose-400/25 bg-gradient-to-br from-rose-500/[0.07] to-[#0d1015] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <span className="rounded-md bg-rose-500/25 px-2 py-0.5 font-mono text-[11px] text-rose-200">
                STEP 1
              </span>
              <span>여행 영상 · 사진 클립 보관함 &amp; 배경음악(BGM)</span>
            </h3>
            <p className="mt-1 text-[11px] text-zinc-400">
              큰 스마트폰 여행 영상도 4MB씩 분할 업로드됩니다 (파일당 최대{" "}
              <strong className="text-zinc-200">{maxFileMbLabel}</strong> · 최대{" "}
              {maxVisualClips}개). 올려둔 클립은 삭제 전까지 유지되어 자막·순서를
              고쳐 몇 번이든 다시 렌더링할 수 있습니다.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={clipInputRef}
              type="file"
              multiple
              accept="video/mp4,video/quicktime,video/webm,video/x-matroska,image/jpeg,image/png,image/webp"
              onChange={(e) => void handleClipInputChange(e)}
              disabled={Boolean(uploadingStatus) || isRenderRunning}
              className="hidden"
            />
            <button
              type="button"
              disabled={
                Boolean(uploadingStatus) ||
                isRenderRunning ||
                clips.length >= maxVisualClips
              }
              onClick={() => clipInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-rose-400 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>
                영상 · 사진 올리기 ({clips.length}/{maxVisualClips})
              </span>
            </button>

            <input
              ref={bgmInputRef}
              type="file"
              accept="audio/mpeg,audio/mp4,audio/wav,audio/aac,audio/ogg,.mp3,.m4a,.wav,.aac"
              onChange={(e) => void handleBgmInputChange(e)}
              disabled={Boolean(uploadingStatus) || isRenderRunning}
              className="hidden"
            />
            <button
              type="button"
              disabled={Boolean(uploadingStatus) || isRenderRunning}
              onClick={() => bgmInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/35 bg-violet-500/15 px-3 py-2 text-xs font-semibold text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-50"
            >
              <Music className="h-3.5 w-3.5" />
              <span>BGM 추가 ({bgmClips.length})</span>
            </button>
          </div>
        </div>

        {/* Live Chunk Upload Progress Bar */}
        {uploadingStatus && (
          <div className="space-y-1.5 rounded-xl border border-sky-400/30 bg-sky-500/10 p-3 text-xs">
            <div className="flex items-center justify-between text-sky-100">
              <span className="flex items-center gap-1.5 font-medium">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                분할 업로드 중 ({uploadingStatus.fileIndex}/
                {uploadingStatus.totalFiles}): {uploadingStatus.fileName}
              </span>
              <span className="font-mono font-semibold">
                {uploadingStatus.percent}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-black/50">
              <div
                className="h-full rounded-full bg-sky-400 transition-all duration-200"
                style={{ width: `${Math.max(4, uploadingStatus.percent)}%` }}
              />
            </div>
          </div>
        )}

        {/* Uploaded Visual Clips List */}
        {isLoadingStudio ? (
          <div className="flex items-center gap-2 py-4 text-xs text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>보관함 불러오는 중...</span>
          </div>
        ) : clips.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-black/25 p-6 text-center text-xs text-zinc-400">
            아직 업로드된 여행 영상이나 사진이 없습니다. 위{" "}
            <strong className="text-rose-200">[영상 · 사진 올리기]</strong>{" "}
            버튼으로 여러 클립을 한 번에 올려 보세요.
          </div>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {clips.map((clip, idx) => (
              <div
                key={clip.id}
                className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/40 p-2.5 text-xs"
              >
                <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-zinc-900">
                  {clip.thumbFileName || clip.mediaKind === "image" ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={`/api/workspace/tasks/${taskId}/youtube/clips/${clip.id}/thumb`}
                      alt={clip.originalName}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-500">
                      <Film className="h-5 w-5" />
                    </div>
                  )}
                  <span className="absolute left-1 top-1 rounded bg-black/75 px-1 py-0.5 font-mono text-[9px] text-rose-200">
                    #{idx + 1}
                  </span>
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <p className="truncate font-medium text-zinc-100">
                    {clip.originalName}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-zinc-400">
                    <span className="inline-flex items-center gap-0.5 rounded bg-white/8 px-1.5 py-0.5">
                      {clip.mediaKind === "video" ? (
                        <Film className="h-2.5 w-2.5 text-sky-300" />
                      ) : (
                        <ImageIcon className="h-2.5 w-2.5 text-emerald-300" />
                      )}
                      {clip.mediaKind === "video" ? "영상" : "사진"}
                    </span>
                    <span>{clip.durationSec}초</span>
                    <span>{formatBytes(clip.sizeBytes)}</span>
                    {clip.hasAudio && (
                      <span className="text-emerald-300">음성포함</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void handleReorderClip(idx, -1)}
                    className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-25"
                    title="앞으로 이동"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === clips.length - 1}
                    onClick={() => void handleReorderClip(idx, 1)}
                    className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-25"
                    title="뒤로 이동"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteClip(clip.id, false)}
                    className="rounded p-1 text-zinc-500 hover:bg-red-500/15 hover:text-red-300"
                    title="클립 삭제"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Uploaded BGM Tracks */}
        {bgmClips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-violet-200">
              <Music className="h-3.5 w-3.5" />
              보관 중인 BGM:
            </span>
            {bgmClips.map((bgm) => (
              <span
                key={bgm.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/15 px-2.5 py-1 text-[11px] text-violet-100"
              >
                <span className="max-w-[180px] truncate">
                  {bgm.originalName}
                </span>
                <span className="text-[10px] opacity-75">
                  ({Math.round(bgm.durationSec)}초)
                </span>
                <button
                  type="button"
                  onClick={() => void handleDeleteClip(bgm.id, true)}
                  className="text-violet-300 hover:text-red-300"
                  title="BGM 삭제"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </section>

      {/* STEP 2: AI Storyboard Draft Generator */}
      <section className="no-print space-y-3 rounded-2xl border border-white/12 bg-[#101218] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <span className="rounded-md bg-sky-500/20 px-2 py-0.5 font-mono text-[11px] text-sky-200">
                STEP 2
              </span>
              <span>AI 스토리보드 · 제목 · 자막 초안 만들기</span>
            </h3>
            <p className="mt-1 text-[11px] text-zinc-400">
              바로 MP4를 굳히지 않고, AI가 클립 썸네일을 보고 제목·자막·나레이션
              초안을 먼저 제안합니다. 초안을 보고 아래 STEP 3에서 대표님이 직접
              수정하실 수 있습니다.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {/* Aspect Ratio */}
          <div className="inline-flex rounded-xl border border-white/12 bg-black/40 p-0.5">
            <button
              type="button"
              onClick={() => {
                setDraftAspectRatio("16:9");
                setDraft((p) => (p ? { ...p, aspectRatio: "16:9" } : p));
              }}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${
                draftAspectRatio === "16:9"
                  ? "bg-rose-500/25 text-rose-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              16:9 유튜브 롱폼 (여행 브이로그)
            </button>
            <button
              type="button"
              onClick={() => {
                setDraftAspectRatio("9:16");
                setDraft((p) => (p ? { ...p, aspectRatio: "9:16" } : p));
              }}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${
                draftAspectRatio === "9:16"
                  ? "bg-rose-500/25 text-rose-100"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              9:16 유튜브 쇼츠
            </button>
          </div>

          {/* CEO Free vs Paid AI Model for Draft */}
          {!isGuest && (
            <div className="inline-flex rounded-xl border border-white/12 bg-black/40 p-0.5">
              <button
                type="button"
                onClick={() => setDraftModel("gemini-4-hydrogen")}
                className={`rounded-lg px-2.5 py-1.5 font-medium transition ${
                  draftModel !== "provider:openai"
                    ? "bg-emerald-500/20 text-emerald-100"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                🆓 무료 Gemini
              </button>
              <button
                type="button"
                disabled={!isOpenAiConnected}
                onClick={() => setDraftModel("provider:openai")}
                className={`rounded-lg px-2.5 py-1.5 font-medium transition disabled:opacity-40 ${
                  draftModel === "provider:openai"
                    ? "bg-amber-400/25 text-amber-100"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                💎 유료 ChatGPT
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={draftPrompt}
            onChange={(e) => setDraftPrompt(e.target.value)}
            disabled={isGeneratingDraft}
            placeholder="원하는 분위기·컨셉을 적어 주세요 (예: 제주도 2박3일 가족여행 브이로그, 따뜻하고 유쾌한 자막 톤)"
            className="flex-1 rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-sky-400/60 focus:outline-none"
          />
          <button
            type="button"
            disabled={
              isGeneratingDraft || clips.length === 0 || !hasAnyAiKey
            }
            onClick={() => void handleGenerateAiDraft()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            {isGeneratingDraft ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>AI 초안 작성 중...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {draft ? "AI 초안 새로 만들기" : "AI 스토리보드 초안 만들기"}
                </span>
              </>
            )}
          </button>
          {!draft && clips.length > 0 && (
            <button
              type="button"
              onClick={handleStartManualDraft}
              className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
            >
              직접 작성 시작
            </button>
          )}
        </div>
      </section>

      {/* STEP 3: Interactive Human-in-the-Loop Editor (SEO + Audio Mix + Subtitle Style + Scene Cards) */}
      {draft && (
        <section className="no-print space-y-5 rounded-2xl border border-emerald-400/25 bg-[#0e1117] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-mono text-[11px] text-emerald-200">
                  STEP 3
                </span>
                <span>대표님 직접 편집 · 제목 / 자막 / 오디오 / 스타일</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                포함된 장면 {draft.scenes.filter((s) => s.enabled).length}개 ·
                예상 총 길이{" "}
                <strong className="text-emerald-200">
                  약 {Math.round(estimatedTotalSec)}초
                </strong>{" "}
                · 수정 후 바로 최종 MP4로 렌더링됩니다.
              </p>
            </div>

            <button
              type="button"
              disabled={isSavingDraft}
              onClick={() => void handleSaveDraft(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-1.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/25 disabled:opacity-50"
            >
              {isSavingDraft ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : draftSavedNotice ? (
                <Check className="h-3.5 w-3.5 text-emerald-300" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{draftSavedNotice ? "저장됨!" : "편집 내용 저장"}</span>
            </button>
          </div>

          {/* 3A. Editable Title & YouTube SEO */}
          <div className="grid gap-3 rounded-xl border border-white/10 bg-black/35 p-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-zinc-300">
                유튜브 영상 제목 (직접 수정 가능)
              </label>
              <input
                type="text"
                value={draft.seo.videoTitle}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    seo: { ...draft.seo, videoTitle: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-white/12 bg-[#0b0d12] px-3 py-2 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-zinc-300">
                썸네일 핵심 문구
              </label>
              <input
                type="text"
                value={draft.seo.thumbnailCopy}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    seo: { ...draft.seo, thumbnailCopy: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-white/12 bg-[#0b0d12] px-3 py-2 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-zinc-300">
                유튜브 설명란
              </label>
              <textarea
                rows={2}
                value={draft.seo.description}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    seo: { ...draft.seo, description: e.target.value },
                  })
                }
                className="w-full resize-none rounded-lg border border-white/12 bg-[#0b0d12] px-3 py-2 text-xs text-zinc-200 focus:border-emerald-400/60 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-zinc-300">
                해시태그 (쉼표로 구분)
              </label>
              <input
                type="text"
                value={draft.seo.tags.join(", ")}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    seo: {
                      ...draft.seo,
                      tags: e.target.value
                        .split(",")
                        .map((t) => t.trim().replace(/^#/, ""))
                        .filter(Boolean),
                    },
                  })
                }
                className="w-full rounded-lg border border-white/12 bg-[#0b0d12] px-3 py-2 text-xs text-zinc-200 focus:border-emerald-400/60 focus:outline-none"
              />
            </div>
          </div>

          {/* 3B. Audio Mixer (Original Audio + AI Narration + BGM) & Subtitle Style Studio */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Audio Mixer Panel */}
            <div className="space-y-3 rounded-xl border border-violet-400/20 bg-violet-500/[0.04] p-4 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-violet-200">
                <Sliders className="h-3.5 w-3.5" />
                <span>오디오 믹서 (원본 소리 · AI 나레이션 · BGM)</span>
              </p>

              {/* Original travel clip audio */}
              <div className="space-y-1.5 rounded-lg border border-white/8 bg-black/35 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-300">여행 영상 원본 소리</span>
                  <select
                    value={draft.audioMix.originalAudioMode}
                    onChange={(e) =>
                      updateAudioMix({
                        originalAudioMode: e.target
                          .value as YoutubeOriginalAudioMode,
                      })
                    }
                    className="rounded border border-white/10 bg-[#101217] px-2 py-0.5 text-[11px] text-white"
                  >
                    <option value="duck">나레이션 중 작게 유지 (추천)</option>
                    <option value="full">원본 현장음 그대로</option>
                    <option value="mute">원본 소리 음소거</option>
                  </select>
                </div>
                {draft.audioMix.originalAudioMode !== "mute" && (
                  <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                    <span>볼륨</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={draft.audioMix.originalVolume}
                      onChange={(e) =>
                        updateAudioMix({
                          originalVolume: Number(e.target.value),
                        })
                      }
                      className="flex-1 accent-violet-400"
                    />
                    <span className="w-8 text-right font-mono text-zinc-200">
                      {draft.audioMix.originalVolume}%
                    </span>
                  </div>
                )}
              </div>

              {/* AI Narration */}
              <div className="space-y-1.5 rounded-lg border border-white/8 bg-black/35 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <Volume2 className="h-3.5 w-3.5 text-sky-300" />
                    AI 나레이션 성우
                  </span>
                  <select
                    value={draft.voice}
                    onChange={(e) => {
                      const v = e.target.value as "female" | "male" | "none";
                      setDraftVoice(v);
                      setDraft({ ...draft, voice: v });
                    }}
                    className="rounded border border-white/10 bg-[#101217] px-2 py-0.5 text-[11px] text-white"
                  >
                    <option value="female">한국어 여성 (서현 · 무료)</option>
                    <option value="male">한국어 남성 (인준 · 무료)</option>
                    <option value="none">AI 나레이션 끄기 (자막/원본음)</option>
                  </select>
                </div>
                {draft.voice !== "none" && (
                  <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                    <span>볼륨</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={draft.audioMix.narrationVolume}
                      onChange={(e) =>
                        updateAudioMix({
                          narrationVolume: Number(e.target.value),
                        })
                      }
                      className="flex-1 accent-sky-400"
                    />
                    <span className="w-8 text-right font-mono text-zinc-200">
                      {draft.audioMix.narrationVolume}%
                    </span>
                  </div>
                )}
              </div>

              {/* Background Music (BGM) */}
              <div className="space-y-1.5 rounded-lg border border-white/8 bg-black/35 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <Music className="h-3.5 w-3.5 text-violet-300" />
                    배경음악 (BGM)
                  </span>
                  <select
                    value={draft.audioMix.bgmClipId ?? ""}
                    onChange={(e) =>
                      updateAudioMix({
                        bgmClipId: e.target.value
                          ? Number(e.target.value)
                          : null,
                      })
                    }
                    className="max-w-[200px] rounded border border-white/10 bg-[#101217] px-2 py-0.5 text-[11px] text-white"
                  >
                    <option value="">BGM 없음</option>
                    {bgmClips.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.originalName} ({Math.round(b.durationSec)}초)
                      </option>
                    ))}
                  </select>
                </div>
                {draft.audioMix.bgmClipId ? (
                  <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                    <span>BGM 볼륨</span>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      value={draft.audioMix.bgmVolume}
                      onChange={(e) =>
                        updateAudioMix({ bgmVolume: Number(e.target.value) })
                      }
                      className="flex-1 accent-violet-400"
                    />
                    <span className="w-8 text-right font-mono text-zinc-200">
                      {draft.audioMix.bgmVolume}%
                    </span>
                  </div>
                ) : (
                  <p className="text-[10px] text-zinc-500">
                    STEP 1에서 [BGM 추가]로 MP3/M4A 음원을 올리면 자동 반복·페이드아웃
                    믹싱됩니다.
                  </p>
                )}
              </div>
            </div>

            {/* Subtitle Style & Position Panel + Live Preview */}
            <div className="space-y-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.04] p-4 text-xs">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-1.5 font-semibold text-amber-200">
                  <Type className="h-3.5 w-3.5" />
                  <span>자막 스타일 · 위치 · 색상 조절</span>
                </p>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-200">
                  <input
                    type="checkbox"
                    checked={draft.subtitleStyle.enabled}
                    onChange={(e) =>
                      updateSubtitleStyle({ enabled: e.target.checked })
                    }
                    className="accent-amber-400"
                  />
                  <span>영상에 자막 굽기</span>
                </label>
              </div>

              {draft.subtitleStyle.enabled && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                      <span className="text-[10px] text-zinc-400">프리셋</span>
                      <select
                        value={draft.subtitleStyle.preset}
                        onChange={(e) => {
                          const preset = e.target
                            .value as YoutubeSubtitlePreset;
                          updateSubtitleStyle({
                            preset,
                            bgBox: preset === "box",
                            textColor:
                              preset === "shorts-bold" ? "#FFE066" : "#FFFFFF",
                          });
                        }}
                        className="w-full rounded-lg border border-white/10 bg-[#101217] px-2.5 py-1.5 text-[11px] text-white"
                      >
                        <option value="clean">깔끔 외곽선 (기본)</option>
                        <option value="box">반투명 블랙 박스</option>
                        <option value="shorts-bold">쇼츠 굵은 강조</option>
                        <option value="cinema">감성 시네마</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[10px] text-zinc-400">위치</span>
                      <select
                        value={draft.subtitleStyle.position}
                        onChange={(e) =>
                          updateSubtitleStyle({
                            position: e.target
                              .value as YoutubeSubtitlePosition,
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-[#101217] px-2.5 py-1.5 text-[11px] text-white"
                      >
                        <option value="bottom">하단 (추천)</option>
                        <option value="middle">화면 중앙</option>
                        <option value="top">상단</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[10px] text-zinc-400">글자 크기</span>
                      <select
                        value={draft.subtitleStyle.fontSize}
                        onChange={(e) =>
                          updateSubtitleStyle({
                            fontSize: e.target.value as YoutubeSubtitleSize,
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-[#101217] px-2.5 py-1.5 text-[11px] text-white"
                      >
                        <option value="sm">작게</option>
                        <option value="md">보통 (추천)</option>
                        <option value="lg">크게 (쇼츠 강조)</option>
                      </select>
                    </label>

                    <div className="space-y-1">
                      <span className="text-[10px] text-zinc-400">
                        글자 색상
                      </span>
                      <div className="flex items-center gap-1.5 pt-1">
                        {SUBTITLE_COLOR_SWATCHES.map((sw) => (
                          <button
                            key={sw.hex}
                            type="button"
                            onClick={() =>
                              updateSubtitleStyle({ textColor: sw.hex })
                            }
                            title={sw.label}
                            className={`h-6 w-6 rounded-full border-2 transition ${
                              draft.subtitleStyle.textColor.toUpperCase() ===
                              sw.hex
                                ? "scale-110 border-white"
                                : "border-white/25 opacity-75 hover:opacity-100"
                            }`}
                            style={{ backgroundColor: sw.hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Live Subtitle Style Miniature Preview */}
                  <div
                    className={`relative flex h-24 w-full flex-col overflow-hidden rounded-lg border border-white/12 bg-gradient-to-br from-slate-800 via-zinc-900 to-black px-3 py-2 ${
                      draft.subtitleStyle.position === "top"
                        ? "justify-start"
                        : draft.subtitleStyle.position === "middle"
                          ? "justify-center"
                          : "justify-end"
                    }`}
                  >
                    <span className="pointer-events-none absolute right-2 top-1 font-mono text-[9px] text-zinc-500">
                      자막 스타일 미리보기 ({draft.aspectRatio})
                    </span>
                    <div className="text-center">
                      <span
                        className={`inline-block break-keep rounded px-2 py-0.5 leading-snug ${
                          draft.subtitleStyle.fontSize === "sm"
                            ? "text-xs"
                            : draft.subtitleStyle.fontSize === "lg"
                              ? "text-base"
                              : "text-sm"
                        } ${
                          draft.subtitleStyle.preset === "cinema"
                            ? "font-normal tracking-wide"
                            : "font-bold"
                        }`}
                        style={{
                          color: draft.subtitleStyle.textColor,
                          backgroundColor:
                            draft.subtitleStyle.bgBox ||
                            draft.subtitleStyle.preset === "box"
                              ? "rgba(0, 0, 0, 0.72)"
                              : "transparent",
                          textShadow:
                            draft.subtitleStyle.bgBox ||
                            draft.subtitleStyle.preset === "box"
                              ? "none"
                              : "0 2px 4px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,1)",
                        }}
                      >
                        {samplePreviewSubtitle}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* 3C. Scene-by-Scene Editable Storyboard Cards */}
          <div className="space-y-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              <Scissors className="h-3.5 w-3.5 text-emerald-300" />
              <span>
                장면별 자막 · 나레이션 · 구간(트림) 직접 편집 (
                {draft.scenes.length}개 장면)
              </span>
            </p>

            <div className="space-y-2.5">
              {draft.scenes.map((scene, idx) => {
                const clip = clips.find((c) => c.id === scene.clipId);
                const isVideo = clip?.mediaKind === "video";
                return (
                  <div
                    key={scene.id}
                    className={`rounded-xl border p-3.5 text-xs transition ${
                      scene.enabled
                        ? "border-white/12 bg-black/40"
                        : "border-white/6 bg-black/20 opacity-50"
                    }`}
                  >
                    <div className="flex flex-wrap items-start gap-3">
                      {/* Scene Thumbnail + Controls */}
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={scene.enabled}
                          onChange={(e) =>
                            updateScene(scene.id, { enabled: e.target.checked })
                          }
                          className="h-4 w-4 accent-emerald-400"
                          title="이 장면을 최종 영상에 포함"
                        />
                        <div className="relative h-14 w-20 overflow-hidden rounded-lg border border-white/10 bg-zinc-900">
                          {clip &&
                          (clip.thumbFileName || clip.mediaKind === "image") ? (
                            /* eslint-disable-next-line @next/next/no-img-element */
                            <img
                              src={`/api/workspace/tasks/${taskId}/youtube/clips/${clip.id}/thumb`}
                              alt={clip.originalName}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-zinc-500">
                              <Film className="h-4 w-4" />
                            </div>
                          )}
                          <span className="absolute left-1 top-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] text-emerald-200">
                            S{idx + 1}
                          </span>
                        </div>
                      </div>

                      {/* Editable Subtitle, Narration & Trim */}
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="truncate font-medium text-zinc-200">
                            {clip?.originalName ?? `클립 #${scene.clipId}`}
                            {clip && (
                              <span className="ml-1.5 text-[10px] text-zinc-500">
                                (원본 {clip.durationSec}초)
                              </span>
                            )}
                          </span>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {isVideo && (
                              <>
                                <label className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-300">
                                  <span>시작(초)</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step={0.5}
                                    value={scene.trimStartSec}
                                    onChange={(e) =>
                                      updateScene(scene.id, {
                                        trimStartSec: Math.max(
                                          0,
                                          Number(e.target.value) || 0
                                        ),
                                      })
                                    }
                                    className="w-12 rounded bg-black/60 px-1 text-right font-mono text-white"
                                  />
                                </label>
                                <label className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-300">
                                  <span>끝(초)</span>
                                  <input
                                    type="number"
                                    min={0}
                                    step={0.5}
                                    value={scene.trimEndSec}
                                    onChange={(e) =>
                                      updateScene(scene.id, {
                                        trimEndSec: Math.max(
                                          0,
                                          Number(e.target.value) || 0
                                        ),
                                      })
                                    }
                                    className="w-12 rounded bg-black/60 px-1 text-right font-mono text-white"
                                  />
                                </label>
                              </>
                            )}
                            <label className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-300">
                              <span>길이(초)</span>
                              <input
                                type="number"
                                min={1.5}
                                max={60}
                                step={0.5}
                                value={scene.durationSec}
                                onChange={(e) =>
                                  updateScene(scene.id, {
                                    durationSec: Math.max(
                                      1.5,
                                      Math.min(60, Number(e.target.value) || 4)
                                    ),
                                  })
                                }
                                className="w-12 rounded bg-black/60 px-1 text-right font-mono text-white"
                              />
                            </label>

                            <button
                              type="button"
                              disabled={
                                rewritingSceneId === scene.id || !hasAnyAiKey
                              }
                              onClick={() =>
                                void handleRewriteSceneWithAi(scene)
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[10px] font-medium text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
                            >
                              {rewritingSceneId === scene.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Wand2 className="h-3 w-3" />
                              )}
                              <span>AI 다듬기</span>
                            </button>

                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveScene(idx, -1)}
                              className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-25"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === draft.scenes.length - 1}
                              onClick={() => moveScene(idx, 1)}
                              className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-25"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-2">
                          <div>
                            <span className="text-[10px] text-zinc-500">
                              화면 자막 (비워두면 이 장면 자막 숨김)
                            </span>
                            <input
                              type="text"
                              value={scene.subtitle}
                              onChange={(e) =>
                                updateScene(scene.id, {
                                  subtitle: e.target.value,
                                })
                              }
                              placeholder="화면에 표시할 자막 문구..."
                              className="mt-0.5 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
                            />
                          </div>
                          <div>
                            <span className="text-[10px] text-zinc-500">
                              AI 나레이션 대본
                            </span>
                            <input
                              type="text"
                              value={scene.narration}
                              onChange={(e) =>
                                updateScene(scene.id, {
                                  narration: e.target.value,
                                })
                              }
                              placeholder="AI 성우가 읽을 나레이션 (비워두면 무음)..."
                              className="mt-0.5 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-400/60 focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* STEP 4 Trigger: Async Background Render Button + Real-Time Progress */}
          <div className="space-y-3 border-t border-white/10 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-zinc-400">
                <strong className="text-white">STEP 4 · 최종 MP4 렌더링</strong>
                <p className="mt-0.5 text-[11px]">
                  오라클 서버 백그라운드에서 안전하게 렌더링됩니다. 긴 여행 영상도
                  브라우저 끊김 없이 진행률이 실시간 표시됩니다.
                </p>
              </div>
              <button
                type="button"
                disabled={
                  isStartingRender ||
                  isRenderRunning ||
                  (renderEnv !== null && !renderEnv.ffmpegAvailable)
                }
                onClick={() => void handleStartAsyncRender()}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 px-5 py-3 text-sm font-bold text-zinc-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isStartingRender || isRenderRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>백그라운드 렌더링 진행 중...</span>
                  </>
                ) : (
                  <>
                    <Clapperboard className="h-4 w-4" />
                    <span>수정한 내용으로 최종 MP4 렌더링</span>
                  </>
                )}
              </button>
            </div>

            {activeJob && (
              <div
                className={`space-y-2 rounded-xl border p-3.5 text-xs ${
                  activeJob.status === "done"
                    ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-100"
                    : activeJob.status === "error"
                      ? "border-red-400/35 bg-red-500/10 text-red-200"
                      : "border-amber-400/35 bg-amber-500/10 text-amber-100"
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-medium">
                  <span className="flex items-center gap-1.5">
                    {isRenderRunning && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {activeJob.status === "done" && (
                      <Check className="h-4 w-4 text-emerald-300" />
                    )}
                    {activeJob.stage}
                  </span>
                  <span className="font-mono font-bold">
                    {activeJob.progress}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/50">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      activeJob.status === "done"
                        ? "bg-emerald-400"
                        : activeJob.status === "error"
                          ? "bg-red-400"
                          : "bg-amber-400"
                    }`}
                    style={{ width: `${Math.max(4, activeJob.progress)}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Finished Videos Gallery & YouTube Upload Pack */}
      {videos.length > 0 && activeVideo && (
        <section className="space-y-4 rounded-2xl border border-white/12 bg-[#0c0e13] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {videos.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSelectedVideoId(v.id)}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-medium transition ${
                    v.id === activeVideo.id
                      ? "border-rose-400/50 bg-rose-500/20 text-rose-100"
                      : "border-white/10 bg-white/5 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  v{v.version} ({v.aspectRatio} · {v.durationSec}s)
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeVideo.status === "ready" && activeVideo.fileName && (
                <a
                  href={`/api/workspace/tasks/${taskId}/youtube/${activeVideo.id}?download=1`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>MP4 영상 다운로드</span>
                </a>
              )}
              <a
                href={`/api/workspace/tasks/${taskId}/youtube/${activeVideo.id}?format=srt`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-white/10"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>SRT 자막 다운로드</span>
              </a>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-6">
              {activeVideo.status === "ready" && activeVideo.fileName ? (
                <div className="overflow-hidden rounded-2xl border border-white/12 bg-black">
                  <video
                    key={activeVideo.id}
                    controls
                    playsInline
                    className={`mx-auto w-full bg-black ${
                      activeVideo.aspectRatio === "9:16"
                        ? "max-h-[520px] max-w-[300px]"
                        : "aspect-video"
                    }`}
                    src={`/api/workspace/tasks/${taskId}/youtube/${activeVideo.id}`}
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs text-amber-100">
                  {activeVideo.errorMessage || "영상을 재생할 수 없습니다."}
                </div>
              )}
            </div>

            <div className="space-y-3 lg:col-span-6">
              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-rose-200">
                    유튜브 업로드 SEO 패키지 (복사해 바로 업로드)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        `${activeVideo.seo.videoTitle}\n\n${activeVideo.seo.description}\n\n${activeVideo.seo.tags.map((t) => `#${t}`).join(" ")}`,
                        "seo_all"
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-white/12 bg-white/5 px-2 py-1 text-[11px] text-zinc-200 hover:bg-white/10"
                  >
                    {copiedKey === "seo_all" ? (
                      <Check className="h-3 w-3 text-emerald-300" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === "seo_all" ? "복사됨" : "전체 복사"}</span>
                  </button>
                </div>
                <p className="font-semibold text-white">
                  {activeVideo.seo.videoTitle}
                </p>
                <p className="whitespace-pre-wrap text-zinc-300">
                  {activeVideo.seo.description}
                </p>
                <div className="flex flex-wrap gap-1 pt-1">
                  {activeVideo.seo.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-white/8 px-2 py-0.5 text-[10px] text-zinc-300"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
