"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FlipHorizontal2,
  ImagePlus,
  Info,
  Loader2,
  Lock,
  Move,
  Printer,
  RefreshCw,
  RotateCcw,
  ScanFace,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  SwitchCamera,
  Unlock,
  Upload,
  Wand2,
  X,
  XCircle,
} from "lucide-react";
import {
  PASSPORT_SPECS,
  PASSPORT_SPEC_LIST,
  computeAutoFrameTransform,
  computePrintSheetCells,
  patchJpegDpi,
  type PassportFaceLandmarks,
  type PassportInspectionReport,
  type PassportPhotoSpec,
  type PassportSpecId,
} from "@/lib/passport-specs";
import {
  RETOUCH_PRESETS,
  RETOUCH_PRESET_LIST,
  applyStudioRetouchToCanvas,
  type PassportRetouchOptions,
  type RetouchPresetId,
} from "@/lib/passport-retouch";
import {
  removePortraitBackgroundInBrowser,
  renderCutoutFromCache,
  type BrowserCutoutCache,
} from "@/lib/passport-client-ai";
import type { PassportBgEnvironment } from "@/lib/passport-ai";

interface PassportStudioAppProps {
  initialBgEnv: PassportBgEnvironment;
  geminiReady: boolean;
  isCeo: boolean;
}

interface EditorTransform {
  offsetX: number; // normalized fraction of canvas width (-0.8..0.8)
  offsetY: number; // normalized fraction of canvas height (-0.8..0.8)
  zoom: number; // 0.4..2.6 (1.0 = cover fit)
  rotation: number; // degrees (-10..10)
  flipX: boolean;
  brightness: number; // 80..135 (%)
  contrast: number; // 85..125 (%)
}

const DEFAULT_PRESET = RETOUCH_PRESETS["passport-safe"];

const DEFAULT_TRANSFORM: EditorTransform = {
  offsetX: 0,
  offsetY: 0,
  zoom: 1,
  rotation: 0,
  flipX: false,
  brightness: DEFAULT_PRESET.brightness,
  contrast: DEFAULT_PRESET.contrast,
};

const DEFAULT_RETOUCH: PassportRetouchOptions = {
  skinSmooth: DEFAULT_PRESET.skinSmooth,
  shadowLift: DEFAULT_PRESET.shadowLift,
  autoWhiteBalance: DEFAULT_PRESET.autoWhiteBalance,
  warmth: DEFAULT_PRESET.warmth,
  sharpness: DEFAULT_PRESET.sharpness,
};

type DrawablePortrait = HTMLImageElement | HTMLCanvasElement;

function getDrawableSize(src: DrawablePortrait): { w: number; h: number } {
  if (src instanceof HTMLImageElement) {
    return { w: src.naturalWidth, h: src.naturalHeight };
  }
  return { w: src.width, h: src.height };
}

function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("JPEG 이미지 변환에 실패했습니다."));
          return;
        }
        blob
          .arrayBuffer()
          .then((buf) => resolve(new Uint8Array(buf)))
          .catch(reject);
      },
      "image/jpeg",
      quality
    );
  });
}

function triggerDownload(bytes: Uint8Array, filename: string) {
  const safeCopy = new Uint8Array(bytes.byteLength);
  safeCopy.set(bytes);
  const blob = new Blob([safeCopy], { type: "image/jpeg" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function imageToCompactJpegDataUrl(img: HTMLImageElement, maxSide = 640): string {
  const scale = Math.min(
    1,
    maxSide / Math.max(img.naturalWidth, img.naturalHeight)
  );
  const w = Math.max(64, Math.round(img.naturalWidth * scale));
  const h = Math.max(64, Math.round(img.naturalHeight * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  ctx.drawImage(img, 0, 0, w, h);
  return c.toDataURL("image/jpeg", 0.85);
}

/**
 * Renders the composed portrait onto a target canvas with pure background separation.
 * Background hex stays mathematically exact (#FFFFFF stays #FFFFFF regardless of retouching).
 */
function drawPassportComposition(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  src: DrawablePortrait,
  bgHex: string,
  transform: EditorTransform
) {
  const { w: srcW, h: srcH } = getDrawableSize(src);
  if (srcW <= 0 || srcH <= 0) return;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // 1. Pure solid background layer
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, width, height);

  // 2. High-resolution portrait layer (retouched & sharpened offscreen)
  const coverScale = Math.max(width / srcW, height / srcH);
  const drawW = srcW * coverScale * transform.zoom;
  const drawH = srcH * coverScale * transform.zoom;
  const centerX = width / 2 + transform.offsetX * width;
  const centerY = height / 2 + transform.offsetY * height;

  ctx.translate(centerX, centerY);
  if (transform.flipX) ctx.scale(-1, 1);
  ctx.rotate((transform.rotation * Math.PI) / 180);
  ctx.filter = `brightness(${transform.brightness}%) contrast(${transform.contrast}%)`;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

/**
 * Draws the official translucent head/eye/chin guide lines on top of the preview canvas only.
 */
function drawOfficialGuidesOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  spec: PassportPhotoSpec
) {
  const { crownMinY, crownMaxY, chinMinY, chinMaxY, eyeLineY } = spec.guides;
  ctx.save();

  ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
  ctx.fillRect(
    0,
    crownMinY * height,
    width,
    (crownMaxY - crownMinY) * height
  );

  ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
  ctx.fillRect(0, chinMinY * height, width, (chinMaxY - chinMinY) * height);

  ctx.strokeStyle = "rgba(16, 185, 129, 0.55)";
  ctx.lineWidth = Math.max(1.5, width * 0.0022);
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(width / 2, 0);
  ctx.lineTo(width / 2, height);
  ctx.stroke();

  ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
  ctx.lineWidth = Math.max(2, width * 0.0026);
  ctx.setLineDash([10, 6]);
  ctx.beginPath();
  ctx.moveTo(width * 0.12, eyeLineY * height);
  ctx.lineTo(width * 0.88, eyeLineY * height);
  ctx.stroke();

  const ovalTop = ((crownMinY + crownMaxY) / 2) * height;
  const ovalBottom = ((chinMinY + chinMaxY) / 2) * height;
  const ovalCy = (ovalTop + ovalBottom) / 2;
  const ovalRy = (ovalBottom - ovalTop) / 2;
  const ovalRx = ovalRy * 0.72;

  ctx.strokeStyle = "rgba(16, 185, 129, 0.9)";
  ctx.lineWidth = Math.max(2.5, width * 0.0032);
  ctx.setLineDash([12, 8]);
  ctx.beginPath();
  ctx.ellipse(width / 2, ovalCy, ovalRx, ovalRy, 0, 0, Math.PI * 2);
  ctx.stroke();

  const drawTag = (text: string, x: number, y: number, color: string) => {
    ctx.setLineDash([]);
    const fontSize = Math.max(18, Math.round(width * 0.025));
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
    const metrics = ctx.measureText(text);
    const padX = fontSize * 0.45;
    const padY = fontSize * 0.25;
    const boxW = metrics.width + padX * 2;
    const boxH = fontSize + padY * 2;
    ctx.fillStyle = "rgba(9, 10, 12, 0.72)";
    ctx.fillRect(x, y - boxH / 2, boxW, boxH);
    ctx.fillStyle = color;
    ctx.textBaseline = "middle";
    ctx.fillText(text, x + padX, y);
  };

  drawTag("정수리 구간", width * 0.03, ((crownMinY + crownMaxY) / 2) * height, "#6ee7b7");
  drawTag("눈높이선", width * 0.03, eyeLineY * height, "#fcd34d");
  drawTag("턱 끝 구간", width * 0.03, ((chinMinY + chinMaxY) / 2) * height, "#7dd3fc");

  ctx.restore();
}

/**
 * Renders the exact 4x6 inch (1800x1200 @ 300 DPI) kiosk print sheet onto a canvas
 * using high-res supersampled single cuts for crisp edge detail.
 */
function drawPrintSheet4x6(
  targetCanvas: HTMLCanvasElement,
  singleCutCanvas: HTMLCanvasElement,
  spec: PassportPhotoSpec
) {
  const { sheetWidthPx, sheetHeightPx } = spec.sheetGrid;
  targetCanvas.width = sheetWidthPx;
  targetCanvas.height = sheetHeightPx;
  const ctx = targetCanvas.getContext("2d");
  if (!ctx) return;

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, sheetWidthPx, sheetHeightPx);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const cells = computePrintSheetCells(spec);

  for (const cell of cells) {
    ctx.drawImage(
      singleCutCanvas,
      0,
      0,
      singleCutCanvas.width,
      singleCutCanvas.height,
      cell.x,
      cell.y,
      cell.width,
      cell.height
    );

    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1;
    ctx.strokeRect(cell.x + 0.5, cell.y + 0.5, cell.width - 1, cell.height - 1);

    ctx.strokeStyle = "#64748B";
    ctx.lineWidth = 1.5;
    const mark = 12;
    const off = 4;

    const corners: Array<[number, number, number, number]> = [
      [cell.x, cell.y, -1, -1],
      [cell.x + cell.width, cell.y, 1, -1],
      [cell.x, cell.y + cell.height, -1, 1],
      [cell.x + cell.width, cell.y + cell.height, 1, 1],
    ];

    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * off, cy);
      ctx.lineTo(cx + dx * (off + mark), cy);
      ctx.moveTo(cx, cy + dy * off);
      ctx.lineTo(cx, cy + dy * (off + mark));
      ctx.stroke();
    }
  }

  ctx.fillStyle = "#94A3B8";
  ctx.font = "500 18px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  ctx.fillText(
    `Hideaway Lab Passport Studio · 4x6 in (300 DPI) · ${spec.shortLabel} × ${cells.length}컷 · 키오스크 '원본비율/무테' 인화`,
    sheetWidthPx / 2,
    sheetHeightPx - 10
  );
}

