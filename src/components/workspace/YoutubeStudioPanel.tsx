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
  ExternalLink,
  FileText,
  Film,
  HardDrive,
  Image as ImageIcon,
  Link2,
  Loader2,
  Mic,
  Music,
  Play,
  Save,
  Scissors,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Type,
  Upload,
  Video,
  Volume2,
  VolumeX,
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
  YoutubeSharedBgmRecord,
  YoutubeSubtitlePosition,
  YoutubeSubtitlePreset,
  YoutubeSubtitleSize,
  YoutubeSubtitleStyleConfig,
  YoutubeTransitionStyle,
  YoutubeVideoRecord,
  YoutubeVoiceId,
} from "@/lib/db";
import type { YoutubeRenderEnvironment } from "@/lib/youtube-studio";

const INITIAL_AUDIO_MIX: YoutubeAudioMixConfig = {
  originalAudioMode: "duck",
  originalVolume: 35,
  narrationVolume: 100,
  bgmClipId: null,
  sharedBgmId: null,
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
  fontFamily: "auto",
  headerEnabled: false,
  headerText: "",
  rhythmicSplit: true,
  transition: "fade",
};

const CHUNK_SIZE_BYTES = 4 * 1024 * 1024; // 4MB chunks for safe 300MB+ video uploads

const SUBTITLE_COLOR_SWATCHES = [
  { hex: "#FFFFFF", label: "화이트" },
  { hex: "#FFE066", label: "옐로우" },
  { hex: "#6EE7B7", label: "민트" },
  { hex: "#7DD3FC", label: "스카이" },
] as const;

