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
  Printer,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  SwitchCamera,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import {
  PASSPORT_SPECS,
  PASSPORT_SPEC_LIST,
  computePrintSheetCells,
  patchJpegDpi,
  type PassportInspectionReport,
  type PassportPhotoSpec,
  type PassportSpecId,
} from "@/lib/passport-specs";
import type { PassportBgEnvironment } from "@/lib/passport-ai";

interface PassportStudioAppProps {
  initialBgEnv: PassportBgEnvironment;
  geminiReady: boolean;
  isCeo: boolean;
}

interface EditorTransform {
  offsetX: number; // normalized fraction of canvas width (-1..1)
  offsetY: number; // normalized fraction of canvas height (-1..1)
  zoom: number; // 0.5..2.8 (1.0 = cover fit)
  rotation: number; // degrees (-10..10)
  flipX: boolean;
  brightness: number; // 80..135 (%)
  contrast: number; // 85..125 (%)
  warmth: number; // 0..20
}

const DEFAULT_TRANSFORM: EditorTransform = {
  offsetX: 0,
  offsetY: 0,
  zoom: 1,
  rotation: 0,
  flipX: false,
  brightness: 103,
  contrast: 102,
  warmth: 0,
};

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

/**
 * Renders the composed portrait onto a target canvas with pure background separation.
 * Background hex stays mathematically exact (#FFFFFF stays #FFFFFF even with lighting edits).
 */
