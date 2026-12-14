"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clapperboard,
  Copy,
  Download,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
} from "lucide-react";
import type { YoutubeAspectRatio, YoutubeVideoRecord } from "@/lib/db";
import type { YoutubeRenderEnvironment } from "@/lib/youtube-studio";

interface YoutubeStudioPanelProps {
  taskId: string;
  isAuthenticated: boolean;
  isGuest: boolean;
  hasGeminiApiKey: boolean;
  initialVideos: YoutubeVideoRecord[];
  initialRenderEnv: YoutubeRenderEnvironment | null;
}

export function YoutubeStudioPanel({
  taskId,
  isAuthenticated,
  isGuest,
  hasGeminiApiKey,
  initialVideos,
  initialRenderEnv,
}: YoutubeStudioPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [videos, setVideos] = useState<YoutubeVideoRecord[]>(initialVideos);
  const [selectedVideoId, setSelectedVideoId] = useState<number | null>(
    initialVideos[0]?.id ?? null
  );
  const [renderEnv, setRenderEnv] = useState<YoutubeRenderEnvironment | null>(
    initialRenderEnv
  );

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [aspectRatio, setAspectRatio] = useState<YoutubeAspectRatio>("9:16");
  const [voice, setVoice] = useState<"female" | "male" | "none">("female");
  const [prompt, setPrompt] = useState("");
  const [isRendering, setIsRendering] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const activeVideo =
    videos.find((v) => v.id === selectedVideoId) ?? videos[0] ?? null;

  const maxFiles = isGuest ? 4 : 10;

  async function handleCopy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      setErrorMsg("클립보드 복사에 실패했습니다.");
    }
  }

  function handleAddFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const incoming = Array.from(e.target.files ?? []);
    if (incoming.length === 0) return;
    setErrorMsg(null);
    setSelectedFiles((prev) => [...prev, ...incoming].slice(0, maxFiles));
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function moveFile(idx: number, delta: -1 | 1) {
    setSelectedFiles((prev) => {
      const target = idx + delta;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }

  function removeFile(idx: number) {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleRenderVideo(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);

    if (!isAuthenticated) {
      setErrorMsg("대표자 로그인 또는 게스트 체험 시작 후 영상을 제작할 수 있습니다.");
      return;
    }

    if (selectedFiles.length === 0) {
      setErrorMsg("영상으로 제작할 사진 또는 영상 클립을 1개 이상 선택해 주세요.");
      return;
    }

    setIsRendering(true);
    try {
      const formData = new FormData();
      for (const file of selectedFiles) {
        formData.append("media", file);
      }
      formData.append("aspectRatio", aspectRatio);
      formData.append("voice", voice);
      if (prompt.trim()) {
        formData.append("prompt", prompt.trim());
      }

      const res = await fetch(`/api/workspace/tasks/${taskId}/youtube`, {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as {
        video?: YoutubeVideoRecord;
        renderEnv?: YoutubeRenderEnvironment;
        error?: string;
      };
      if (data.renderEnv) {
        setRenderEnv(data.renderEnv);
      }
      if (!res.ok || !data.video) {
        setErrorMsg(data.error ?? "유튜브 영상 제작에 실패했습니다.");
        return;
      }

      setVideos((prev) => [data.video!, ...prev]);
      setSelectedVideoId(data.video.id);
      setSelectedFiles([]);
      setPrompt("");
    } catch {
      setErrorMsg("영상 업로드·렌더링 요청 중 네트워크 오류가 발생했습니다.");
    } finally {
      setIsRendering(false);
    }
  }

  return (
    <div className="mt-5 space-y-5">
      {/* Render Engine Status Banner */}
      {renderEnv && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
            renderEnv.ffmpegAvailable
              ? "border-emerald-400/25 bg-emerald-500/[0.07] text-emerald-100"
              : "border-amber-400/35 bg-amber-500/10 text-amber-100"
          }`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] font-semibold">
              YOUTUBE RENDER ENGINE
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                renderEnv.ffmpegAvailable
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "bg-amber-500/20 text-amber-200"
              }`}
            >
              ffmpeg: {renderEnv.ffmpegAvailable ? "준비됨 (MP4 합성 가능)" : "미설치"}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                renderEnv.edgeTtsAvailable
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "bg-white/10 text-zinc-300"
              }`}
            >
              무료 AI 음성(edge-tts):{" "}
              {renderEnv.edgeTtsAvailable ? "준비됨" : "미설치 (자막 전용 모드)"}
            </span>
          </div>

          {(!renderEnv.ffmpegAvailable || !renderEnv.edgeTtsAvailable) && (
            <button
              type="button"
              onClick={() => void handleCopy(renderEnv.installHint, "install")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1 font-mono text-[10px] text-zinc-200 transition hover:bg-black/60"
              title={renderEnv.installHint}
            >
              {copiedKey === "install" ? (
                <Check className="h-3 w-3 text-emerald-300" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>
                {copiedKey === "install"
                  ? "오라클 설치 명령 복사됨"
                  : "오라클 서버 설치 1줄 복사"}
              </span>
            </button>
          )}
        </div>
      )}

      {/* Upload & Produce Form */}
      <form
        onSubmit={handleRenderVideo}
        className="no-print space-y-4 rounded-2xl border border-rose-400/25 bg-gradient-to-br from-rose-500/[0.08] to-[#0d1015] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-rose-300">
            <Clapperboard className="h-4 w-4" />
            <span>
              HIDEAWAY YOUTUBE STUDIO · 사진/영상 → 유튜브 업로드용 MP4 &amp; SEO 자동 제작
            </span>
          </div>
          <span className="text-[11px] text-zinc-400">
            최대 {maxFiles}개 · JPG/PNG/WEBP/MP4/MOV/WEBM
          </span>
        </div>

        {/* Media Picker */}
        <div className="rounded-xl border border-dashed border-white/20 bg-black/35 p-4">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
            onChange={handleAddFiles}
            disabled={isRendering}
            className="hidden"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-zinc-200">
                1. 유튜브 영상에 넣을 사진·영상 클립을 올려 주세요
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                올린 순서대로 AI가 사진을 직접 분석해 3초 후킹 대본, 한글 자막, 컷
                편집, SEO 제목/태그를 자동 구성합니다.
              </p>
            </div>
            <button
              type="button"
              disabled={isRendering || selectedFiles.length >= maxFiles}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/25 disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>사진 · 영상 추가 ({selectedFiles.length}/{maxFiles})</span>
            </button>
          </div>

          {selectedFiles.length > 0 && (
            <div className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
              {selectedFiles.map((file, idx) => {
                const isVideo = file.type.startsWith("video/");
                const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
                return (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-rose-200">
                        #{idx + 1}
                      </span>
                      {isVideo ? (
                        <Film className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                      ) : (
                        <ImageIcon className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
                      )}
                      <span className="truncate text-zinc-200">{file.name}</span>
                      <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                        {sizeMb}MB
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0 || isRendering}
                        onClick={() => moveFile(idx, -1)}
                        className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-30"
                        title="앞으로 이동"
                      >
                        <ArrowLeft className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === selectedFiles.length - 1 || isRendering}
                        onClick={() => moveFile(idx, 1)}
                        className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-30"
                        title="뒤로 이동"
                      >
                        <ArrowRight className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={isRendering}
                        onClick={() => removeFile(idx)}
                        className="rounded p-1 text-rose-300 hover:bg-rose-500/20 disabled:opacity-30"
                        title="제거"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Aspect Ratio, Voice & Direction */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-xl border border-white/12 bg-black/45 p-1">
            <button
              type="button"
              disabled={isRendering}
              onClick={() => setAspectRatio("9:16")}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${
                aspectRatio === "9:16"
                  ? "bg-rose-500 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              📱 9:16 쇼츠 (1080×1920)
            </button>
            <button
              type="button"
              disabled={isRendering}
              onClick={() => setAspectRatio("16:9")}
              className={`rounded-lg px-3 py-1.5 font-medium transition ${
                aspectRatio === "16:9"
                  ? "bg-rose-500 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              🖥️ 16:9 롱폼 (1920×1080)
            </button>
          </div>

          <label className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-zinc-300">
            <Volume2 className="h-3.5 w-3.5 text-rose-300" />
            <span>AI 음성</span>
            <select
              value={voice}
              disabled={isRendering}
              onChange={(e) =>
                setVoice(e.target.value as "female" | "male" | "none")
              }
              className="bg-transparent font-medium text-white focus:outline-none"
            >
              <option value="female" className="bg-[#101217]">
                한국어 여성 (선희 · 무료)
              </option>
              <option value="male" className="bg-[#101217]">
                한국어 남성 (인준 · 무료)
              </option>
              <option value="none" className="bg-[#101217]">
                자막 전용 (음성 없음)
              </option>
            </select>
          </label>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            disabled={isRendering}
            placeholder="연출 방향 (선택): 예) 3초 후킹을 강하게, 빠르고 경쾌한 자취 요리 쇼츠 톤으로 편집해 줘"
            className="flex-1 rounded-xl border border-white/12 bg-black/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-rose-400/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={
              isRendering || selectedFiles.length === 0 || !hasGeminiApiKey
            }
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-400 disabled:opacity-50"
          >
            {isRendering ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>AI 기획 · MP4 렌더링 중...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>유튜브 영상 자동 제작</span>
              </>
            )}
          </button>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{errorMsg}</span>
          </div>
        )}
      </form>

      {/* Rendered Video Preview & YouTube Upload Kit */}
      {!activeVideo ? (
        <div className="rounded-2xl border border-dashed border-white/12 bg-black/25 p-10 text-center text-xs text-zinc-400">
          <Clapperboard className="mx-auto h-8 w-8 text-zinc-600" />
          <p className="mt-3 text-sm font-medium text-zinc-200">
            아직 제작된 유튜브 영상이 없습니다
          </p>
          <p className="mt-1 text-zinc-500">
            위에서 사진이나 영상을 올리고{" "}
            <strong>[유튜브 영상 자동 제작]</strong>을 누르면 AI 대본·자막·음성·MP4
            렌더링과 유튜브 SEO 패키지까지 한 번에 완성됩니다.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Version Selector & Download Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/35 p-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-white">
                  {activeVideo.title}
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {videos.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVideoId(v.id)}
                      className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition ${
                        v.id === activeVideo.id
                          ? "bg-rose-500 font-semibold text-white"
                          : "bg-white/8 text-zinc-400 hover:text-white"
                      }`}
                    >
                      v{v.version} ({v.aspectRatio})
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[10px] text-zinc-400">
                  {activeVideo.durationSec}초 · {activeVideo.scenes.length}씬 ·{" "}
                  {activeVideo.hasAudio ? "오디오 포함" : "자막 전용"}
                </span>
              </div>
              {activeVideo.errorMessage && (
                <p className="text-xs text-amber-300">
                  ⚠️ {activeVideo.errorMessage}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`/api/workspace/tasks/${taskId}/youtube/${activeVideo.id}?format=srt`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-zinc-200 transition hover:bg-white/10"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>자막 SRT 다운로드</span>
              </a>
              {activeVideo.status === "ready" && activeVideo.fileName && (
                <a
                  href={`/api/workspace/tasks/${taskId}/youtube/${activeVideo.id}?download=1`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-400"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>유튜브 업로드용 MP4 다운로드</span>
                </a>
              )}
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-[0.95fr_1.05fr]">
            {/* HTML5 Video Player */}
            <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#07080a] p-4">
              {activeVideo.status === "ready" && activeVideo.fileName ? (
                <video
                  key={activeVideo.id}
                  controls
                  playsInline
                  src={`/api/workspace/tasks/${taskId}/youtube/${activeVideo.id}`}
                  className={`rounded-xl border border-white/10 bg-black ${
                    activeVideo.aspectRatio === "9:16"
                      ? "max-h-[560px] w-auto"
                      : "w-full"
                  }`}
                />
              ) : (
                <div className="p-8 text-center text-xs text-zinc-400">
                  <Clapperboard className="mx-auto h-8 w-8 text-amber-400" />
                  <p className="mt-3 font-medium text-zinc-200">
                    대본 · 자막 · SEO 패키지 생성 완료
                  </p>
                  <p className="mt-1 text-zinc-500">
                    서버에 <code>ffmpeg</code>를 설치하면 이 자리에 완성된 MP4 영상이
                    바로 재생됩니다.
                  </p>
                </div>
              )}
            </div>

            {/* YouTube Upload SEO Pack & Scene Timeline */}
            <div className="space-y-4">
              <div className="rounded-2xl border border-white/10 bg-[#101217] p-4 text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-white/8 pb-2.5">
                  <span className="font-semibold text-rose-200">
                    유튜브 업로드 복붙 SEO 패키지
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        `제목: ${activeVideo.seo.videoTitle}\n썸네일 카피: ${activeVideo.seo.thumbnailCopy}\n\n설명:\n${activeVideo.seo.description}\n\n태그:\n${activeVideo.seo.tags.map((t) => `#${t}`).join(" ")}`,
                        "seo"
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-200 hover:bg-white/10"
                  >
                    {copiedKey === "seo" ? (
                      <Check className="h-3 w-3 text-emerald-300" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    <span>{copiedKey === "seo" ? "복사됨" : "전체 복사"}</span>
                  </button>
                </div>

                <div className="mt-3 space-y-2.5">
                  <div>
                    <p className="text-[10px] text-zinc-500">추천 유튜브 제목</p>
                    <p className="mt-0.5 font-semibold text-white">
                      {activeVideo.seo.videoTitle}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-zinc-500">썸네일 강력 카피</p>
                    <p className="mt-0.5 font-medium text-amber-200">
                      {activeVideo.seo.thumbnailCopy}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-zinc-500">설명란</p>
                    <p className="mt-0.5 whitespace-pre-wrap leading-relaxed text-zinc-300">
                      {activeVideo.seo.description}
                    </p>
                  </div>
                  {activeVideo.seo.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {activeVideo.seo.tags.map((tag, i) => (
                        <span
                          key={`${tag}-${i}`}
                          className="rounded-md border border-rose-400/20 bg-rose-500/10 px-2 py-0.5 text-[11px] text-rose-200"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Scene-by-scene Timeline */}
              <div className="rounded-2xl border border-white/10 bg-[#101217] p-4 text-xs">
                <p className="mb-2.5 font-semibold text-zinc-200">
                  씬별 스토리보드 &amp; 자막 타임라인 ({activeVideo.scenes.length}씬)
                </p>
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {activeVideo.scenes.map((scene) => (
                    <div
                      key={scene.sceneIndex}
                      className="rounded-xl border border-white/8 bg-black/35 p-3"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-400">
                        <span className="font-mono font-semibold text-rose-300">
                          SCENE #{scene.sceneIndex} · {scene.startSec}s ~{" "}
                          {scene.endSec}s ({scene.durationSec}s)
                        </span>
                        <span className="truncate">{scene.mediaName}</span>
                      </div>
                      <p className="mt-1.5 font-semibold text-white">
                        자막: {scene.subtitle}
                      </p>
                      <p className="mt-1 text-[11px] text-zinc-400">
                        나레이션: {scene.narration}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