interface YoutubeOAuthStatus {
  envConfigured: boolean;
  connected: boolean;
  channelTitle: string | null;
  channelHandle: string | null;
  redirectUri?: string;
}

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
  const sharedBgmInputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);

  const [isLoadingStudio, setIsLoadingStudio] = useState(true);
  const [renderEnv, setRenderEnv] = useState<YoutubeRenderEnvironment | null>(
    initialRenderEnv
  );
  const [clips, setClips] = useState<YoutubeClipRecord[]>([]);
  const [bgmClips, setBgmClips] = useState<YoutubeClipRecord[]>([]);
  const [sharedBgms, setSharedBgms] = useState<YoutubeSharedBgmRecord[]>([]);
  const [playingBgmId, setPlayingBgmId] = useState<number | null>(null);
  const [isUploadingSharedBgm, setIsUploadingSharedBgm] = useState(false);

  const [diskUsageBytes, setDiskUsageBytes] = useState(0);
  const [draft, setDraft] = useState<YoutubeDraftRecord | null>(null);
  const [videos, setVideos] = useState<YoutubeVideoRecord[]>(initialVideos);
  const [selectedVideoId, setSelectedVideoId] = useState<number | null>(
    initialVideos[0]?.id ?? null
  );

  // Direct Mic Recording state
  const [recordingSceneId, setRecordingSceneId] = useState<string | null>(null);
  const [uploadingVoiceSceneId, setUploadingVoiceSceneId] = useState<
    string | null
  >(null);

  // YouTube OAuth & Direct Publish state (CEO-only)
  const [ytOAuth, setYtOAuth] = useState<YoutubeOAuthStatus | null>(null);
  const [ytPrivacy, setYtPrivacy] = useState<"private" | "unlisted" | "public">(
    "private"
  );
  const [isPublishingYt, setIsPublishingYt] = useState(false);
  const [ytPublishNotice, setYtPublishNotice] = useState<string | null>(null);
  const [ytPublishError, setYtPublishError] = useState<string | null>(null);
  const [ytNeedsReconnect, setYtNeedsReconnect] = useState(false);

  // Upload progress state
  const [uploadingStatus, setUploadingStatus] = useState<{
    fileName: string;
    percent: number;
    fileIndex: number;
    totalFiles: number;
  } | null>(null);

  // AI Draft generation state
  const [draftAspectRatio, setDraftAspectRatio] =
    useState<YoutubeAspectRatio>("9:16");
  const [draftVoice, setDraftVoice] = useState<YoutubeVoiceId>(
    !isGuest && isOpenAiConnected ? "openai:coral" : "female"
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

  // Initial load of Clip Bin, Shared BGM Library, Draft, Videos, Active Job & YouTube OAuth Status
  useEffect(() => {
    if (!isAuthenticated) {
      setIsLoadingStudio(false);
      return;
    }
    let cancelled = false;
    async function loadStudioState() {
      try {
        const [clipsRes, bgmRes, oauthRes] = await Promise.all([
          fetch(`/api/workspace/tasks/${taskId}/youtube/clips`),
          fetch("/api/workspace/youtube/bgm"),
          !isGuest
            ? fetch("/api/workspace/youtube/oauth/status")
            : Promise.resolve(null),
        ]);

        if (cancelled) return;

        if (clipsRes.ok) {
          const data = (await clipsRes.json()) as {
            clips?: YoutubeClipRecord[];
            bgmClips?: YoutubeClipRecord[];
            draft?: YoutubeDraftRecord | null;
            videos?: YoutubeVideoRecord[];
            latestJob?: YoutubeRenderJobRecord | null;
            renderEnv?: YoutubeRenderEnvironment | null;
            diskUsageBytes?: number;
          };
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
        }

        if (bgmRes.ok) {
          const bgmData = (await bgmRes.json()) as {
            bgms?: YoutubeSharedBgmRecord[];
          };
          if (bgmData.bgms) setSharedBgms(bgmData.bgms);
        }

        if (oauthRes && oauthRes.ok) {
          const oData = (await oauthRes.json()) as YoutubeOAuthStatus;
          setYtOAuth(oData);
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
  }, [taskId, isAuthenticated, isGuest]);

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

  function handleTogglePreviewSharedBgm(bgmId: number) {
    if (playingBgmId === bgmId) {
      previewAudioRef.current?.pause();
      setPlayingBgmId(null);
      return;
    }
    if (previewAudioRef.current) {
      previewAudioRef.current.src = `/api/workspace/youtube/bgm/${bgmId}`;
      void previewAudioRef.current.play().catch(() => {
        setPlayingBgmId(null);
      });
      setPlayingBgmId(bgmId);
    }
  }

  async function handleUploadSharedBgm(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (sharedBgmInputRef.current) sharedBgmInputRef.current.value = "";
    if (!file) return;

    setIsUploadingSharedBgm(true);
    setErrorMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mood", "유튜브 오디오 보관함");
      const res = await fetch("/api/workspace/youtube/bgm", {
        method: "POST",
        body: fd,
      });
      const data = (await res.json()) as {
        bgm?: YoutubeSharedBgmRecord;
        error?: string;
      };
      if (!res.ok || !data.bgm) {
        setErrorMsg(data.error ?? "공용 BGM 등록에 실패했습니다.");
        return;
      }
      setSharedBgms((prev) => [data.bgm!, ...prev]);
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              audioMix: {
                ...prev.audioMix,
                sharedBgmId: data.bgm!.id,
                bgmClipId: null,
              },
            }
          : prev
      );
    } catch {
      setErrorMsg("공용 BGM 업로드 중 오류가 발생했습니다.");
    } finally {
      setIsUploadingSharedBgm(false);
    }
  }

  async function handleDeleteSharedBgm(id: number) {
    setErrorMsg(null);
    try {
      const res = await fetch("/api/workspace/youtube/bgm", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        setSharedBgms((prev) => prev.filter((b) => b.id !== id));
        setDraft((prev) =>
          prev && prev.audioMix.sharedBgmId === id
            ? { ...prev, audioMix: { ...prev.audioMix, sharedBgmId: null } }
            : prev
        );
      }
    } catch {
      setErrorMsg("공용 BGM 삭제에 실패했습니다.");
    }
  }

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
            setDraft((prev) =>
              prev && !prev.audioMix.bgmClipId && !prev.audioMix.sharedBgmId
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
        "서버에 보관된 원본 영상/사진/프로젝트 BGM을 모두 삭제해 디스크 공간을 비울까요?\n(완성된 최종 MP4 영상과 공용 BGM 라이브러리는 유지됩니다.)"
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
      setDraftVoice(data.draft.voice);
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
      voiceRecordingFile: null,
    }));
    setDraft({
      taskId,
      aspectRatio: draftAspectRatio,
      voice: draftVoice,
      audioMix: {
        ...INITIAL_AUDIO_MIX,
        bgmClipId: bgmClips[0]?.id ?? null,
        sharedBgmId:
          !bgmClips[0] && sharedBgms[0] ? sharedBgms[0].id : null,
      },
      subtitleStyle: {
        ...INITIAL_SUBTITLE_STYLE,
        headerEnabled: draftAspectRatio === "9:16",
        headerText: taskTitle.slice(0, 24),
      },
      seo: {
        videoTitle: taskTitle,
        description: `${taskTitle}\n\n#유튜브 #쇼츠 #여행브이로그`,
        tags: ["유튜브", "쇼츠", "여행브이로그"],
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
      setDraftVoice(data.draft.voice);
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

  async function handleToggleRecordVoice(scene: YoutubeEditableScene) {
    if (recordingSceneId === scene.id) {
      mediaRecorderRef.current?.stop();
      setRecordingSceneId(null);
      return;
    }

    if (recordingSceneId) {
      mediaRecorderRef.current?.stop();
      setRecordingSceneId(null);
    }

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setErrorMsg(
        "이 브라우저에서는 마이크 녹음을 지원하지 않습니다. HTTPS 환경(hideawaylab.kr)에서 마이크 권한을 허용해 주세요."
      );
      return;
    }

    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recordedChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordedChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (blob.size === 0) return;

        void (async () => {
          setUploadingVoiceSceneId(scene.id);
          try {
            const fd = new FormData();
            fd.append("audio", blob, `voice_${scene.id}.webm`);
            const res = await fetch(
              `/api/workspace/tasks/${taskId}/youtube/voice`,
              { method: "POST", body: fd }
            );
            const data = (await res.json()) as {
              fileName?: string;
              durationSec?: number;
              error?: string;
            };
            if (!res.ok || !data.fileName) {
              setErrorMsg(data.error ?? "녹음 저장에 실패했습니다.");
              return;
            }
            updateScene(scene.id, {
              voiceRecordingFile: data.fileName,
              ...(data.durationSec && data.durationSec > scene.durationSec
                ? { durationSec: Math.round((data.durationSec + 0.4) * 10) / 10 }
                : {}),
            });
          } catch {
            setErrorMsg("녹음 업로드 중 오류가 발생했습니다.");
          } finally {
            setUploadingVoiceSceneId(null);
          }
        })();
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingSceneId(scene.id);
    } catch {
      setErrorMsg(
        "마이크 접근이 거부되었습니다. 브라우저 주소창 왼쪽 자물쇠 아이콘에서 마이크 권한을 허용해 주세요."
      );
    }
  }

  async function handleRewriteSceneWithAi(scene: YoutubeEditableScene) {
    if (!draft || !isAuthenticated) return;
    const clip = clips.find((c) => c.id === scene.clipId);
    const instruction = window.prompt(
      "이 장면의 자막과 나레이션을 어떻게 바꿀까요? (예: 좀 더 유쾌하고 쇼츠 느낌 나게, 감성적으로)",
      "100만 여행 쇼츠처럼 짧고 센스 있는 구어체로 다듬어 줘"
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

  async function handlePublishToYoutube(video: YoutubeVideoRecord) {
    if (isGuest) return;
    setErrorMsg(null);
    setYtPublishNotice(null);
    setYtPublishError(null);
    setYtNeedsReconnect(false);
    setIsPublishingYt(true);
    try {
      const res = await fetch(
        `/api/workspace/tasks/${taskId}/youtube/${video.id}/publish`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ privacyStatus: ytPrivacy }),
        }
      );
      const data = (await res.json()) as {
        video?: YoutubeVideoRecord;
        upload?: {
          youtubeVideoId: string;
          studioEditUrl: string;
          privacyStatus: string;
          channelTitle: string;
        };
        needsReconnect?: boolean;
        error?: string;
      };
      if (!res.ok || !data.video) {
        const errText = data.error ?? "유튜브 채널 업로드에 실패했습니다.";
        setYtPublishError(errText);
        setYtNeedsReconnect(Boolean(data.needsReconnect || res.status === 401));
        setErrorMsg(errText);
        return;
      }
      setVideos((prev) =>
        prev.map((v) => (v.id === data.video!.id ? data.video! : v))
      );
      setYtPublishNotice(
        `✅ "${data.upload?.channelTitle ?? "하이드어웨이 로그"}" 채널에 업로드 완료! (${data.upload?.privacyStatus ?? ytPrivacy})`
      );
    } catch {
      const errText = "유튜브 업로드 중 네트워크 오류가 발생했습니다.";
      setYtPublishError(errText);
      setErrorMsg(errText);
    } finally {
      setIsPublishingYt(false);
    }
  }

  async function handleDisconnectYoutube() {
    if (!window.confirm("연결된 유튜브 채널 연동을 해제할까요?")) return;
    await fetch("/api/workspace/youtube/oauth/status", { method: "DELETE" });
    setYtOAuth((prev) =>
      prev
        ? { ...prev, connected: false, channelTitle: null, channelHandle: null }
        : prev
    );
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
    "여기 아직도 모른다고요? 숨은 뷰!";

  const selectedBgmDropdownValue = draft?.audioMix.sharedBgmId
    ? `shared:${draft.audioMix.sharedBgmId}`
    : draft?.audioMix.bgmClipId
      ? `clip:${draft.audioMix.bgmClipId}`
      : "";

  return (
    <div className="mt-5 space-y-5">
      <audio
        ref={previewAudioRef}
        onEnded={() => setPlayingBgmId(null)}
        className="hidden"
      />

      {/* Top Engine & Disk Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0d1016] px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] font-semibold text-rose-300">
            YOUTUBE STUDIO PRO v3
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
                무료 성우: {renderEnv.edgeTtsAvailable ? "준비됨" : "미설치"}
              </span>
            </>
          )}
          {!isGuest && isOpenAiConnected && (
            <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-200">
              💎 GPT-6 &amp; OpenAI 자연스러운 성우 활성
            </span>
          )}
          <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-zinc-300">
            <HardDrive className="h-3 w-3 text-sky-300" />
            보관함 {formatBytes(diskUsageBytes)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isGuest && ytOAuth?.connected && (
            <span className="inline-flex items-center gap-1 rounded-full border border-red-400/35 bg-red-500/15 px-2.5 py-0.5 text-[10px] font-medium text-red-200">
              <Video className="h-3 w-3" />
              {ytOAuth.channelTitle} ({ytOAuth.channelHandle || "연결됨"})
            </span>
          )}
          {(clips.length > 0 || bgmClips.length > 0) && isAuthenticated && (
            <button
              type="button"
              disabled={isRenderRunning}
              onClick={() => void handleClearAllSourceClips()}
              className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200 disabled:opacity-40"
              title="완성된 MP4와 공용 BGM은 남기고, 프로젝트 원본 클립만 정리합니다."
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

      {/* STEP 1: Chunked Large Clip Bin + Shared BGM Library */}
      <section className="no-print space-y-4 rounded-2xl border border-rose-400/25 bg-gradient-to-br from-rose-500/[0.07] to-[#0d1015] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-white">
              <span className="rounded-md bg-rose-500/25 px-2 py-0.5 font-mono text-[11px] text-rose-200">
                STEP 1
              </span>
              <span>여행 영상 · 사진 클립 보관함 &amp; 공용 무료 BGM</span>
            </h3>
            <p className="mt-1 text-[11px] text-zinc-400">
              큰 스마트폰 여행 영상도 4MB씩 분할 업로드됩니다 (파일당 최대{" "}
              <strong className="text-zinc-200">{maxFileMbLabel}</strong> · 최대{" "}
              {maxVisualClips}개).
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-white/10 disabled:opacity-50"
            >
              <Music className="h-3.5 w-3.5" />
              <span>이 프로젝트 BGM ({bgmClips.length})</span>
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

        {/* Shared Reusable BGM Library */}
        <div className="space-y-2.5 rounded-xl border border-violet-400/20 bg-violet-500/[0.05] p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="flex items-center gap-1.5 font-semibold text-violet-200">
                <Music className="h-3.5 w-3.5" />
                <span>공용 무료 BGM 라이브러리 (모든 영상에서 1클릭 재사용)</span>
              </p>
              <p className="mt-0.5 text-[10px] text-zinc-400">
                저작권 0% 기본 무드 BGM을 바로 쓰거나,{" "}
                <a
                  href="https://studio.youtube.com/channel/UCL029mnewzNWV0F1SHcE9Cw/music"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-violet-300 underline hover:text-violet-200"
                >
                  YouTube 오디오 보관함
                </a>
                에서 받은 무료 MP3를 한 번만 등록해 두면 계속 재사용됩니다.
              </p>
            </div>

            {!isGuest && (
              <>
                <input
                  ref={sharedBgmInputRef}
                  type="file"
                  accept="audio/mpeg,audio/mp4,audio/wav,audio/aac,audio/ogg,.mp3,.m4a,.wav,.aac"
                  onChange={(e) => void handleUploadSharedBgm(e)}
                  disabled={isUploadingSharedBgm}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isUploadingSharedBgm}
                  onClick={() => sharedBgmInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/35 bg-violet-500/20 px-3 py-1.5 text-[11px] font-semibold text-violet-100 hover:bg-violet-500/30 disabled:opacity-50"
                >
                  {isUploadingSharedBgm ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Upload className="h-3 w-3" />
                  )}
                  <span>+ 공용 BGM 영구 등록</span>
                </button>
              </>
            )}
          </div>

          {sharedBgms.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {sharedBgms.map((bgm) => {
                const isSelected = draft?.audioMix.sharedBgmId === bgm.id;
                const isPlaying = playingBgmId === bgm.id;
                return (
                  <div
                    key={bgm.id}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition ${
                      isSelected
                        ? "border-violet-300 bg-violet-500/30 text-white"
                        : "border-white/10 bg-black/40 text-zinc-300"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleTogglePreviewSharedBgm(bgm.id)}
                      className="rounded-full p-0.5 text-violet-200 hover:bg-white/15"
                      title="미리듣기"
                    >
                      {isPlaying ? (
                        <Square className="h-3 w-3 fill-current" />
                      ) : (
                        <Play className="h-3 w-3 fill-current" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateAudioMix({
                          sharedBgmId: isSelected ? null : bgm.id,
                          bgmClipId: null,
                        })
                      }
                      className="max-w-[200px] truncate text-left hover:text-white"
                      title="클릭해 이 영상의 BGM으로 선택"
                    >
                      {bgm.title}
                    </button>
                    {!bgm.isBuiltin && !isGuest && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteSharedBgm(bgm.id)}
                        className="text-zinc-500 hover:text-red-300"
                        title="공용 BGM 삭제"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* STEP 2: AI Storyboard Draft Generator (Free Gemini vs Paid GPT-6) */}
      <section className="no-print space-y-3 rounded-2xl border border-white/12 bg-[#101218] p-5">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-white">
            <span className="rounded-md bg-sky-500/20 px-2 py-0.5 font-mono text-[11px] text-sky-200">
              STEP 2
            </span>
            <span>AI 쇼츠·브이로그 스토리보드 초안 생성</span>
          </h3>
          <p className="mt-1 text-[11px] text-zinc-400">
            AI가 썸네일을 보고 100만 여행 쇼츠 스타일의 3초 훅·구어체 자막·SEO를
            먼저 제안합니다. 아래 STEP 3에서 마음대로 수정하실 수 있습니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <div className="inline-flex rounded-xl border border-white/12 bg-black/40 p-0.5">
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
              9:16 유튜브 쇼츠 (수익화 추천)
            </button>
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
          </div>

          {/* 1-Click Silent / No-Narration Concept Toggle before generating draft */}
          <button
            type="button"
            onClick={() => {
              const turningOffNarration = draftVoice !== "none";
              const nextVoice: YoutubeVoiceId = turningOffNarration
                ? "none"
                : !isGuest && isOpenAiConnected
                  ? "openai:coral"
                  : "female";
              setDraftVoice(nextVoice);
              setDraft((prev) =>
                prev
                  ? {
                      ...prev,
                      voice: nextVoice,
                      audioMix: {
                        ...prev.audioMix,
                        narrationVolume: turningOffNarration ? 0 : 100,
                        originalAudioMode:
                          turningOffNarration &&
                          prev.audioMix.originalAudioMode === "duck"
                            ? "full"
                            : prev.audioMix.originalAudioMode,
                      },
                    }
                  : prev
              );
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold transition ${
              draftVoice === "none"
                ? "border-amber-400/55 bg-amber-500/20 text-amber-100"
                : "border-white/12 bg-black/40 text-zinc-300 hover:border-amber-400/35 hover:text-amber-200"
            }`}
          >
            {draftVoice === "none" ? (
              <>
                <VolumeX className="h-3.5 w-3.5 text-amber-300" />
                <span>무나레이션 모드 ON (자막·BGM 전용)</span>
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5 text-sky-300" />
                <span>나레이션 켜짐 (클릭 시 끄기)</span>
              </>
            )}
          </button>

          {!isGuest && (
            <label className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-black/40 px-2.5 py-1.5 text-zinc-400">
              <span>대본 AI</span>
              <select
                value={draftModel}
                onChange={(e) => setDraftModel(e.target.value)}
                className="bg-transparent font-medium text-white focus:outline-none"
              >
                <option value="gemini-4-hydrogen" className="bg-[#101217]">
                  🆓 Gemini 4 Hydrogen (무료)
                </option>
                <option
                  value="provider:openai-astra"
                  disabled={!isOpenAiConnected}
                  className="bg-[#101217]"
                >
                  💎 GPT-6.3 Astra (최상위)
                </option>
                <option
                  value="provider:openai-sol"
                  disabled={!isOpenAiConnected}
                  className="bg-[#101217]"
                >
                  💎 GPT-6.2 Sol (밸런스 추천)
                </option>
                <option
                  value="provider:openai-terra"
                  disabled={!isOpenAiConnected}
                  className="bg-[#101217]"
                >
                  💎 GPT-6.1 Terra (시각·작문 특화)
                </option>
                <option
                  value="provider:openai-luna"
                  disabled={!isOpenAiConnected}
                  className="bg-[#101217]"
                >
                  💎 GPT-6 Luna (초고속)
                </option>
              </select>
            </label>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={draftPrompt}
            onChange={(e) => setDraftPrompt(e.target.value)}
            disabled={isGeneratingDraft}
            placeholder="원하는 분위기·포인트를 적어 주세요 (예: 제주 숨은 오션뷰 카페 쇼츠, 친구한테 추천하듯 재치 있게)"
            className="flex-1 rounded-xl border border-white/12 bg-black/45 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-sky-400/60 focus:outline-none"
          />
          <button
            type="button"
            disabled={isGeneratingDraft || clips.length === 0 || !hasAnyAiKey}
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

      {/* STEP 3: Interactive Human-in-the-Loop Editor */}
      {draft && (
        <section className="no-print space-y-5 rounded-2xl border border-emerald-400/25 bg-[#0e1117] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-mono text-[11px] text-emerald-200">
                  STEP 3
                </span>
                <span>대표님 직접 편집 · 성우 / 녹음 / BGM / 쇼츠 자막</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                포함된 장면 {draft.scenes.filter((s) => s.enabled).length}개 ·
                예상 총 길이{" "}
                <strong className="text-emerald-200">
                  약 {Math.round(estimatedTotalSec)}초
                </strong>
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

          {/* 3A. Editable Title & SEO */}
          <div className="grid gap-3 rounded-xl border border-white/10 bg-black/35 p-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-zinc-300">
                유튜브 영상 제목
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
                해시태그 (쉼표 구분)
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

            <div className="space-y-1.5 sm:col-span-2">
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
          </div>

          {/* 3B. Audio Mixer + Subtitle & Video Style Studio */}
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Audio Mixer */}
            <div className="space-y-3 rounded-xl border border-violet-400/20 bg-violet-500/[0.04] p-4 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-violet-200">
                <Sliders className="h-3.5 w-3.5" />
                <span>오디오 믹서 (원본 소리 · 자연스러운 AI 성우 · BGM)</span>
              </p>

              {/* Original Audio */}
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

              {/* AI Voiceover Master Toggle + Voice Picker */}
              <div className="space-y-2 rounded-lg border border-white/8 bg-black/35 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    {draft.voice === "none" ||
                    draft.audioMix.narrationVolume === 0 ? (
                      <VolumeX className="h-3.5 w-3.5 text-amber-300" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5 text-sky-300" />
                    )}
                    나레이션 / 성우
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const isCurrentlyOff =
                        draft.voice === "none" ||
                        draft.audioMix.narrationVolume === 0;
                      if (isCurrentlyOff) {
                        const restoredVoice: YoutubeVoiceId =
                          !isGuest && isOpenAiConnected
                            ? "openai:coral"
                            : "female";
                        setDraftVoice(restoredVoice);
                        setDraft({
                          ...draft,
                          voice: restoredVoice,
                          audioMix: {
                            ...draft.audioMix,
                            narrationVolume: 100,
                          },
                        });
                      } else {
                        setDraftVoice("none");
                        setDraft({
                          ...draft,
                          voice: "none",
                          audioMix: {
                            ...draft.audioMix,
                            narrationVolume: 0,
                            originalAudioMode:
                              draft.audioMix.originalAudioMode === "duck"
                                ? "full"
                                : draft.audioMix.originalAudioMode,
                          },
                        });
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                      draft.voice === "none" ||
                      draft.audioMix.narrationVolume === 0
                        ? "border-amber-400/55 bg-amber-500/20 text-amber-100 hover:bg-amber-500/30"
                        : "border-rose-400/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
                    }`}
                  >
                    {draft.voice === "none" ||
                    draft.audioMix.narrationVolume === 0 ? (
                      <>
                        <Volume2 className="h-3 w-3" />
                        <span>나레이션 다시 켜기</span>
                      </>
                    ) : (
                      <>
                        <VolumeX className="h-3 w-3" />
                        <span>🔇 나레이션 완전 끄기</span>
                      </>
                    )}
                  </button>
                </div>

                {draft.voice === "none" ||
                draft.audioMix.narrationVolume === 0 ? (
                  <p className="rounded-md border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                    🔇 <strong>무나레이션(조용한 컨셉) 모드 활성</strong> — AI
                    성우 음성 없이 <strong>화면 자막 · BGM · 원본 현장음</strong>만으로
                    깔끔하게 렌더링됩니다.
                  </p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-zinc-400">성우 선택</span>
                      <select
                        value={draft.voice}
                        onChange={(e) => {
                          const v = e.target.value as YoutubeVoiceId;
                          setDraftVoice(v);
                          setDraft({
                            ...draft,
                            voice: v,
                            audioMix:
                              v === "none"
                                ? { ...draft.audioMix, narrationVolume: 0 }
                                : draft.audioMix,
                          });
                        }}
                        className="max-w-[235px] rounded border border-white/10 bg-[#101217] px-2 py-0.5 text-[11px] text-white"
                      >
                        {!isGuest && isOpenAiConnected && (
                          <optgroup label="💎 자연스러운 OpenAI 성우 (1분당 ~20원)">
                            <option value="openai:coral">
                              💎 Coral (따뜻한 여성 · 여행 추천)
                            </option>
                            <option value="openai:nova">
                              💎 Nova (밝고 경쾌한 여성 쇼츠)
                            </option>
                            <option value="openai:shimmer">
                              💎 Shimmer (부드러운 감성 여성)
                            </option>
                            <option value="openai:echo">
                              💎 Echo (차분한 남성 브이로그)
                            </option>
                            <option value="openai:onyx">
                              💎 Onyx (신뢰감 있는 저음 남성)
                            </option>
                            <option value="openai:alloy">
                              💎 Alloy (담백한 중성 톤)
                            </option>
                          </optgroup>
                        )}
                        <optgroup label="🆓 무료 성우 / 무나레이션 (0원)">
                          <option value="female">
                            🆓 서현 (무료 edge-tts 여성)
                          </option>
                          <option value="male">
                            🆓 인준 (무료 edge-tts 남성)
                          </option>
                          <option value="none">
                            🔇 나레이션 끄기 (자막 · BGM · 현장음 전용)
                          </option>
                        </optgroup>
                      </select>
                    </div>
                    <p className="text-[10px] text-zinc-500">
                      각 장면에서 <strong>[🎙️ 직접 녹음]</strong>을 하면 그 장면은
                      AI 성우 대신 대표님 실제 목소리가 최우선 적용됩니다!
                    </p>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                      <span>음성 볼륨</span>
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
                  </>
                )}
              </div>

              {/* Unified BGM Picker (Shared Library + Project BGM) */}
              <div className="space-y-1.5 rounded-lg border border-white/8 bg-black/35 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 text-zinc-300">
                    <Music className="h-3.5 w-3.5 text-violet-300" />
                    배경음악 (BGM)
                  </span>
                  <select
                    value={selectedBgmDropdownValue}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val.startsWith("shared:")) {
                        updateAudioMix({
                          sharedBgmId: Number(val.slice(7)),
                          bgmClipId: null,
                        });
                      } else if (val.startsWith("clip:")) {
                        updateAudioMix({
                          bgmClipId: Number(val.slice(5)),
                          sharedBgmId: null,
                        });
                      } else {
                        updateAudioMix({ sharedBgmId: null, bgmClipId: null });
                      }
                    }}
                    className="max-w-[235px] rounded border border-white/10 bg-[#101217] px-2 py-0.5 text-[11px] text-white"
                  >
                    <option value="">BGM 없음</option>
                    {sharedBgms.length > 0 && (
                      <optgroup label="공용 무료 BGM 라이브러리">
                        {sharedBgms.map((b) => (
                          <option key={`shared-${b.id}`} value={`shared:${b.id}`}>
                            {b.title}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {bgmClips.length > 0 && (
                      <optgroup label="이 프로젝트 전용 BGM">
                        {bgmClips.map((b) => (
                          <option key={`clip-${b.id}`} value={`clip:${b.id}`}>
                            {b.originalName} ({Math.round(b.durationSec)}초)
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </div>
                {selectedBgmDropdownValue && (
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
                )}
              </div>
            </div>

            {/* Subtitle Style, Font, Shorts Header Bar & Transitions */}
            <div className="space-y-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.04] p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 font-semibold text-amber-200">
                  <Type className="h-3.5 w-3.5" />
                  <span>자막 스타일 · 상단 제목바 · 전환 효과</span>
                </p>
                <div className="flex items-center gap-3 text-[11px] text-zinc-200">
                  <label className="inline-flex cursor-pointer items-center gap-1">
                    <input
                      type="checkbox"
                      checked={draft.subtitleStyle.enabled}
                      onChange={(e) =>
                        updateSubtitleStyle({ enabled: e.target.checked })
                      }
                      className="accent-amber-400"
                    />
                    <span>자막 굽기</span>
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-1">
                    <input
                      type="checkbox"
                      checked={draft.subtitleStyle.rhythmicSplit !== false}
                      onChange={(e) =>
                        updateSubtitleStyle({ rhythmicSplit: e.target.checked })
                      }
                      className="accent-amber-400"
                    />
                    <span>리듬 끊어치기</span>
                  </label>
                </div>
              </div>

              {/* Shorts Pinned Header Title Bar */}
              <div className="space-y-1.5 rounded-lg border border-white/8 bg-black/35 p-2.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-amber-100">
                  <input
                    type="checkbox"
                    checked={Boolean(draft.subtitleStyle.headerEnabled)}
                    onChange={(e) =>
                      updateSubtitleStyle({
                        headerEnabled: e.target.checked,
                        headerText:
                          draft.subtitleStyle.headerText ||
                          draft.seo.videoTitle.slice(0, 24),
                      })
                    }
                    className="accent-amber-400"
                  />
                  <span>쇼츠 상단 고정 타이틀 바 표시</span>
                </label>
                {draft.subtitleStyle.headerEnabled && (
                  <input
                    type="text"
                    value={draft.subtitleStyle.headerText ?? ""}
                    onChange={(e) =>
                      updateSubtitleStyle({ headerText: e.target.value })
                    }
                    placeholder="예: 📍 오사카 숨은 뷰 맛집 TOP 3"
                    className="w-full rounded-md border border-white/12 bg-[#0b0d12] px-2.5 py-1 text-xs text-amber-100 focus:border-amber-400/60 focus:outline-none"
                  />
                )}
              </div>

              {draft.subtitleStyle.enabled && (
                <>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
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
                        className="w-full rounded-lg border border-white/10 bg-[#101217] px-2 py-1 text-[11px] text-white"
                      >
                        <option value="clean">깔끔 외곽선</option>
                        <option value="box">반투명 박스</option>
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
                        className="w-full rounded-lg border border-white/10 bg-[#101217] px-2 py-1 text-[11px] text-white"
                      >
                        <option value="bottom">하단</option>
                        <option value="middle">중앙</option>
                        <option value="top">상단</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[10px] text-zinc-400">크기</span>
                      <select
                        value={draft.subtitleStyle.fontSize}
                        onChange={(e) =>
                          updateSubtitleStyle({
                            fontSize: e.target.value as YoutubeSubtitleSize,
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-[#101217] px-2 py-1 text-[11px] text-white"
                      >
                        <option value="sm">작게</option>
                        <option value="md">보통</option>
                        <option value="lg">크게</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[10px] text-zinc-400">폰트</span>
                      <select
                        value={draft.subtitleStyle.fontFamily ?? "auto"}
                        onChange={(e) =>
                          updateSubtitleStyle({ fontFamily: e.target.value })
                        }
                        className="w-full rounded-lg border border-white/10 bg-[#101217] px-2 py-1 text-[11px] text-white"
                      >
                        <option value="auto">자동 (Noto Sans CJK)</option>
                        <option value="Gmarket Sans Bold">Gmarket Sans</option>
                        <option value="NanumSquareRound">나눔스퀘어라운드</option>
                        <option value="NanumGothic">나눔고딕</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-[10px] text-zinc-400">컷 전환</span>
                      <select
                        value={draft.subtitleStyle.transition ?? "fade"}
                        onChange={(e) =>
                          updateSubtitleStyle({
                            transition: e.target
                              .value as YoutubeTransitionStyle,
                          })
                        }
                        className="w-full rounded-lg border border-white/10 bg-[#101217] px-2 py-1 text-[11px] text-white"
                      >
                        <option value="fade">부드러운 페이드</option>
                        <option value="none">빠른 직선 컷</option>
                      </select>
                    </label>

                    <div className="space-y-1">
                      <span className="text-[10px] text-zinc-400">색상</span>
                      <div className="flex items-center gap-1.5 pt-0.5">
                        {SUBTITLE_COLOR_SWATCHES.map((sw) => (
                          <button
                            key={sw.hex}
                            type="button"
                            onClick={() =>
                              updateSubtitleStyle({ textColor: sw.hex })
                            }
                            title={sw.label}
                            className={`h-5 w-5 rounded-full border-2 transition ${
                              draft.subtitleStyle.textColor.toUpperCase() ===
                              sw.hex
                                ? "scale-110 border-white"
                                : "border-white/25 opacity-75"
                            }`}
                            style={{ backgroundColor: sw.hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Live Subtitle + Header Bar Preview */}
                  <div
                    className={`relative flex h-28 w-full flex-col overflow-hidden rounded-lg border border-white/12 bg-gradient-to-br from-slate-800 via-zinc-900 to-black px-3 py-2 ${
                      draft.subtitleStyle.position === "top"
                        ? "justify-start"
                        : draft.subtitleStyle.position === "middle"
                          ? "justify-center"
                          : "justify-end"
                    }`}
                  >
                    {draft.subtitleStyle.headerEnabled &&
                      draft.subtitleStyle.headerText?.trim() && (
                        <div className="absolute inset-x-0 top-1.5 text-center">
                          <span className="inline-block rounded bg-black/75 px-2.5 py-0.5 text-[11px] font-bold text-[#FFE066]">
                            {draft.subtitleStyle.headerText}
                          </span>
                        </div>
                      )}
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

          {/* 3C. Scene-by-Scene Editor with Direct Mic Recording */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                <Scissors className="h-3.5 w-3.5 text-emerald-300" />
                <span>
                  장면별 자막 · 나레이션 · 직접 녹음 · 구간(트림) 편집 (
                  {draft.scenes.length}개 장면)
                </span>
              </p>
              <button
                type="button"
                onClick={() => {
                  setDraftVoice("none");
                  setDraft((prev) =>
                    prev
                      ? {
                          ...prev,
                          voice: "none",
                          audioMix: {
                            ...prev.audioMix,
                            narrationVolume: 0,
                            originalAudioMode:
                              prev.audioMix.originalAudioMode === "duck"
                                ? "full"
                                : prev.audioMix.originalAudioMode,
                          },
                          scenes: prev.scenes.map((s) => ({
                            ...s,
                            narration: "",
                            voiceRecordingFile: null,
                          })),
                        }
                      : prev
                  );
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-500/20"
              >
                <Trash2 className="h-3 w-3" />
                <span>전체 나레이션 제거 (무음성 전환)</span>
              </button>
            </div>

            <div className="space-y-2.5">
              {draft.scenes.map((scene, idx) => {
                const clip = clips.find((c) => c.id === scene.clipId);
                const isVideo = clip?.mediaKind === "video";
                const isRecordingThis = recordingSceneId === scene.id;
                const isUploadingVoiceThis = uploadingVoiceSceneId === scene.id;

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
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={scene.enabled}
                          onChange={(e) =>
                            updateScene(scene.id, { enabled: e.target.checked })
                          }
                          className="h-4 w-4 accent-emerald-400"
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
                                  <span>시작</span>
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
                                    className="w-11 rounded bg-black/60 px-1 text-right font-mono text-white"
                                  />
                                </label>
                                <label className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-zinc-300">
                                  <span>끝</span>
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
                                    className="w-11 rounded bg-black/60 px-1 text-right font-mono text-white"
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
                                className="w-11 rounded bg-black/60 px-1 text-right font-mono text-white"
                              />
                            </label>

                            <button
                              type="button"
                              disabled={isUploadingVoiceThis}
                              onClick={() => void handleToggleRecordVoice(scene)}
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium transition ${
                                isRecordingThis
                                  ? "animate-pulse border-red-400 bg-red-500/25 text-red-100"
                                  : "border-emerald-400/30 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/20"
                              }`}
                              title="브라우저 마이크로 대표님 실제 목소리를 이 장면에 바로 녹음합니다 (0원)"
                            >
                              {isUploadingVoiceThis ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : isRecordingThis ? (
                                <Square className="h-2.5 w-2.5 fill-current" />
                              ) : (
                                <Mic className="h-3 w-3" />
                              )}
                              <span>
                                {isRecordingThis ? "녹음 중지" : "직접 녹음"}
                              </span>
                            </button>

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
                              화면 자막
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
                              {(draft.voice === "none" ||
                                draft.audioMix.narrationVolume === 0) && (
                                <span className="ml-1.5 text-amber-300">
                                  (🔇 꺼짐 · 영상 미포함)
                                </span>
                              )}
                            </span>
                            <input
                              type="text"
                              value={scene.narration}
                              disabled={
                                draft.voice === "none" ||
                                draft.audioMix.narrationVolume === 0
                              }
                              onChange={(e) =>
                                updateScene(scene.id, {
                                  narration: e.target.value,
                                })
                              }
                              placeholder={
                                draft.voice === "none" ||
                                draft.audioMix.narrationVolume === 0
                                  ? "🔇 무나레이션 모드 (렌더링 시 음성 제외)"
                                  : "AI 성우가 읽을 대본 (비워두면 이 장면은 음성 없음)"
                              }
                              className="mt-0.5 w-full rounded-lg border border-white/10 bg-[#0b0d12] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-emerald-400/60 focus:outline-none disabled:cursor-not-allowed disabled:opacity-45"
                            />
                          </div>
                        </div>

                        {/* Inline playback for CEO's directly recorded voice clip */}
                        {scene.voiceRecordingFile && (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-100">
                            <Mic className="h-3.5 w-3.5 text-emerald-300" />
                            <span>직접 녹음 적용됨:</span>
                            <audio
                              controls
                              src={`/api/workspace/tasks/${taskId}/youtube/voice?file=${encodeURIComponent(scene.voiceRecordingFile)}`}
                              className="h-7 max-w-[220px]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateScene(scene.id, {
                                  voiceRecordingFile: null,
                                })
                              }
                              className="ml-auto rounded px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-red-500/20 hover:text-red-200"
                            >
                              녹음 제거
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* STEP 4 Trigger: Async Background Render */}
          <div className="space-y-3 border-t border-white/10 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-zinc-400">
                <strong className="text-white">STEP 4 · 최종 MP4 렌더링</strong>
                <p className="mt-0.5 text-[11px]">
                  수정한 자막·성우/직접녹음·BGM·전환 효과를 반영해 백그라운드에서
                  최종 1080p MP4를 완성합니다.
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

      {/* Finished Videos Gallery + One-Click YouTube Channel Upload */}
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
                  {v.youtubeVideoId ? " 📺" : ""}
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
                  <span>MP4 다운로드</span>
                </a>
              )}
              <a
                href={`/api/workspace/tasks/${taskId}/youtube/${activeVideo.id}?format=srt`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-white/10"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>SRT 자막</span>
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
              {/* CEO One-Click YouTube Direct Upload Panel */}
              {!isGuest && activeVideo.status === "ready" && (
                <div className="space-y-3 rounded-xl border border-red-400/30 bg-gradient-to-br from-red-500/10 to-[#0e1016] p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 font-bold text-red-200">
                      <Video className="h-4 w-4 text-red-400" />
                      <span>컨펌 후 유튜브 채널 바로 업로드 (0원)</span>
                    </span>
                    {ytOAuth?.connected && (
                      <button
                        type="button"
                        onClick={() => void handleDisconnectYoutube()}
                        className="text-[10px] text-zinc-400 underline hover:text-zinc-200"
                      >
                        연동 해제
                      </button>
                    )}
                  </div>

                  {ytPublishNotice && (
                    <p className="rounded-lg border border-emerald-400/30 bg-emerald-500/15 px-3 py-2 text-emerald-100">
                      {ytPublishNotice}
                    </p>
                  )}

                  {ytPublishError && (
                    <div className="space-y-2 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-2.5 text-amber-100">
                      <p className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                        <span>{ytPublishError}</span>
                      </p>
                      {ytNeedsReconnect && (
                        <a
                          href={`/api/workspace/youtube/oauth/start?returnTo=${encodeURIComponent(`/workspace/${taskId}`)}`}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-[11px] font-extrabold text-zinc-950 hover:bg-amber-300"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>🔄 @hideawaylog 채널 다시 연결하기</span>
                        </a>
                      )}
                    </div>
                  )}

                  {activeVideo.youtubeVideoId && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-400/30 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-100">
                      <span>
                        유튜브 업로드됨 ({activeVideo.youtubePrivacy || "private"})
                      </span>
                      <a
                        href={`https://studio.youtube.com/video/${activeVideo.youtubeVideoId}/edit`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-emerald-500 px-2 py-0.5 font-semibold text-zinc-950 hover:bg-emerald-400"
                      >
                        <span>Studio에서 공개 전환</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      {activeVideo.youtubeUrl && (
                        <a
                          href={activeVideo.youtubeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-200 underline"
                        >
                          <span>영상 열기</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}

                  {ytOAuth?.connected ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={ytPrivacy}
                        onChange={(e) =>
                          setYtPrivacy(
                            e.target.value as "private" | "unlisted" | "public"
                          )
                        }
                        className="rounded-lg border border-white/15 bg-black/50 px-2.5 py-2 text-xs text-white"
                      >
                        <option value="private">비공개 (안전 검수 추천)</option>
                        <option value="unlisted">일부 공개</option>
                        <option value="public">즉시 공개</option>
                      </select>
                      <button
                        type="button"
                        disabled={isPublishingYt}
                        onClick={() => void handlePublishToYoutube(activeVideo)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-red-500 disabled:opacity-50"
                      >
                        {isPublishingYt ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>유튜브로 전송 중...</span>
                          </>
                        ) : (
                          <>
                            <Video className="h-3.5 w-3.5" />
                            <span>
                              {ytOAuth.channelTitle || "하이드어웨이 로그"}에 바로
                              업로드
                            </span>
                          </>
                        )}
                      </button>
                    </div>
                  ) : ytOAuth?.envConfigured ? (
                    <div className="space-y-2">
                      <p className="text-[11px] text-zinc-300">
                        최초 1회 구글 로그인으로{" "}
                        <strong>하이드어웨이 로그 (@hideawaylog)</strong> 채널을
                        연결하면 앞으로 컨펌 버튼 한 번으로 바로 올라갑니다.
                      </p>
                      <a
                        href={`/api/workspace/youtube/oauth/start?returnTo=${encodeURIComponent(`/workspace/${taskId}`)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-500"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        <span>@hideawaylog 유튜브 채널 1회 연결하기</span>
                      </a>
                    </div>
                  ) : (
                    <div className="space-y-1.5 text-[11px] text-zinc-400">
                      <p>
                        원클릭 유튜브 자동 업로드를 켜려면 오라클 서버{" "}
                        <code>.env.local</code>에 무료 Google OAuth 키(
                        <code>YOUTUBE_CLIENT_ID</code>,{" "}
                        <code>YOUTUBE_CLIENT_SECRET</code>)를 추가해 주세요.
                      </p>
                      {ytOAuth?.redirectUri && (
                        <p className="font-mono text-[10px] text-zinc-500">
                          리디렉션 URI: {ytOAuth.redirectUri}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Copyable SEO Pack */}
              <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-4 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-rose-200">
                    유튜브 업로드 SEO 패키지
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