function drawPassportComposition(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  img: HTMLImageElement,
  bgHex: string,
  transform: EditorTransform
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // 1. Pure solid background layer
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, width, height);

  // 2. Portrait layer on an offscreen canvas if warmth tint is enabled,
  // so brightness/contrast/warmth never stain the pure white backdrop.
  const coverScale = Math.max(
    width / img.naturalWidth,
    height / img.naturalHeight
  );
  const drawW = img.naturalWidth * coverScale * transform.zoom;
  const drawH = img.naturalHeight * coverScale * transform.zoom;
  const centerX = width / 2 + transform.offsetX * width;
  const centerY = height / 2 + transform.offsetY * height;

  const filterStr = `brightness(${transform.brightness}%) contrast(${transform.contrast}%)`;

  if (transform.warmth > 0) {
    const off = document.createElement("canvas");
    off.width = width;
    off.height = height;
    const octx = off.getContext("2d");
    if (octx) {
      octx.save();
      octx.translate(centerX, centerY);
      if (transform.flipX) octx.scale(-1, 1);
      octx.rotate((transform.rotation * Math.PI) / 180);
      octx.filter = filterStr;
      octx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      octx.restore();

      // Apply subtle warm tone strictly inside non-transparent portrait pixels
      octx.save();
      octx.globalCompositeOperation = "source-atop";
      octx.fillStyle = `rgba(255, 224, 196, ${(transform.warmth * 0.006).toFixed(3)})`;
      octx.fillRect(0, 0, width, height);
      octx.restore();

      ctx.drawImage(off, 0, 0);
      ctx.restore();
      return;
    }
  }

  ctx.translate(centerX, centerY);
  if (transform.flipX) ctx.scale(-1, 1);
  ctx.rotate((transform.rotation * Math.PI) / 180);
  ctx.filter = filterStr;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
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

  // Crown safe zone band
  ctx.fillStyle = "rgba(16, 185, 129, 0.14)";
  ctx.fillRect(
    0,
    crownMinY * height,
    width,
    (crownMaxY - crownMinY) * height
  );

  // Chin safe zone band
  ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
  ctx.fillRect(0, chinMinY * height, width, (chinMaxY - chinMinY) * height);

  // Vertical center symmetry axis
  ctx.strokeStyle = "rgba(16, 185, 129, 0.55)";
  ctx.lineWidth = Math.max(1.5, width * 0.0022);
  ctx.setLineDash([8, 6]);
  ctx.beginPath();
  ctx.moveTo(width / 2, 0);
  ctx.lineTo(width / 2, height);
  ctx.stroke();

  // Eye line
  ctx.strokeStyle = "rgba(245, 158, 11, 0.85)";
  ctx.lineWidth = Math.max(2, width * 0.0026);
  ctx.setLineDash([10, 6]);
  ctx.beginPath();
  ctx.moveTo(width * 0.12, eyeLineY * height);
  ctx.lineTo(width * 0.88, eyeLineY * height);
  ctx.stroke();

  // Face oval silhouette centered between crown and chin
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

  // Labels with subtle dark pill backing for crisp readability on white background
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
 * Renders the exact 4x6 inch (1800x1200 @ 300 DPI) kiosk print sheet onto a canvas.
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

  const cells = computePrintSheetCells(spec);

  for (const cell of cells) {
    // Draw exact physical-scale portrait cut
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

    // Subtle hairline border so pure white photos remain clearly distinguishable for cutting
    ctx.strokeStyle = "#CBD5E1";
    ctx.lineWidth = 1;
    ctx.strokeRect(cell.x + 0.5, cell.y + 0.5, cell.width - 1, cell.height - 1);

    // Outer corner crop marks (never bleed inside the photo area)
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

  // Tiny footer metadata in outer margin (safe away from photo cuts)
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

export function PassportStudioApp({
  initialBgEnv,
  geminiReady,
  isCeo,
}: PassportStudioAppProps) {
  const [specId, setSpecId] = useState<PassportSpecId>("kr-passport");
  const spec = PASSPORT_SPECS[specId];

  const [bgHex, setBgHex] = useState<string>("#FFFFFF");
  const [showGuides, setShowGuides] = useState<boolean>(true);
  const [transform, setTransform] = useState<EditorTransform>(DEFAULT_TRANSFORM);

  // Uploaded / captured source photo state
  const [originalFile, setOriginalFile] = useState<File | null>(null);
  const [originalImg, setOriginalImg] = useState<HTMLImageElement | null>(null);
  const [cutoutImg, setCutoutImg] = useState<HTMLImageElement | null>(null);
  const [useCutout, setUseCutout] = useState<boolean>(true);
  const [bgModelUsed, setBgModelUsed] = useState<string | null>(null);

  // Background removal environment & progress
  const [bgEnv, setBgEnv] = useState<PassportBgEnvironment>(initialBgEnv);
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
    "online" | "sheet" | null
  >(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Camera capture state
  const [cameraOpen, setCameraOpen] = useState<boolean>(false);
  const [cameraFacing, setCameraFacing] = useState<"user" | "environment">(
    "user"
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sheetPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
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

  const activeImg = useMemo(
    () => (useCutout && cutoutImg ? cutoutImg : originalImg),
    [useCutout, cutoutImg, originalImg]
  );

  // Sync allowed background color when spec switches
  useEffect(() => {
    const allowed = spec.allowedBackgrounds.some((b) => b.hex === bgHex);
    if (!allowed) {
      setBgHex(spec.allowedBackgrounds[0].hex);
    }
    setInspectionReport(null);
    setExportNotice(null);
  }, [spec, bgHex]);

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
    setCountdown(null);
  }, []);

  const startCamera = useCallback(
    async (facing: "user" | "environment") => {
      stopCamera();
      setCameraError(null);
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        setCameraError(
          "이 브라우저는 실시간 카메라를 지원하지 않습니다. 아래 '앨범에서 사진 선택'을 이용해 주세요."
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1280 },
            height: { ideal: 1600 },
          },
          audio: false,
        });
        streamRef.current = stream;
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
          `카메라를 열 수 없습니다 (${msg}). 브라우저 카메라 권한을 허용하거나 사진 파일을 업로드해 주세요.`
        );
      }
    },
    [stopCamera]
  );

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

  // Load any File into originalImg
  const loadPhotoFile = useCallback((file: File) => {
    if (file.size > 15 * 1024 * 1024) {
      setBgError("사진 파일은 최대 15MB까지 업로드할 수 있습니다.");
      return;
    }
    setBgError(null);
    setInspectError(null);
    setInspectionReport(null);
    setExportNotice(null);
    setCutoutImg(null);
    setBgModelUsed(null);
    setOriginalFile(file);
    setTransform(DEFAULT_TRANSFORM);

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      setOriginalImg(img);
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      setBgError("선택한 이미지를 불러올 수 없습니다. JPG, PNG, WEBP 파일을 확인해 주세요.");
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }, []);

  const captureCameraFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const capCanvas = document.createElement("canvas");
    capCanvas.width = video.videoWidth;
    capCanvas.height = video.videoHeight;
    const ctx = capCanvas.getContext("2d");
    if (!ctx) return;

    // If front-facing camera, capture mirrored to match user's live preview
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
      0.95
    );
  }, [cameraFacing, loadPhotoFile]);

  // 3-second shutter countdown effect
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

  // Render live studio canvas + 4x6 print sheet thumbnail whenever composition changes
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !activeImg) return;

    const previewW = spec.onlinePx.width * 2;
    const previewH = spec.onlinePx.height * 2;
    if (canvas.width !== previewW || canvas.height !== previewH) {
      canvas.width = previewW;
      canvas.height = previewH;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    drawPassportComposition(ctx, previewW, previewH, activeImg, bgHex, transform);
    if (showGuides) {
      drawOfficialGuidesOverlay(ctx, previewW, previewH, spec);
    }

    // Also update live 4x6 sheet preview thumbnail
    const sheetCanvas = sheetPreviewCanvasRef.current;
    if (sheetCanvas) {
      const cleanCut = document.createElement("canvas");
      cleanCut.width = spec.onlinePx.width;
      cleanCut.height = spec.onlinePx.height;
      const cctx = cleanCut.getContext("2d");
      if (cctx) {
        drawPassportComposition(
          cctx,
          cleanCut.width,
          cleanCut.height,
          activeImg,
          bgHex,
          transform
        );
        drawPrintSheet4x6(sheetCanvas, cleanCut, spec);
      }
    }
  }, [activeImg, bgHex, showGuides, spec, transform]);

  // Pointer drag handlers for smooth pan on both mobile touch and mouse
  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!activeImg) return;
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
    if (!drag.active || drag.pointerId !== e.pointerId) return;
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

  // Call 0-cost server `rembg` API
  const handleRemoveBackground = async () => {
    if (!originalFile) return;
    setRemovingBg(true);
    setBgError(null);
    setInspectionReport(null);

    try {
      const form = new FormData();
      form.append("image", originalFile);

      const res = await fetch("/api/passport/remove-bg", {
        method: "POST",
        body: form,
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
          errData.error || `배경 제거 요청에 실패했습니다 (${res.status}).`
        );
      }

      const modelHeader = res.headers.get("X-Passport-Bg-Model");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      await new Promise<void>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          setCutoutImg(img);
          setUseCutout(true);
          setBgModelUsed(modelHeader || "rembg (u2net_human_seg)");
          setBgEnv((prev) => ({ ...prev, rembgAvailable: true }));
          URL.revokeObjectURL(url);
          resolve();
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("배경 제거 결과 이미지를 표시하지 못했습니다."));
        };
        img.src = url;
      });
    } catch (err) {
      setBgError(
        err instanceof Error
          ? err.message
          : "AI 배경 제거 중 오류가 발생했습니다."
      );
    } finally {
      setRemovingBg(false);
    }
  };

  // Build clean (guide-free) composed canvas at requested resolution
  const buildCleanCutCanvas = useCallback(
    (width: number, height: number): HTMLCanvasElement | null => {
      if (!activeImg) return null;
      const off = document.createElement("canvas");
      off.width = width;
      off.height = height;
      const ctx = off.getContext("2d");
      if (!ctx) return null;
      drawPassportComposition(ctx, width, height, activeImg, bgHex, transform);
      return off;
    },
    [activeImg, bgHex, transform]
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
      const dataUrl = clean.toDataURL("image/jpeg", 0.9);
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

  // Download 1: Online portal submission JPG with strict KB ceiling & true 300 DPI JFIF header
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
      const qualities = [0.95, 0.9, 0.84, 0.78, 0.72, 0.65];
      let chosenBytes: Uint8Array | null = null;

      for (const q of qualities) {
        const raw = await canvasToJpegBytes(clean, q);
        const patched = patchJpegDpi(raw, 300);
        chosenBytes = patched;
        if (patched.byteLength <= maxBytes) {
          break;
        }
      }

      if (!chosenBytes) {
        throw new Error("온라인 제출용 파일 생성에 실패했습니다.");
      }

      const filename = `hideaway-${spec.id}-online-300dpi.jpg`;
      triggerDownload(chosenBytes, filename);
      const kb = Math.max(1, Math.round(chosenBytes.byteLength / 1024));
      setExportNotice(
        `온라인 제출용 파일 저장 완료: ${spec.onlinePx.width}×${spec.onlinePx.height}px · ${kb}KB · 300 DPI JFIF 적용 (${filename})`
      );
    } catch (err) {
      setExportNotice(
        err instanceof Error ? err.message : "다운로드 중 오류가 발생했습니다."
      );
    } finally {
      setExportingType(null);
    }
  };

  // Download 2: 4x6 inch (1800x1200 @ 300 DPI) Print Sheet JPG with exact physical-scale grid & crop marks
  const handleExportPrintSheet4x6 = async () => {
    const clean = buildCleanCutCanvas(
      spec.onlinePx.width,
      spec.onlinePx.height
    );
    if (!clean) return;

    setExportingType("sheet");
    setExportNotice(null);

    try {
      const sheetCanvas = document.createElement("canvas");
      drawPrintSheet4x6(sheetCanvas, clean, spec);
      const raw = await canvasToJpegBytes(sheetCanvas, 0.94);
      const patched = patchJpegDpi(raw, 300);

      const cutCount = spec.sheetGrid.cols * spec.sheetGrid.rows;
      const filename = `hideaway-${spec.id}-4x6-${cutCount}cuts-300dpi.jpg`;
      triggerDownload(patched, filename);
      const kb = Math.max(1, Math.round(patched.byteLength / 1024));
      setExportNotice(
        `4×6 인화지 배치 파일 저장 완료: 1800×1200px (${cutCount}컷) · ${kb}KB · 300 DPI JFIF 적용 (${filename})`
      );
    } catch (err) {
      setExportNotice(
        err instanceof Error ? err.message : "인화지 생성 중 오류가 발생했습니다."
      );
    } finally {
      setExportingType(null);
    }
  };

  const handleCopyInstallHint = async () => {
    try {
      await navigator.clipboard.writeText(bgEnv.installHint);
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
                HIDEAWAY LAB · FLAGSHIP WEB APP 01
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-200">
                <ShieldCheck className="h-3.5 w-3.5" />
                서버 사진 저장 0초 · 처리 즉시 자동 파기
              </span>
            </div>

            <h1 className="mt-4 break-keep text-2xl font-bold tracking-tight text-white sm:text-3xl lg:text-4xl">
              스마트폰 여권 · 증명사진 AI 스튜디오
            </h1>
            <p className="mt-2.5 break-keep text-sm leading-relaxed text-zinc-300">
              사진관에 가지 않아도 스마트폰 촬영 한 번으로{" "}
              <strong className="text-white">AI 순백색 배경 제거</strong>,{" "}
              <strong className="text-white">외교부 7대 반려 항목 AI 검수</strong>,{" "}
              <strong className="text-emerald-300">
                정부24 온라인용 300 DPI 파일 + 4×6 인화지 8장 배치
              </strong>
              까지 무료로 완성합니다.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-xs">
            <span className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-zinc-300">
              <span className="block text-[10px] text-zinc-500">해상도 규격</span>
              <strong className="text-emerald-300">300 DPI JFIF</strong>
            </span>
            <span className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-zinc-300">
              <span className="block text-[10px] text-zinc-500">인화지 출력</span>
              <strong className="text-sky-300">4×6 ({cutCount}장 실물비율)</strong>
            </span>
            <span className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-zinc-300">
              <span className="block text-[10px] text-zinc-500">배경 엔진</span>
              <strong
                className={
                  bgEnv.rembgAvailable ? "text-emerald-300" : "text-amber-300"
                }
              >
                {bgEnv.rembgAvailable ? "AI 누끼 가동 중" : "수동 배경 모드"}
              </strong>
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
                  온라인 {item.onlinePx.width}×{item.onlinePx.height}px · 최대{" "}
                  {item.maxOnlineKb}KB
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Mobile / Webcam Capture Modal */}
      {cameraOpen && (
        <section className="mt-6 overflow-hidden rounded-3xl border border-emerald-400/40 bg-[#0d1016] p-4 sm:p-6">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white">
                실시간 가이드 카메라 촬영 ({spec.shortLabel})
              </h3>
              <p className="text-xs text-zinc-400">
                밝은 단색 벽 앞에서 정면을 바라보고, 정수리와 턱을 초록색 타원에 맞춰 주세요.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCameraOpen(false)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-zinc-300 hover:bg-white/10 hover:text-white"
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
            <div className="mx-auto max-w-md">
              <div
                className="relative overflow-hidden rounded-2xl border border-white/15 bg-black"
                style={{
                  aspectRatio: `${spec.physicalMm.width} / ${spec.physicalMm.height}`,
                }}
              >
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  autoPlay
                  className={`h-full w-full object-cover ${
                    cameraFacing === "user" ? "-scale-x-100" : ""
                  }`}
                />

                {/* Translucent Official Silhouette Guide Overlay */}
                <svg
                  viewBox="0 0 350 450"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  aria-hidden="true"
                >
                  {/* Eye line */}
                  <line
                    x1="40"
                    y1="198"
                    x2="310"
                    y2="198"
                    stroke="rgba(251,191,36,0.85)"
                    strokeWidth="2"
                    strokeDasharray="8 6"
                  />
                  {/* Vertical center line */}
                  <line
                    x1="175"
                    y1="15"
                    x2="175"
                    y2="435"
                    stroke="rgba(52,211,153,0.45)"
                    strokeWidth="1.5"
                    strokeDasharray="6 6"
                  />
                  {/* Head oval */}
                  <ellipse
                    cx="175"
                    cy="210"
                    rx="94"
                    ry="135"
                    fill="none"
                    stroke="rgba(52,211,153,0.92)"
                    strokeWidth="3"
                    strokeDasharray="10 7"
                  />
                  {/* Shoulder hint curve */}
                  <path
                    d="M 45 440 Q 95 368 175 368 Q 255 368 305 440"
                    fill="none"
                    stroke="rgba(125,211,252,0.8)"
                    strokeWidth="2.5"
                    strokeDasharray="8 6"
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

              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    setCameraFacing((prev) =>
                      prev === "user" ? "environment" : "user"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
                >
                  <SwitchCamera className="h-4 w-4" />
                  <span>
                    {cameraFacing === "user" ? "후면 카메라 전환" : "전면 카메라 전환"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setCountdown(3)}
                  disabled={countdown !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60"
                >
                  <Camera className="h-4 w-4" />
                  <span>3초 타이머 촬영</span>
                </button>
                <button
                  type="button"
                  onClick={captureCameraFrame}
                  disabled={countdown !== null}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-60"
                >
                  <span>즉시 촬영</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Hidden File Input */}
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

      {/* Step 2: Upload / Capture Dropzone when no photo is loaded yet */}
      {!activeImg && !cameraOpen && (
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
              2. 정면 인물 사진을 촬영하거나 불러오세요
            </h2>
            <p className="mt-2 max-w-lg break-keep text-xs leading-relaxed text-zinc-400">
              어깨가 수평이고 정면을 바라본 밝은 사진일수록 통과율이 높아집니다.
              JPG · PNG · WEBP (최대 15MB) 지원 · 업로드된 사진은 서버에 저장되지 않습니다.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setCameraOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-5 py-3 text-sm font-bold text-zinc-950 transition hover:bg-emerald-300"
              >
                <Camera className="h-4 w-4" />
                <span>가이드 카메라로 바로 촬영</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/8 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/15"
              >
                <Upload className="h-4 w-4" />
                <span>앨범에서 사진 선택</span>
              </button>
            </div>

            {bgError && (
              <p className="mt-4 text-xs text-rose-300">{bgError}</p>
            )}

            {/* Official Spec Quick Checklist */}
            <div className="mt-8 w-full max-w-2xl rounded-2xl border border-white/10 bg-black/35 p-4 text-left">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <Info className="h-3.5 w-3.5" />
                <span>{spec.label} 핵심 규정</span>
              </p>
              <ul className="mt-2 space-y-1.5 text-xs text-zinc-400">
                {spec.rulesSummary.map((rule) => (
                  <li key={rule} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-emerald-400" />
                    <span>{rule}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* Step 3: Interactive Studio Editor (Visible once photo is loaded) */}
      {activeImg && (
        <section className="mt-6 grid gap-6 lg:grid-cols-12">
          {/* Left Column: Live Canvas Preview + 4x6 Sheet Preview */}
          <div className="space-y-5 lg:col-span-6">
            <div className="rounded-3xl border border-white/12 bg-[#0e1117] p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white">
                    실시간 규격 편집 캔버스
                  </span>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                    {spec.onlinePx.width}×{spec.onlinePx.height}px
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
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
                    <span>규격선 {showGuides ? "켜짐" : "꺼짐"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-white/10"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>재촬영</span>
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

              {/* Interactive Draggable Portrait Canvas */}
              <div className="flex justify-center rounded-2xl bg-[#07090d] p-4">
                <canvas
                  ref={previewCanvasRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  style={{
                    aspectRatio: `${spec.physicalMm.width} / ${spec.physicalMm.height}`,
                  }}
                  className="max-h-[470px] w-full max-w-[360px] touch-none cursor-grab rounded-lg border border-white/20 shadow-2xl shadow-black/70 active:cursor-grabbing"
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                <span>
                  사진을 손가락이나 마우스로 드래그해 얼굴 위치를 맞추세요. (규격선은 저장 파일에 포함되지 않습니다)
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
                      AI 배경 제거본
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
                사진관 · 다이소 · 편의점 인화 키오스크에서{" "}
                <strong className="text-zinc-200">
                  4×6 인치 (10.2×15.2cm) · 이미지 풀(원본 비율/확대 없음)
                </strong>
                로 출력 후 회색 모서리 절단선에 맞춰 자르면 정확한 실물 규격(
                {spec.physicalMm.width}×{spec.physicalMm.height}mm)이 됩니다.
              </p>
            </div>
          </div>

          {/* Right Column: AI Cutout, Lighting/Position Sliders, AI Inspector, Instant Downloads */}
          <div className="space-y-5 lg:col-span-6">
            {/* A. 0-Cost AI Portrait Background Removal */}
            <div className="rounded-3xl border border-emerald-400/25 bg-[#0f131a] p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                    <Sparkles className="h-4 w-4 text-emerald-300" />
                    <span>AI 인물 정밀 배경 제거 (0원)</span>
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    인물 머리카락·어깨 경계를 분리하고 규격에 맞는 순백색(또는 단색) 배경으로 자동 교체합니다.
                  </p>
                </div>
                {bgModelUsed && (
                  <span className="shrink-0 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] text-emerald-200">
                    완료 · {bgModelUsed}
                  </span>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleRemoveBackground}
                  disabled={removingBg || !originalFile}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-3 text-xs font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60"
                >
                  {removingBg ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>AI 배경 제거 처리 중... (첫 실행 10~20초)</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      <span>
                        {cutoutImg
                          ? "AI 배경 제거 다시 실행"
                          : "원클릭 AI 순백색 배경 만들기"}
                      </span>
                    </>
                  )}
                </button>
              </div>

              {/* Background Color Picker */}
              <div className="mt-4 border-t border-white/10 pt-3.5">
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

              {/* Rembg Missing Notice (Graceful Fallback + CEO 1-Click Install Hint) */}
              {(!bgEnv.rembgAvailable || bgError) && (
                <div className="mt-3.5 rounded-2xl border border-amber-400/35 bg-amber-500/10 p-3.5 text-xs text-amber-100">
                  <p className="font-semibold text-amber-200">
                    {bgError ||
                      "현재 서버에 무료 AI 배경 제거 패키지(rembg)가 설치 전 상태입니다."}
                  </p>
                  <p className="mt-1 text-[11px] text-amber-100/80">
                    밝은 벽 앞에서 촬영한 사진은 배경 제거 없이도 규격 자르기·조명 보정·AI 검수·300 DPI 출력을 바로 이용하실 수 있습니다.
                  </p>
                  {isCeo && !bgEnv.rembgAvailable && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-black/45 px-3 py-2 font-mono text-[11px] text-emerald-200">
                      <code className="truncate">{bgEnv.installHint}</code>
                      <button
                        type="button"
                        onClick={handleCopyInstallHint}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/10 px-2 py-1 text-[10px] font-sans font-semibold text-white hover:bg-white/20"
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
              )}
            </div>

            {/* B. Position, Zoom, Rotation & Studio Lighting Sliders */}
            <div className="rounded-3xl border border-white/12 bg-[#0e1117] p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                  <Sliders className="h-4 w-4 text-sky-300" />
                  <span>구도 · 수평 · 스튜디오 조명 미세 조정</span>
                </h3>
                <div className="flex items-center gap-1.5">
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
                    onClick={() => setTransform(DEFAULT_TRANSFORM)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>초기화</span>
                  </button>
                </div>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className="block text-xs">
                  <div className="mb-1 flex justify-between text-zinc-300">
                    <span>확대 / 축소</span>
                    <span className="font-mono text-emerald-300">
                      {Math.round(transform.zoom * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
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
                      {transform.rotation > 0 ? `+${transform.rotation}` : transform.rotation}°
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

                <label className="block text-xs sm:col-span-2">
                  <div className="mb-1 flex justify-between text-zinc-300">
                    <span>스튜디오 피부톤 보정 (과도한 보정은 반려될 수 있음)</span>
                    <span className="font-mono text-amber-300">
                      {transform.warmth}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={20}
                    step={1}
                    value={transform.warmth}
                    onChange={(e) =>
                      setTransform((p) => ({
                        ...p,
                        warmth: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-amber-400"
                  />
                </label>
              </div>
            </div>

            {/* C. AI 7-Point Official Compliance Inspector */}
            <div className="rounded-3xl border border-sky-400/25 bg-[#0e121a] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-white">
                    <ShieldCheck className="h-4 w-4 text-sky-300" />
                    <span>외교부 · 대사관 7대 반려 위험 AI 검수</span>
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    배경 균일성, 머리 비율, 정면 응시, 무표정, 눈·안경 반사, 흰 옷 경계, 선명도를 실제 사진으로 진단합니다.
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
                      <span>7대 규격 AI 검수 중...</span>
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>AI 규격 검수 실행</span>
                    </>
                  )}
                </button>
              </div>

              {!geminiReady && (
                <p className="mt-3 text-xs text-amber-300">
                  서버에 GEMINI_API_KEY가 설정되어 있지 않아 AI 검수가 비활성화되어 있습니다.
                </p>
              )}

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

            {/* D. 300 DPI Official File Downloads (Online + 4x6 Print Sheet) */}
            <div className="rounded-3xl border border-white/15 bg-gradient-to-br from-[#121620] to-[#0c0f15] p-5">
              <h3 className="text-sm font-bold text-white">
                3. 300 DPI 공식 규격 파일 다운로드 (무료)
              </h3>
              <p className="mt-1 text-xs text-zinc-400">
                모든 JPG 파일에는 정부24 · 대사관 포털이 요구하는{" "}
                <strong className="text-emerald-300">300 DPI JFIF 헤더</strong>가
                자동 기록되며, 가이드선은 깔끔히 제거되어 저장됩니다.
              </p>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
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
                    <span>온라인 제출용 1장 (JPG)</span>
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
                    <span>4×6 인화지 {cutCount}장 배치 (JPG)</span>
                  </span>
                  <span className="mt-1 font-mono text-[11px] text-emerald-200/80">
                    1800×1200px · 재단선 포함 · 300 DPI
                  </span>
                </button>
              </div>

              {exportNotice && (
                <p className="mt-3 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-200">
                  {exportNotice}
                </p>
              )}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