const ORACLE_PREWARM_CMD =
  'sudo apt update && sudo apt install -y python3-pip && pip3 install --break-system-packages "rembg[cpu]" pillow && python3 -c "from rembg import new_session; new_session(\'isnet-general-use\'); print(\'READY\')"';

export function PassportStudioApp({
  initialBgEnv,
  geminiReady,
  isCeo,
}: PassportStudioAppProps) {
  const [specId, setSpecId] = useState<PassportSpecId>("kr-passport");
  const spec = PASSPORT_SPECS[specId];

  const [bgHex, setBgHex] = useState<string>("#FFFFFF");
  const [showGuides, setShowGuides] = useState<boolean>(true);
  // Default locked so mobile scrolling never accidentally shifts the auto-framed face
  const [positionLocked, setPositionLocked] = useState<boolean>(true);
  const [transform, setTransform] = useState<EditorTransform>(DEFAULT_TRANSFORM);

  // Retouch ("스튜디오 안전 포샵 + 샤프닝") state
  const [retouchPreset, setRetouchPreset] =
    useState<RetouchPresetId>("passport-safe");
  const [retouch, setRetouch] =
    useState<PassportRetouchOptions>(DEFAULT_RETOUCH);
  const [retouchedSource, setRetouchedSource] =
    useState<DrawablePortrait | null>(null);

  // Uploaded / captured source photo state
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [originalImg, setOriginalImg] = useState<HTMLImageElement | null>(null);
  const [cutoutImg, setCutoutImg] = useState<HTMLImageElement | null>(null);
  const [useCutout, setUseCutout] = useState<boolean>(true);
  const [bgModelUsed, setBgModelUsed] = useState<string | null>(null);

  // Live Guided-Filter edge adjustment (-15..+15, default -2 shaves slight room halo)
  const [edgeAdjust, setEdgeAdjust] = useState<number>(-2);
  const [hasBrowserCache, setHasBrowserCache] = useState<boolean>(false);
  const browserCutoutCacheRef = useRef<BrowserCutoutCache | null>(null);

  // Auto-framing AI landmarks & status
  const [detectedLandmarks, setDetectedLandmarks] =
    useState<PassportFaceLandmarks | null>(null);
  const [autoFraming, setAutoFraming] = useState<boolean>(false);
  const [autoFrameStatus, setAutoFrameStatus] = useState<string | null>(null);

  // Dual-engine background removal status (silently refreshed after instant page render)
  const [bgEnv, setBgEnv] = useState<PassportBgEnvironment>(initialBgEnv);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/passport/remove-bg", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { env?: PassportBgEnvironment } | null) => {
        if (!cancelled && data?.env) {
          setBgEnv(data.env);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const [removingBg, setRemovingBg] = useState<boolean>(false);
  const [bgError, setBgError] = useState<string | null>(null);
  const [copiedHint, setCopiedHint] = useState<boolean>(false);

  // AI Compliance Inspector state
  const [inspecting, setInspecting] = useState<boolean>(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspectionReport, setInspectionReport] =
    useState<PassportInspectionReport | null>(null);

  // Download feedback
  const [exportingType, setExportingType] = useState<
    "online" | "daiso" | "sheet" | null
  >(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Camera capture state
  const [cameraOpen, setCameraOpen] = useState<boolean>(false);
  const [cameraFacing, setCameraFacing] = useState<"user" | "environment">(
    "user"
  );
  const [cameraZoomRange, setCameraZoomRange] = useState<{
    min: number;
    max: number;
    current: number;
  } | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCamInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sheetPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const photoSessionRef = useRef<number>(0);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    initOffsetX: number;
    initOffsetY: number;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    initOffsetX: 0,
    initOffsetY: 0,
  });

  const activeRawImg = useMemo(
    () => (useCutout && cutoutImg ? cutoutImg : originalImg),
    [useCutout, cutoutImg, originalImg]
  );

  // High-res cached studio retouch + Unsharp Mask (up to 2200px longest side!)
  useEffect(() => {
    if (!activeRawImg) {
      setRetouchedSource(null);
      return;
    }

    const needsPixelRetouch =
      retouch.skinSmooth > 0 ||
      retouch.shadowLift > 0 ||
      retouch.autoWhiteBalance ||
      retouch.warmth > 0 ||
      retouch.sharpness > 0;

    if (!needsPixelRetouch) {
      setRetouchedSource(activeRawImg);
      return;
    }

    const maxSide = 2200;
    const scale = Math.min(
      1,
      maxSide / Math.max(activeRawImg.naturalWidth, activeRawImg.naturalHeight)
    );
    const w = Math.max(64, Math.round(activeRawImg.naturalWidth * scale));
    const h = Math.max(64, Math.round(activeRawImg.naturalHeight * scale));

    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const ctx = off.getContext("2d");
    if (!ctx) {
      setRetouchedSource(activeRawImg);
      return;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(activeRawImg, 0, 0, w, h);
    applyStudioRetouchToCanvas(off, retouch);
    setRetouchedSource(off);
  }, [activeRawImg, retouch]);

  // Apply cached landmarks immediately (0ms) to restore exact spec framing
  const applyLandmarksToTransform = useCallback(
    (
      landmarks: PassportFaceLandmarks,
      img: HTMLImageElement,
      targetSpec: PassportPhotoSpec
    ) => {
      const fitted = computeAutoFrameTransform({
        landmarks,
        imgWidth: img.naturalWidth,
        imgHeight: img.naturalHeight,
        spec: targetSpec,
      });
      setTransform((prev) => ({
        ...prev,
        offsetX: fitted.offsetX,
        offsetY: fitted.offsetY,
        zoom: fitted.zoom,
        rotation: fitted.rotation,
        flipX: false,
      }));
      setPositionLocked(true);
      setAutoFrameStatus(
        `${targetSpec.shortLabel} AI 자동 구도 맞춤 완료 (확대 ${Math.round(fitted.zoom * 100)}% · 수평 ${fitted.rotation > 0 ? `+${fitted.rotation}` : fitted.rotation}° · 위치 잠금됨)`
      );
    },
    []
  );

  // Sync allowed background color & re-apply cached auto-frame when spec switches
  useEffect(() => {
    const allowed = spec.allowedBackgrounds.some((b) => b.hex === bgHex);
    if (!allowed) {
      setBgHex(spec.allowedBackgrounds[0].hex);
    }
    setInspectionReport(null);
    setExportNotice(null);

    if (detectedLandmarks && originalImg) {
      applyLandmarksToTransform(detectedLandmarks, originalImg, spec);
    }
  }, [spec, bgHex, detectedLandmarks, originalImg, applyLandmarksToTransform]);

  // Live edge refinement when user slides `edgeAdjust` on browser Guided-Filter cutout
  useEffect(() => {
    const cache = browserCutoutCacheRef.current;
    if (!cache || !hasBrowserCache) return;
    let cancelled = false;
    void renderCutoutFromCache(cache, edgeAdjust).then((updated) => {
      if (!cancelled) {
        setCutoutImg(updated);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [edgeAdjust, hasBrowserCache]);

  // Stop camera cleanly
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraZoomRange(null);
    setCountdown(null);
  }, []);

  // Wide-angle camera startup
  const startCamera = useCallback(
    async (facing: "user" | "environment") => {
      stopCamera();
      setCameraError(null);
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setCameraError(
          "이 브라우저는 실시간 카메라를 지원하지 않습니다. '휴대폰 기본 카메라 초고화질 촬영' 또는 '앨범 선택'을 이용해 주세요."
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        streamRef.current = stream;

        const track = stream.getVideoTracks()[0];
        if (track && typeof track.getCapabilities === "function") {
          const caps = track.getCapabilities() as MediaTrackCapabilities & {
            zoom?: { min?: number; max?: number };
          };
          if (
            caps.zoom &&
            typeof caps.zoom.min === "number" &&
            typeof caps.zoom.max === "number" &&
            caps.zoom.max > caps.zoom.min
          ) {
            const minZoom = caps.zoom.min;
            try {
              await track.applyConstraints({
                advanced: [{ zoom: minZoom } as MediaTrackConstraintSet],
              });
            } catch {
              // Ignore unsupported zoom constraint
            }
            setCameraZoomRange({
              min: minZoom,
              max: Math.min(caps.zoom.max, minZoom + 2),
              current: minZoom,
            });
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "카메라 접근 권한이 거부되었거나 장치를 찾을 수 없습니다.";
        setCameraError(
          `카메라를 열 수 없습니다 (${msg}). '기본 카메라 초고화질 촬영'이나 '앨범 선택'을 이용해 주세요.`
        );
      }
    },
    [stopCamera]
  );

  const handleCameraZoomChange = async (nextZoom: number) => {
    setCameraZoomRange((prev) => (prev ? { ...prev, current: nextZoom } : null));
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: nextZoom } as MediaTrackConstraintSet],
      });
    } catch {
      // Ignore unsupported zoom steps
    }
  };

  useEffect(() => {
    if (cameraOpen) {
      void startCamera(cameraFacing);
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [cameraOpen, cameraFacing, startCamera, stopCamera]);

  // Dual-Engine 0-Cost AI Portrait Background Removal
  const executeBackgroundRemoval = useCallback(
    async (
      img: HTMLImageElement,
      file: File | null,
      sessionId: number,
      engine: "auto" | "browser" | "server" = "auto",
      currentEdgeAdjust = -2
    ) => {
      setRemovingBg(true);
      setBgError(null);

      const runBrowserCutout = async () => {
        const { cutoutImage, modelUsed, cache } =
          await removePortraitBackgroundInBrowser(img, currentEdgeAdjust);
        if (photoSessionRef.current !== sessionId) return;
        browserCutoutCacheRef.current = cache;
        setHasBrowserCache(true);
        setCutoutImg(cutoutImage);
        setUseCutout(true);
        setBgModelUsed(`브라우저 Guided AI (${modelUsed})`);
      };

      const runServerCutout = async () => {
        if (!file) throw new Error("원본 파일이 없습니다.");
        const form = new FormData();
        form.append("image", file);
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 50_000);
        try {
          const res = await fetch("/api/passport/remove-bg", {
            method: "POST",
            body: form,
            signal: controller.signal,
          });
          if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as {
              code?: string;
              error?: string;
              installHint?: string;
            };
            if (errData.code === "REMBG_NOT_INSTALLED") {
              setBgEnv((prev) => ({
                ...prev,
                rembgAvailable: false,
                installHint: errData.installHint || prev.installHint,
              }));
            }
            throw new Error(
              errData.error || `서버 배경 제거 실패 (${res.status})`
            );
          }
          const modelHeader = res.headers.get("X-Passport-Bg-Model");
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const serverImg = await new Promise<HTMLImageElement>(
            (resolve, reject) => {
              const out = new Image();
              out.onload = () => {
                URL.revokeObjectURL(url);
                resolve(out);
              };
              out.onerror = () => {
                URL.revokeObjectURL(url);
                reject(new Error("서버 배경 제거 결과 표시 실패"));
              };
              out.src = url;
            }
          );
          if (photoSessionRef.current !== sessionId) return;
          browserCutoutCacheRef.current = null;
          setHasBrowserCache(false);
          setCutoutImg(serverImg);
          setUseCutout(true);
          setBgModelUsed(`서버 초정밀 1024px (${modelHeader || "isnet"})`);
          setBgEnv((prev) => ({ ...prev, rembgAvailable: true }));
        } finally {
          window.clearTimeout(timer);
        }
      };

      try {
        if (engine === "server") {
          await runServerCutout();
        } else if (engine === "browser") {
          await runBrowserCutout();
        } else {
          // Auto mode: prioritize Oracle 1024px Alpha Matting if installed, else instant browser Guided AI
          if (bgEnv.rembgAvailable && file) {
            try {
              await runServerCutout();
            } catch {
              await runBrowserCutout();
            }
          } else {
            await runBrowserCutout();
          }
        }
      } catch (err) {
        if (photoSessionRef.current === sessionId) {
          setBgError(
            err instanceof Error
              ? err.message
              : "AI 배경 제거 중 오류가 발생했습니다."
          );
        }
      } finally {
        if (photoSessionRef.current === sessionId) {
          setRemovingBg(false);
        }
      }
    },
    [bgEnv.rembgAvailable]
  );

  // Automatic AI Face Framing & Auto-Leveling
  const executeAutoFrame = useCallback(
    async (
      img: HTMLImageElement,
      targetSpec: PassportPhotoSpec,
      sessionId: number,
      forceReanalyze = false
    ) => {
      if (!forceReanalyze && detectedLandmarks) {
        applyLandmarksToTransform(detectedLandmarks, img, targetSpec);
        return;
      }

      if (!geminiReady) {
        setAutoFrameStatus(
          "위치 잠금을 해제한 뒤 드래그 및 슬라이더로 얼굴을 타원에 맞춰 주세요."
        );
        return;
      }

      setAutoFraming(true);
      setAutoFrameStatus("AI가 얼굴 크기·위치·수평 각도를 정밀 분석 중입니다...");

      try {
        const dataUrl = imageToCompactJpegDataUrl(img, 640);
        const res = await fetch("/api/passport/auto-frame", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64: dataUrl,
            mimeType: "image/jpeg",
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          landmarks?: PassportFaceLandmarks | null;
        };

        if (photoSessionRef.current !== sessionId) return;

        if (data.landmarks) {
          setDetectedLandmarks(data.landmarks);
          applyLandmarksToTransform(data.landmarks, img, targetSpec);
        } else {
          setAutoFrameStatus(
            "얼굴 자동 감지 결과가 불명확해 기본 중앙으로 배치했습니다. '드래그 이동'을 켜고 맞춰 주세요."
          );
        }
      } catch {
        if (photoSessionRef.current === sessionId) {
          setAutoFrameStatus(
            "자동 분석이 지연되어 기본 배치로 표시했습니다. 'AI 자동 구도 복원'을 다시 누르거나 직접 조정하실 수 있습니다."
          );
        }
      } finally {
        if (photoSessionRef.current === sessionId) {
          setAutoFraming(false);
        }
      }
    },
    [applyLandmarksToTransform, detectedLandmarks, geminiReady]
  );

  // Load any File into originalImg and AUTOMATICALLY run ① AI Auto-Frame + ② AI White Background Cutout
  const loadPhotoFile = useCallback(
    (file: File) => {
      if (file.size > 15 * 1024 * 1024) {
        setBgError("사진 파일은 최대 15MB까지 업로드할 수 있습니다.");
        return;
      }
      const nextSession = photoSessionRef.current + 1;
      photoSessionRef.current = nextSession;

      browserCutoutCacheRef.current = null;
      setHasBrowserCache(false);
      setEdgeAdjust(-2);
      setBgError(null);
      setInspectError(null);
      setInspectionReport(null);
      setExportNotice(null);
      setCutoutImg(null);
      setBgModelUsed(null);
      setDetectedLandmarks(null);
      setAutoFrameStatus(null);
      setPositionLocked(true);
      setOriginalFile(file);

      const preset = RETOUCH_PRESETS["passport-safe"];
      setRetouchPreset("passport-safe");
      setRetouch({
        skinSmooth: preset.skinSmooth,
        shadowLift: preset.shadowLift,
        autoWhiteBalance: preset.autoWhiteBalance,
        warmth: preset.warmth,
        sharpness: preset.sharpness,
      });
      setTransform({
        ...DEFAULT_TRANSFORM,
        brightness: preset.brightness,
        contrast: preset.contrast,
      });

      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        if (photoSessionRef.current !== nextSession) {
          URL.revokeObjectURL(url);
          return;
        }
        setOriginalImg(img);
        URL.revokeObjectURL(url);

        void executeAutoFrame(img, spec, nextSession, true);
        void executeBackgroundRemoval(img, file, nextSession, "auto", -2);
      };
      img.onerror = () => {
        setBgError(
          "선택한 이미지를 불러올 수 없습니다. JPG, PNG, WEBP 파일을 확인해 주세요."
        );
        URL.revokeObjectURL(url);
      };
      img.src = url;
    },
    [executeAutoFrame, executeBackgroundRemoval, spec]
  );

  const captureCameraFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const capCanvas = document.createElement("canvas");
    capCanvas.width = video.videoWidth;
    capCanvas.height = video.videoHeight;
    const ctx = capCanvas.getContext("2d");
    if (!ctx) return;

    if (cameraFacing === "user") {
      ctx.translate(capCanvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, capCanvas.width, capCanvas.height);

    capCanvas.toBlob(
      (blob) => {
        if (!blob) return;
        const capturedFile = new File(
          [blob],
          `passport-camera-${Date.now()}.jpg`,
          { type: "image/jpeg" }
        );
        loadPhotoFile(capturedFile);
        setCameraOpen(false);
      },
      "image/jpeg",
      0.97
    );
  }, [cameraFacing, loadPhotoFile]);

  // Countdown timer effect
  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      captureCameraFrame();
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, captureCameraFrame]);

  // Render live studio canvas + 4x6 print sheet thumbnail from high-res retouchedSource
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !retouchedSource) return;

    const previewW = spec.highResPx.width;
    const previewH = spec.highResPx.height;
    if (canvas.width !== previewW || canvas.height !== previewH) {
      canvas.width = previewW;
      canvas.height = previewH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    drawPassportComposition(
      ctx,
      previewW,
      previewH,
      retouchedSource,
      bgHex,
      transform
    );
    if (showGuides) {
      drawOfficialGuidesOverlay(ctx, previewW, previewH, spec);
    }

    const sheetCanvas = sheetPreviewCanvasRef.current;
    if (sheetCanvas) {
      const cleanCut = document.createElement("canvas");
      cleanCut.width = spec.highResPx.width;
      cleanCut.height = spec.highResPx.height;
      const cctx = cleanCut.getContext("2d");
      if (cctx) {
        drawPassportComposition(
          cctx,
          cleanCut.width,
          cleanCut.height,
          retouchedSource,
          bgHex,
          transform
        );
        drawPrintSheet4x6(sheetCanvas, cleanCut, spec);
      }
    }
  }, [retouchedSource, bgHex, showGuides, spec, transform]);

  // Pointer drag handlers — ONLY active when `positionLocked === false` so mobile scroll never ruins framing!
  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!retouchedSource || positionLocked) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      initOffsetX: transform.offsetX,
      initOffsetY: transform.offsetY,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (positionLocked || !drag.active || drag.pointerId !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;
    setTransform((prev) => ({
      ...prev,
      offsetX: Math.max(-0.8, Math.min(0.8, drag.initOffsetX + dx)),
      offsetY: Math.max(-0.8, Math.min(0.8, drag.initOffsetY + dy)),
    }));
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current.pointerId === e.pointerId) {
      dragStateRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      loadPhotoFile(file);
    }
  };

  const applyPreset = (id: RetouchPresetId) => {
    const preset = RETOUCH_PRESETS[id];
    setRetouchPreset(id);
    setRetouch({
      skinSmooth: preset.skinSmooth,
      shadowLift: preset.shadowLift,
      autoWhiteBalance: preset.autoWhiteBalance,
      warmth: preset.warmth,
      sharpness: preset.sharpness,
    });
    setTransform((prev) => ({
      ...prev,
      brightness: preset.brightness,
      contrast: preset.contrast,
    }));
  };

  // Build clean (guide-free) composed canvas at requested resolution
  const buildCleanCutCanvas = useCallback(
    (width: number, height: number): HTMLCanvasElement | null => {
      if (!retouchedSource) return null;
      const off = document.createElement("canvas");
      off.width = width;
      off.height = height;
      const ctx = off.getContext("2d");
      if (!ctx) return null;
      drawPassportComposition(
        ctx,
        width,
        height,
        retouchedSource,
        bgHex,
        transform
      );
      return off;
    },
    [retouchedSource, bgHex, transform]
  );

  // Call Gemini Free Tier 7-point official compliance inspector
  const handleInspectPhoto = async () => {
    const clean = buildCleanCutCanvas(
      spec.onlinePx.width,
      spec.onlinePx.height
    );
    if (!clean) return;

    setInspecting(true);
    setInspectError(null);

    try {
      const dataUrl = clean.toDataURL("image/jpeg", 0.94);
      const res = await fetch("/api/passport/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: dataUrl,
          mimeType: "image/jpeg",
          specId: spec.id,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        report?: PassportInspectionReport;
        error?: string;
      };

      if (!res.ok || !data.report) {
        throw new Error(
          data.error || `AI 규격 검수에 실패했습니다 (${res.status}).`
        );
      }

      setInspectionReport(data.report);
    } catch (err) {
      setInspectError(
        err instanceof Error
          ? err.message
          : "AI 규격 검수 중 오류가 발생했습니다."
      );
    } finally {
      setInspecting(false);
    }
  };

  // Download 1: Online portal submission JPG (Gov24 / DS-160, max quality within KB ceiling, 300 DPI JFIF)
  const handleExportOnlineJpeg = async () => {
    const clean = buildCleanCutCanvas(
      spec.onlinePx.width,
      spec.onlinePx.height
    );
    if (!clean) return;

    setExportingType("online");
    setExportNotice(null);

    try {
      const maxBytes = spec.maxOnlineKb * 1024;
      const qualities = [0.97, 0.94, 0.9, 0.85, 0.78, 0.72];
      let chosenBytes: Uint8Array | null = null;

      for (const q of qualities) {
        const raw = await canvasToJpegBytes(clean, q);
        const patched = patchJpegDpi(raw, 300);
        chosenBytes = patched;
        if (patched.byteLength <= maxBytes) break;
      }

      if (!chosenBytes) throw new Error("온라인 제출용 파일 생성에 실패했습니다.");

      const filename = `hideaway-${spec.id}-online-300dpi.jpg`;
      triggerDownload(chosenBytes, filename);
      const kb = Math.max(1, Math.round(chosenBytes.byteLength / 1024));
      setExportNotice(
        `정부24·온라인용 저장 완료: ${spec.onlinePx.width}×${spec.onlinePx.height}px · ${kb}KB · 300 DPI JFIF (${filename})`
      );
    } catch (err) {
      setExportNotice(
        err instanceof Error ? err.message : "다운로드 중 오류가 발생했습니다."
      );
    } finally {
      setExportingType(null);
    }
  };

  // Download 2: Daiso 2,000-won Kiosk Ultra-Sharp 1-Cut JPG (600 DPI JFIF @ 0.98 quality)
  const handleExportDaisoHighResSingle = async () => {
    const clean = buildCleanCutCanvas(
      spec.highResPx.width,
      spec.highResPx.height
    );
    if (!clean) return;

    setExportingType("daiso");
    setExportNotice(null);

    try {
      const raw = await canvasToJpegBytes(clean, 0.98);
      const patched = patchJpegDpi(raw, 600);
      const filename = `hideaway-${spec.id}-daiso-2000won-600dpi.jpg`;
      triggerDownload(patched, filename);
      const kb = Math.max(1, Math.round(patched.byteLength / 1024));
      setExportNotice(
        `다이소 2,000원 증명/여권 메뉴용 저장 완료: ${spec.highResPx.width}×${spec.highResPx.height}px · ${kb}KB · 600 DPI 초고화질 (${filename})`
      );
    } catch (err) {
      setExportNotice(
        err instanceof Error ? err.message : "초고화질 파일 생성에 실패했습니다."
      );
    } finally {
      setExportingType(null);
    }
  };

  // Download 3: 4x6 inch (1800x1200 @ 300 DPI) Print Sheet JPG supersampled from highResPx
  const handleExportPrintSheet4x6 = async () => {
    const clean = buildCleanCutCanvas(
      spec.highResPx.width,
      spec.highResPx.height
    );
    if (!clean) return;

    setExportingType("sheet");
    setExportNotice(null);

    try {
      const sheetCanvas = document.createElement("canvas");
      drawPrintSheet4x6(sheetCanvas, clean, spec);
      const raw = await canvasToJpegBytes(sheetCanvas, 0.97);
      const patched = patchJpegDpi(raw, 300);

      const cutCount = spec.sheetGrid.cols * spec.sheetGrid.rows;
      const filename = `hideaway-${spec.id}-4x6-${cutCount}cuts-300dpi.jpg`;
      triggerDownload(patched, filename);
      const kb = Math.max(1, Math.round(patched.byteLength / 1024));
      setExportNotice(
        `4×6 인화지 ${cutCount}장 배치 저장 완료: 1800×1200px · ${kb}KB · 300 DPI JFIF (${filename})`
      );
    } catch (err) {
      setExportNotice(
        err instanceof Error ? err.message : "인화지 생성 중 오류가 발생했습니다."
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleCopyOracleCmd = async () => {
    try {
      await navigator.clipboard.writeText(ORACLE_PREWARM_CMD);
      setCopiedHint(true);
      window.setTimeout(() => setCopiedHint(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const cutCount = spec.sheetGrid.cols * spec.sheetGrid.rows;

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-20 pt-8 sm:px-6 md:pt-12">
      {/* Studio Header & Privacy Trust Strip */}
      <section className="rounded-3xl border border-emerald-400/25 bg-gradient-to-br from-emerald-500/[0.09] via-[#101319] to-[#0b0d12] p-6 shadow-2xl shadow-black/40 sm:p-8">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-end">
          <div className="max-w-2xl">
            <div className="inline-flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-200">
                <Camera className="h-3.5 w-3.5" />
                HIDEAWAY LAB · PASSPORT STUDIO v3 PRO
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-200">
                <ShieldCheck className="h-3.5 w-3.5" />
                서버 저장 0초 · 2400px 고해상도 · 경계 정제
              </span>
            </div>

            <h1 className="mt-4 break-keep text-2xl font-bold tracking-tight text-white sm:text-3xl lg:text-4xl">
              스마트폰 여권 · 증명사진 AI 스튜디오
            </h1>
            <p className="mt-2.5 break-keep text-sm leading-relaxed text-zinc-300">
              휴대폰 기본 카메라 초고화질 촬영으로{" "}
              <strong className="text-white">AI 자동 구도·각도 맞춤(위치 잠금)</strong>,{" "}
              <strong className="text-white">고정밀 경계 순백 배경 제거</strong>,{" "}
              <strong className="text-white">윤곽 샤프닝·안전 보정</strong>을 한 번에 완성하고{" "}
              <strong className="text-emerald-300">
                다이소 2,000원 인화기 · 정부24 300/600 DPI 파일
              </strong>
              을 무료로 저장합니다.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-zinc-300">
              <span className="block text-[10px] text-zinc-500">배경 제거 AI</span>
              <strong className="text-emerald-300">
                {bgEnv.rembgAvailable
                  ? "서버 1024px Alpha Matting"
                  : "브라우저 Guided Filter AI"}
              </strong>
            </span>
            <span className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-zinc-300">
              <span className="block text-[10px] text-zinc-500">내부 화질</span>
              <strong className="text-cyan-300">2200px · 윤곽 샤프닝</strong>
            </span>
            <span className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-zinc-300">
              <span className="block text-[10px] text-zinc-500">다이소 호환</span>
              <strong className="text-sky-300">600 DPI · 4×6 8컷</strong>
            </span>
          </div>
        </div>
      </section>

      {/* Step 1: Photo Spec Selector */}
      <section className="mt-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-200">
            1. 용도별 공식 규격 선택
          </h2>
          <span className="text-xs text-zinc-400">{spec.badge}</span>
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          {PASSPORT_SPEC_LIST.map((item) => {
            const selected = item.id === specId;
            const itemCuts = item.sheetGrid.cols * item.sheetGrid.rows;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSpecId(item.id)}
                className={`rounded-2xl border p-4 text-left transition ${
                  selected
                    ? "border-emerald-400/60 bg-emerald-500/12 shadow-lg shadow-emerald-950/30"
                    : "border-white/10 bg-[#101218] hover:border-white/25 hover:bg-[#141720]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white">
                    {item.shortLabel}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      selected
                        ? "bg-emerald-400 text-zinc-950"
                        : "bg-white/10 text-zinc-400"
                    }`}
                  >
                    4×6 {itemCuts}장
                  </span>
                </div>
                <p className="mt-1 text-xs text-zinc-300">{item.label}</p>
                <p className="mt-2 font-mono text-[11px] text-zinc-400">
                  온라인 {item.onlinePx.width}×{item.onlinePx.height}px · 다이소용{" "}
                  {item.highResPx.width}×{item.highResPx.height}px
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Hidden File Inputs: 1) Gallery Picker  2) Native HDR Phone Camera */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) loadPhotoFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={nativeCamInputRef}
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) loadPhotoFile(f);
          e.target.value = "";
        }}
      />

      {/* Wide-Angle Live Camera Capture Panel */}
      {cameraOpen && (
        <section className="mt-6 overflow-hidden rounded-3xl border border-emerald-400/40 bg-[#0d1016] p-4 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white">
                실시간 가이드 카메라 ({spec.shortLabel})
              </h3>
              <p className="text-xs text-zinc-400">
                더 선명한 12MP 원본 화질을 원하시면 아래{" "}
                <strong className="text-cyan-300">휴대폰 기본 카메라 촬영</strong>을
                추천합니다.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCameraOpen(false)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white"
              aria-label="카메라 닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {cameraError ? (
            <div className="rounded-2xl border border-rose-400/35 bg-rose-500/10 p-4 text-xs text-rose-200">
              {cameraError}
            </div>
          ) : (
            <div className="mx-auto max-w-lg">
              <div className="relative flex min-h-[320px] max-h-[62vh] w-full items-center justify-center overflow-hidden rounded-2xl border border-white/15 bg-black">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`max-h-[62vh] w-full object-contain ${
                    cameraFacing === "user" ? "-scale-x-100" : ""
                  }`}
                />

                <svg
                  viewBox="0 0 400 400"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  preserveAspectRatio="xMidYMid meet"
                  aria-hidden="true"
                >
                  <rect
                    x="78"
                    y="24"
                    width="244"
                    height="314"
                    rx="10"
                    fill="none"
                    stroke="rgba(255,255,255,0.45)"
                    strokeWidth="1.8"
                    strokeDasharray="6 6"
                  />
                  <line
                    x1="100"
                    y1="162"
                    x2="300"
                    y2="162"
                    stroke="rgba(251,191,36,0.85)"
                    strokeWidth="1.8"
                    strokeDasharray="6 5"
                  />
                  <ellipse
                    cx="200"
                    cy="172"
                    rx="66"
                    ry="92"
                    fill="none"
                    stroke="rgba(52,211,153,0.9)"
                    strokeWidth="2.5"
                    strokeDasharray="8 6"
                  />
                  <path
                    d="M 102 332 Q 142 278 200 278 Q 258 278 298 332"
                    fill="none"
                    stroke="rgba(125,211,252,0.75)"
                    strokeWidth="2"
                    strokeDasharray="6 5"
                  />
                </svg>

                {countdown !== null && countdown > 0 && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/35 backdrop-blur-[1px]">
                    <span className="text-7xl font-black text-emerald-300 drop-shadow-[0_4px_20px_rgba(0,0,0,0.85)]">
                      {countdown}
                    </span>
                  </div>
                )}
              </div>

              {cameraZoomRange && (
                <div className="mt-3 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs">
                  <span className="shrink-0 text-zinc-300">카메라 화각</span>
                  <input
                    type="range"
                    min={cameraZoomRange.min}
                    max={cameraZoomRange.max}
                    step={0.1}
                    value={cameraZoomRange.current}
                    onChange={(e) =>
                      void handleCameraZoomChange(Number(e.target.value))
                    }
                    className="w-full accent-emerald-400"
                  />
                  <span className="shrink-0 font-mono text-emerald-300">
                    {cameraZoomRange.current.toFixed(1)}x
                  </span>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setCameraFacing((prev) =>
                      prev === "user" ? "environment" : "user"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
                >
                  <SwitchCamera className="h-4 w-4" />
                  <span>
                    {cameraFacing === "user" ? "후면 광각 전환" : "전면 셀카 전환"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setCountdown(3)}
                  disabled={countdown !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60"
                >
                  <Camera className="h-4 w-4" />
                  <span>3초 타이머</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCountdown(5)}
                  disabled={countdown !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3.5 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-60"
                >
                  <span>5초 (거치대/원거리)</span>
                </button>
                <button
                  type="button"
                  onClick={captureCameraFrame}
                  disabled={countdown !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  <span>즉시 촬영</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Step 2: Upload / Capture Dropzone */}
      {!originalImg && !cameraOpen && (
        <section className="mt-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center rounded-3xl border-2 border-dashed p-8 text-center transition sm:p-14 ${
              isDragOver
                ? "border-emerald-400 bg-emerald-500/10"
                : "border-white/15 bg-[#0f1218] hover:border-white/30"
            }`}
          >
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-500/15 text-emerald-300">
              <ImagePlus className="h-7 w-7" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-white">
              2. 정면 인물 사진을 초고화질로 촬영하거나 불러오세요
            </h2>
            <p className="mt-2 max-w-xl break-keep text-xs leading-relaxed text-zinc-400">
              <strong className="text-cyan-300">휴대폰 기본 카메라 촬영</strong>을
              사용하면 12MP 이상 HDR 원본 화질 그대로 가져와 사진관처럼 훨씬 선명하게
              완성됩니다. 불러오는 즉시{" "}
              <strong className="text-emerald-300">
                AI 자동 구도·각도 맞춤 + 순백색 배경 제거 + 윤곽 선명 보정
              </strong>
              이 자동 적용됩니다.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => nativeCamInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-zinc-950 transition hover:bg-cyan-300"
              >
                <Smartphone className="h-4 w-4" />
                <span>기본 카메라로 초고화질 촬영 (추천)</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-5 py-3 text-sm font-bold text-zinc-950 transition hover:bg-emerald-300"
              >
                <Upload className="h-4 w-4" />
                <span>앨범에서 사진 선택</span>
              </button>
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/8 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/15"
              >
                <Camera className="h-4 w-4" />
                <span>실시간 가이드 카메라</span>
              </button>
            </div>

            {bgError && (
              <p className="mt-4 text-xs text-rose-300">{bgError}</p>
            )}

            <div className="mt-8 w-full max-w-2xl rounded-2xl border border-white/10 bg-black/35 p-4 text-left">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <Info className="h-3.5 w-3.5" />
                <span>{spec.label} 핵심 규정 &amp; 고화질 팁</span>
              </p>
              <ul className="mt-2 space-y-1.5 text-xs text-zinc-400">
                {spec.rulesSummary.map((rule) => (
                  <li key={rule} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-emerald-400" />
                    <span>{rule}</span>
                  </li>
                ))}
                <li className="flex items-start gap-2 text-cyan-200/90">
                  <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-cyan-400" />
                  <span>
                    밝은 단색 벽 앞에서 <strong>기본 카메라(후면 또는 전면 타이머)</strong>로
                    찍으시면 경계면과 피부 디테일이 사진관 수준으로 가장 깔끔하게 나옵니다.
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Step 3: Interactive Studio Editor */}
      {originalImg && (
        <section className="mt-6 grid gap-6 lg:grid-cols-12">
          {/* Left Column: Live Canvas Preview + Prominent Restore/Lock Bar + 4x6 Preview */}
          <div className="space-y-5 lg:col-span-6">
            <div className="rounded-3xl border border-white/12 bg-[#0e1117] p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white">
                    실시간 규격 편집 캔버스
                  </span>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                    {spec.highResPx.width}×{spec.highResPx.height}px
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowGuides((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                      showGuides
                        ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                        : "border-white/15 bg-white/5 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {showGuides ? (
                      <Eye className="h-3.5 w-3.5" />
                    ) : (
                      <EyeOff className="h-3.5 w-3.5" />
                    )}
                    <span>규격선</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => nativeCamInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/35 bg-cyan-500/12 px-2.5 py-1.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20"
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                    <span>초고화질 촬영</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-white/10"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>사진 변경</span>
                  </button>
                </div>
              </div>

              {/* Auto-Framing & Auto-Cutout Live Status Pill */}
              {(autoFraming || removingBg || autoFrameStatus) && (
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                  {autoFraming || removingBg ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : (
                    <ScanFace className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>
                    {removingBg && autoFraming
                      ? "AI 자동 구도·수평 맞춤 + 고정밀 순백 배경 제거 동시 처리 중..."
                      : removingBg
                        ? "AI 인물 배경 경계 정밀 처리 중..."
                        : autoFrameStatus}
                  </span>
                </div>
              )}

              {/* Interactive Portrait Canvas (Scroll-safe when positionLocked=true!) */}
              <div className="relative flex justify-center rounded-2xl bg-[#07090d] p-4">
                <canvas
                  ref={previewCanvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  style={{
                    aspectRatio: `${spec.physicalMm.width} / ${spec.physicalMm.height}`,
                  }}
                  className={`max-h-[470px] w-full max-w-[360px] rounded-lg border shadow-2xl shadow-black/70 ${
                    positionLocked
                      ? "touch-auto cursor-default border-emerald-400/35"
                      : "touch-none cursor-grab border-amber-400/60 active:cursor-grabbing"
                  }`}
                />
                <span
                  className={`pointer-events-none absolute right-6 top-6 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-bold shadow ${
                    positionLocked
                      ? "bg-zinc-950/80 text-emerald-300"
                      : "bg-amber-400 text-zinc-950"
                  }`}
                >
                  {positionLocked ? (
                    <>
                      <Lock className="h-3 w-3" />
                      <span>위치 잠금</span>
                    </>
                  ) : (
                    <>
                      <Move className="h-3 w-3" />
                      <span>드래그 이동 가능</span>
                    </>
                  )}
                </span>
              </div>

              {/* Prominent 1-Click Auto-Frame Restore + Lock Toggle Bar directly below canvas */}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={autoFraming}
                  onClick={() =>
                    void executeAutoFrame(
                      originalImg,
                      spec,
                      photoSessionRef.current,
                      !detectedLandmarks
                    )
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-2.5 text-xs font-extrabold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60"
                >
                  {autoFraming ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ScanFace className="h-4 w-4" />
                  )}
                  <span>AI 자동 구도·각도 복원</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPositionLocked((v) => !v)}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-bold transition ${
                    positionLocked
                      ? "border-white/15 bg-white/8 text-zinc-100 hover:bg-white/15"
                      : "border-amber-400/60 bg-amber-400/20 text-amber-200 hover:bg-amber-400/30"
                  }`}
                >
                  {positionLocked ? (
                    <>
                      <Unlock className="h-3.5 w-3.5" />
                      <span>잠금 해제 (손으로 이동)</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      <span>위치 잠그기 (터치 방지)</span>
                    </>
                  )}
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span>
                  {positionLocked
                    ? "스크롤 시 틀어지지 않도록 잠겨 있습니다. 이동하려면 [잠금 해제]를 누르세요."
                    : "사진을 드래그해 이동한 뒤 [위치 잠그기]를 눌러 고정하세요."}
                </span>
                {cutoutImg && (
                  <div className="inline-flex rounded-lg border border-white/15 bg-black/40 p-0.5">
                    <button
                      type="button"
                      onClick={() => setUseCutout(true)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        useCutout
                          ? "bg-emerald-400 text-zinc-950"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      AI 흰 배경본
                    </button>
                    <button
                      type="button"
                      onClick={() => setUseCutout(false)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                        !useCutout
                          ? "bg-white text-zinc-950"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      원본 비교
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Live 4x6 Print Sheet Preview */}
            <div className="rounded-3xl border border-white/12 bg-[#0e1117] p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Printer className="h-4 w-4 text-sky-300" />
                  <span>4×6 인화지 실물 배치 미리보기 ({cutCount}컷)</span>
                </div>
                <span className="font-mono text-[10px] text-zinc-400">
                  1800×1200px · 300 DPI
                </span>
              </div>

              <div className="overflow-hidden rounded-xl border border-white/15 bg-white p-1 shadow-inner">
                <canvas
                  ref={sheetPreviewCanvasRef}
                  className="h-auto w-full rounded-lg"
                />
              </div>
              <p className="mt-2.5 break-keep text-[11px] leading-relaxed text-zinc-400">
                다이소·사진관 <strong className="text-zinc-200">일반 4×6 인화</strong>용
                미리보기입니다. 다이소{" "}
                <strong className="text-cyan-300">2,000원 증명/여권 메뉴</strong>를
                쓰실 때는 오른쪽 다운로드에서{" "}
                <strong className="text-cyan-200">초고화질 1장 (600 DPI)</strong>을
                사용하세요.
              </p>
            </div>
          </div>

          {/* Right Column: Dual AI Cutout + Edge Refinement, Retouch+Sharpen, Sliders, AI Inspector, 3 Downloads */}
          <div className="space-y-5 lg:col-span-6">
            {/* A. Dual-Engine 0-Cost AI Background Removal + Guided Edge Refiner */}
            <div className="rounded-3xl border border-emerald-400/25 bg-[#0f131a] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                    <Sparkles className="h-4 w-4 text-emerald-300" />
                    <span>AI 인물 배경 제거 &amp; 경계 정제 (0원)</span>
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    {bgEnv.rembgAvailable
                      ? "서버 1024px Alpha Matting 초정밀 누끼와 브라우저 Guided AI를 모두 지원합니다."
                      : "브라우저 Guided Filter가 원본 윤곽에 맞춰 경계를 정제합니다. 아래 경계 슬라이더로 잔여 테두리를 깔끔히 정리할 수 있습니다."}
                  </p>
                </div>
                {bgModelUsed && (
                  <span className="shrink-0 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] text-emerald-200">
                    {bgModelUsed}
                  </span>
                )}
              </div>

              <div className="mt-3.5 flex flex-wrap items-center gap-2">
                {bgEnv.rembgAvailable && originalFile && (
                  <button
                    type="button"
                    onClick={() =>
                      void executeBackgroundRemoval(
                        originalImg,
                        originalFile,
                        photoSessionRef.current,
                        "server",
                        edgeAdjust
                      )
                    }
                    disabled={removingBg}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60"
                  >
                    {removingBg ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>서버 초정밀 1024px 누끼 처리 중...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>서버 초정밀 누끼 (1024px · 추천)</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    void executeBackgroundRemoval(
                      originalImg,
                      originalFile,
                      photoSessionRef.current,
                      "browser",
                      edgeAdjust
                    )
                  }
                  disabled={removingBg}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition disabled:opacity-60 ${
                    bgEnv.rembgAvailable
                      ? "border border-emerald-400/35 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/20"
                      : "bg-emerald-400 text-zinc-950 hover:bg-emerald-300"
                  }`}
                >
                  {removingBg ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>경계 정제 처리 중...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>브라우저 Guided AI 누끼 다시 실행</span>
                    </>
                  )}
                </button>
              </div>

              {/* Interactive Edge Tightness Slider (eliminates room-wall halos in 20ms!) */}
              {hasBrowserCache && (
                <div className="mt-3.5 rounded-2xl border border-white/10 bg-black/35 p-3">
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-200">
                      경계 미세 조절 (테두리 깎기 ↔ 잔머리 살리기)
                    </span>
                    <span className="font-mono text-emerald-300">
                      {edgeAdjust > 0 ? `+${edgeAdjust}` : edgeAdjust}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-15}
                    max={15}
                    step={1}
                    value={edgeAdjust}
                    onChange={(e) => setEdgeAdjust(Number(e.target.value))}
                    className="w-full accent-emerald-400"
                  />
                  <div className="mt-1 flex justify-between text-[10px] text-zinc-500">
                    <span>-15 (벽 테두리 깔끔히 제거)</span>
                    <span>0 (기본)</span>
                    <span>+15 (잔머리 넓게 살림)</span>
                  </div>
                </div>
              )}

              {/* Background Color Picker */}
              <div className="mt-3.5 border-t border-white/10 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-300">
                    배경 색상
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {spec.allowedBackgrounds.map((bg) => {
                      const active = bgHex === bg.hex;
                      return (
                        <button
                          key={bg.hex}
                          type="button"
                          onClick={() => setBgHex(bg.hex)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                            active
                              ? "border-emerald-400 bg-emerald-500/15 text-white"
                              : "border-white/15 bg-white/5 text-zinc-300 hover:bg-white/10"
                          }`}
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-zinc-500"
                            style={{ backgroundColor: bg.hex }}
                          />
                          <span>{bg.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {bgError && (
                <div className="mt-3 rounded-xl border border-rose-400/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {bgError}
                </div>
              )}

              {/* CEO-only 1-line Oracle 1024px Alpha Matting install hint */}
              {isCeo && !bgEnv.rembgAvailable && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-cyan-400/25 bg-cyan-500/8 px-3 py-2 text-[11px] text-cyan-100">
                  <span className="truncate">
                    CEO 팁: 오라클 서버 1024px 초정밀 누끼(`isnet + Alpha Matting`) 1회 설치 명령:
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyOracleCmd}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md bg-cyan-400/20 px-2 py-1 text-[10px] font-semibold text-cyan-100 hover:bg-cyan-400/30"
                  >
                    {copiedHint ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-300" />
                        <span>복사됨</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>설치 명령 복사</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* B. Studio-Safe Portrait Retouching + Unsharp Mask Sharpening */}
            <div className="rounded-3xl border border-violet-400/25 bg-[#0f1119] p-5">
              <div>
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <Wand2 className="h-4 w-4 text-violet-300" />
                  <span>스튜디오 선명 보정 (안전 포샵 + 윤곽 샤프닝)</span>
                </h3>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  눈·눈썹·머리카락은 Unsharp Mask로 또렷하게 살리고, 얼굴 그림자와 실내 조명 톤만 안전하게 보정합니다.
                </p>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {RETOUCH_PRESET_LIST.map((preset) => {
                  const selected = retouchPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyPreset(preset.id)}
                      className={`rounded-xl border px-2.5 py-2 text-left transition ${
                        selected
                          ? "border-violet-400 bg-violet-500/20 text-white"
                          : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/25"
                      }`}
                    >
                      <span className="block text-[11px] font-bold">
                        {preset.label}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-zinc-400">
                        {preset.badge}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block text-xs">
                  <div className="mb-1 flex justify-between text-zinc-300">
                    <span>윤곽·눈동자 선명화 (샤프닝)</span>
                    <span className="font-mono text-cyan-300">
                      {retouch.sharpness}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    step={2}
                    value={retouch.sharpness}
                    onChange={(e) =>
                      setRetouch((p) => ({
                        ...p,
                        sharpness: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-cyan-400"
                  />
                </label>

                <label className="block text-xs">
                  <div className="mb-1 flex justify-between text-zinc-300">
                    <span>피부 결 자연 정돈</span>
                    <span className="font-mono text-violet-300">
                      {retouch.skinSmooth}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={70}
                    step={2}
                    value={retouch.skinSmooth}
                    onChange={(e) =>
                      setRetouch((p) => ({
                        ...p,
                        skinSmooth: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-violet-400"
                  />
                </label>

                <label className="block text-xs">
                  <div className="mb-1 flex justify-between text-zinc-300">
                    <span>얼굴 그림자 완화 (필라이트)</span>
                    <span className="font-mono text-violet-300">
                      {retouch.shadowLift}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={60}
                    step={2}
                    value={retouch.shadowLift}
                    onChange={(e) =>
                      setRetouch((p) => ({
                        ...p,
                        shadowLift: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-violet-400"
                  />
                </label>

                <label className="block text-xs">
                  <div className="mb-1 flex justify-between text-zinc-300">
                    <span>얼굴 밝기 (배경 영향 없음)</span>
                    <span className="font-mono text-sky-300">
                      {transform.brightness}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={80}
                    max={135}
                    step={1}
                    value={transform.brightness}
                    onChange={(e) =>
                      setTransform((p) => ({
                        ...p,
                        brightness: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-sky-400"
                  />
                </label>

                <label className="block text-xs">
                  <div className="mb-1 flex justify-between text-zinc-300">
                    <span>선명도 (대비)</span>
                    <span className="font-mono text-sky-300">
                      {transform.contrast}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={85}
                    max={125}
                    step={1}
                    value={transform.contrast}
                    onChange={(e) =>
                      setTransform((p) => ({
                        ...p,
                        contrast: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-sky-400"
                  />
                </label>

                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-xs">
                  <span className="text-zinc-300">실내 누런빛 자동 제거</span>
                  <button
                    type="button"
                    onClick={() =>
                      setRetouch((p) => ({
                        ...p,
                        autoWhiteBalance: !p.autoWhiteBalance,
                      }))
                    }
                    className={`rounded-full px-3 py-1 text-[11px] font-bold transition ${
                      retouch.autoWhiteBalance
                        ? "bg-emerald-400 text-zinc-950"
                        : "bg-white/10 text-zinc-400"
                    }`}
                  >
                    {retouch.autoWhiteBalance ? "ON" : "OFF"}
                  </button>
                </div>
              </div>
            </div>

            {/* C. Position, Zoom & Auto-Frame Controls */}
            <div className="rounded-3xl border border-white/12 bg-[#0e1117] p-5">
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <Sliders className="h-4 w-4 text-sky-300" />
                  <span>크기 · 수평 각도 미세 조정</span>
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={autoFraming}
                    onClick={() =>
                      void executeAutoFrame(
                        originalImg,
                        spec,
                        photoSessionRef.current,
                        true
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                  >
                    {autoFraming ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ScanFace className="h-3.5 w-3.5" />
                    )}
                    <span>AI 재분석</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setTransform((prev) => ({ ...prev, flipX: !prev.flipX }))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10"
                  >
                    <FlipHorizontal2 className="h-3.5 w-3.5" />
                    <span>좌우 반전</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (detectedLandmarks && originalImg) {
                        applyLandmarksToTransform(
                          detectedLandmarks,
                          originalImg,
                          spec
                        );
                      } else {
                        setTransform(DEFAULT_TRANSFORM);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>구도 리셋</span>
                  </button>
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className="block text-xs">
                  <div className="mb-1 flex justify-between text-zinc-300">
                    <span>확대 / 축소 (최소 40%)</span>
                    <span className="font-mono text-emerald-300">
                      {Math.round(transform.zoom * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.6}
                    step={0.02}
                    value={transform.zoom}
                    onChange={(e) =>
                      setTransform((p) => ({
                        ...p,
                        zoom: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-emerald-400"
                  />
                </label>

                <label className="block text-xs">
                  <div className="mb-1 flex justify-between text-zinc-300">
                    <span>수평 기울기</span>
                    <span className="font-mono text-emerald-300">
                      {transform.rotation > 0
                        ? `+${transform.rotation}`
                        : transform.rotation}
                      °
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-10}
                    max={10}
                    step={0.5}
                    value={transform.rotation}
                    onChange={(e) =>
                      setTransform((p) => ({
                        ...p,
                        rotation: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-emerald-400"
                  />
                </label>
              </div>
            </div>

            {/* D. AI 7-Point Official Compliance Inspector */}
            <div className="rounded-3xl border border-sky-400/25 bg-[#0e121a] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                    <ShieldCheck className="h-4 w-4 text-sky-300" />
                    <span>외교부 · 대사관 7대 반려 위험 AI 검수</span>
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    완성 사진을 실제 눈으로 검수해 통과 가능성과 보완 팁을 알려드립니다.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleInspectPhoto}
                  disabled={inspecting || !geminiReady}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-sky-300 disabled:opacity-60"
                >
                  {inspecting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>7대 규격 검수 중...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>AI 규격 검수 실행</span>
                    </>
                  )}
                </button>
              </div>

              {inspectError && (
                <div className="mt-3 rounded-xl border border-rose-400/35 bg-rose-500/10 p-3 text-xs text-rose-200">
                  {inspectError}
                </div>
              )}

              {inspectionReport && (
                <div className="mt-4 space-y-3 border-t border-white/10 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-black/40 p-3.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                          inspectionReport.overallVerdict === "PASS"
                            ? "bg-emerald-400 text-zinc-950"
                            : inspectionReport.overallVerdict === "WARN"
                              ? "bg-amber-400 text-zinc-950"
                              : "bg-rose-500 text-white"
                        }`}
                      >
                        {inspectionReport.overallVerdict === "PASS"
                          ? "통과 권장 (PASS)"
                          : inspectionReport.overallVerdict === "WARN"
                            ? "보완 권장 (WARN)"
                            : "반려 위험 (FAIL)"}
                      </span>
                      <span className="font-mono text-sm font-bold text-white">
                        {inspectionReport.score}점
                      </span>
                    </div>
                    <span className="font-mono text-[10px] text-zinc-500">
                      {inspectionReport.modelUsed}
                    </span>
                    <p className="w-full break-keep text-xs text-zinc-200">
                      {inspectionReport.summary}
                    </p>
                  </div>

                  <div className="grid gap-2">
                    {inspectionReport.checks.map((chk) => (
                      <div
                        key={chk.id}
                        className="flex items-start gap-2.5 rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2.5 text-xs"
                      >
                        {chk.status === "pass" ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                        ) : chk.status === "warn" ? (
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                        ) : (
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                        )}
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-white">
                            {chk.label}
                          </span>
                          <p className="mt-0.5 break-keep text-[11px] text-zinc-400">
                            {chk.detail}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {inspectionReport.retakeTips.length > 0 && (
                    <div className="rounded-xl border border-amber-400/25 bg-amber-500/8 p-3 text-xs">
                      <p className="font-semibold text-amber-200">
                        개선 · 재촬영 팁
                      </p>
                      <ul className="mt-1.5 space-y-1 text-[11px] text-amber-100/90">
                        {inspectionReport.retakeTips.map((tip) => (
                          <li key={tip}>• {tip}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* E. 3 Official File Downloads (Gov24 + Daiso 2,000-won Menu + 4x6 Print Sheet) */}
            <div className="rounded-3xl border border-cyan-400/30 bg-gradient-to-br from-[#121723] to-[#0c0f15] p-5">
              <h3 className="text-sm font-bold text-white">
                3. 다이소 · 정부24 공식 규격 파일 다운로드 (무료)
              </h3>
              <p className="mt-1 text-xs text-zinc-400">
                모든 파일에는 <strong className="text-emerald-300">300/600 DPI JFIF 헤더</strong>가
                자동 기록되며, 가이드선은 제거되어 최고 화질로 저장됩니다.
              </p>

              <div className="mt-4 grid gap-2.5">
                <button
                  type="button"
                  onClick={handleExportDaisoHighResSingle}
                  disabled={exportingType !== null}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-cyan-400 p-4 text-left text-zinc-950 transition hover:bg-cyan-300 disabled:opacity-60"
                >
                  <div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                      {exportingType === "daiso" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Printer className="h-4 w-4" />
                      )}
                      <span>다이소 2,000원 「증명/여권 메뉴」용 초고화질 1장 (JPG)</span>
                    </span>
                    <span className="mt-1 block font-mono text-[11px] text-zinc-800">
                      {spec.highResPx.width}×{spec.highResPx.height}px · 600 DPI · 다이소 기기가 자동 8분할 인화
                    </span>
                  </div>
                  <Download className="h-4 w-4 shrink-0" />
                </button>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={handleExportOnlineJpeg}
                    disabled={exportingType !== null}
                    className="flex flex-col items-start rounded-2xl bg-white p-4 text-left text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-60"
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
                      {exportingType === "online" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Download className="h-4 w-4" />
                      )}
                      <span>정부24 · 온라인 제출용 1장</span>
                    </span>
                    <span className="mt-1 font-mono text-[11px] text-zinc-700">
                      {spec.onlinePx.width}×{spec.onlinePx.height}px ·{" "}
                      {spec.maxOnlineKb}KB 이하 · 300 DPI
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportPrintSheet4x6}
                    disabled={exportingType !== null}
                    className="flex flex-col items-start rounded-2xl border border-emerald-400/45 bg-emerald-500/18 p-4 text-left text-emerald-100 transition hover:bg-emerald-500/28 disabled:opacity-60"
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-200">
                      {exportingType === "sheet" ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Printer className="h-4 w-4" />
                      )}
                      <span>다이소 · 사진관 4×6 {cutCount}장 배치</span>
                    </span>
                    <span className="mt-1 font-mono text-[11px] text-emerald-200/80">
                      1800×1200px · 재단선 포함 · 300 DPI
                    </span>
                  </button>
                </div>
              </div>

              {exportNotice && (
                <p className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                  {exportNotice}
                </p>
              )}

              <div className="mt-3.5 rounded-2xl border border-white/10 bg-black/35 p-3.5 text-[11px] leading-relaxed text-zinc-300">
                <p className="font-semibold text-cyan-300">
                  다이소 사진 인화기(폴라폴라) 현장 인화 가이드
                </p>
                <ul className="mt-1.5 space-y-1 text-zinc-400">
                  <li>
                    • <strong className="text-zinc-200">증명/여권 메뉴 (2,000원)</strong>: 위{" "}
                    <strong className="text-cyan-200">초고화질 1장(600 DPI)</strong>을 올리면 기기가 여권 규격 8장으로 자동 인쇄합니다.
                  </li>
                  <li>
                    • <strong className="text-zinc-200">일반 4×6 인화 메뉴</strong>: 위{" "}
                    <strong className="text-emerald-200">4×6 {cutCount}장 배치(300 DPI)</strong>를 일반 사진 1장으로 선택하고{" "}
                    <strong className="text-zinc-200">원본 비율(확대 없음)</strong>로 뽑아 재단선에 맞춰 자르세요.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
