/**
 * Studio-safe Portrait Retouch Engine (v2 — High-Res + Unsharp Mask Sharpening)
 *
 * Strictly preserves facial geometry (zero eye/jaw/nose warping so e-passport
 * biometric verification is never compromised) and only operates on foreground
 * portrait pixels so pure `#FFFFFF` backdrops stay mathematically untouched.
 */

export type RetouchPresetId = "none" | "passport-safe" | "id-studio";

export interface PassportRetouchOptions {
  /** Edge-preserving skin texture softening (0..70) */
  skinSmooth: number;
  /** Fill-light shadow lift for under-eye / chin shadows (0..60) */
  shadowLift: number;
  /** Neutralize yellow fluorescent / blue shade cast (boolean) */
  autoWhiteBalance: boolean;
  /** Subtle healthy studio warmth (0..20) */
  warmth: number;
  /** DSLR-style Unsharp Mask detail sharpening for eyes/hair/edges (0..60) */
  sharpness: number;
}

export interface RetouchPresetConfig extends PassportRetouchOptions {
  id: RetouchPresetId;
  label: string;
  badge: string;
  description: string;
  brightness: number;
  contrast: number;
}

export const RETOUCH_PRESETS: Record<RetouchPresetId, RetouchPresetConfig> = {
  none: {
    id: "none",
    label: "보정 없음",
    badge: "원본 그대로",
    description: "촬영 원본 색감과 질감을 그대로 유지합니다.",
    skinSmooth: 0,
    shadowLift: 0,
    autoWhiteBalance: false,
    warmth: 0,
    sharpness: 0,
    brightness: 100,
    contrast: 100,
  },
  "passport-safe": {
    id: "passport-safe",
    label: "여권 선명 보정",
    badge: "외교부 통과 추천",
    description:
      "윤곽·눈동자는 또렷하게 살리면서 실내 그림자·누런 조명·피부 잡티만 은은하게 정돈합니다.",
    skinSmooth: 14,
    shadowLift: 20,
    autoWhiteBalance: true,
    warmth: 2,
    sharpness: 24,
    brightness: 103,
    contrast: 104,
  },
  "id-studio": {
    id: "id-studio",
    label: "증명·이력서 화사",
    badge: "스튜디오 톤",
    description:
      "반명함·이력서용으로 피부 톤과 조명을 사진관처럼 밝고 선명하게 보정합니다.",
    skinSmooth: 34,
    shadowLift: 30,
    autoWhiteBalance: true,
    warmth: 5,
    sharpness: 20,
    brightness: 106,
    contrast: 104,
  },
};

export const RETOUCH_PRESET_LIST: readonly RetouchPresetConfig[] = [
  RETOUCH_PRESETS.none,
  RETOUCH_PRESETS["passport-safe"],
  RETOUCH_PRESETS["id-studio"],
] as const;

/**
 * Pure pixel-buffer processor (also unit-testable in Node without DOM)
 * that applies auto white balance, fill-light shadow lift, edge-preserving
 * skin smoothing, studio warmth, and Unsharp Mask detail sharpening strictly
 * to opaque foreground pixels.
 */
export function applyStudioRetouchToPixels(params: {
  src: Uint8ClampedArray;
  blurred?: Uint8ClampedArray | null;
  detailBlurred?: Uint8ClampedArray | null;
  options: PassportRetouchOptions;
}): Uint8ClampedArray {
  const { src, blurred, detailBlurred, options } = params;
  const out = new Uint8ClampedArray(src);
  const len = src.length;

  const hasSmooth = options.skinSmooth > 0 && blurred && blurred.length === len;
  const hasShadow = options.shadowLift > 0;
  const hasWb = options.autoWhiteBalance;
  const hasWarmth = options.warmth > 0;
  const hasSharpen =
    options.sharpness > 0 &&
    detailBlurred &&
    detailBlurred.length === len;

  if (!hasSmooth && !hasShadow && !hasWb && !hasWarmth && !hasSharpen) {
    return out;
  }

  // 1. Compute conservative Auto White Balance gains from foreground midtones
  let gainR = 1;
  let gainG = 1;
  let gainB = 1;

  if (hasWb) {
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let count = 0;
    for (let i = 0; i < len; i += 16) {
      const a = src[i + 3];
      if (a < 180) continue;
      const r = src[i];
      const g = src[i + 1];
      const b = src[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > 50 && lum < 225) {
        sumR += r;
        sumG += g;
        sumB += b;
        count += 1;
      }
    }
    if (count > 50) {
      const avgR = sumR / count;
      const avgG = sumG / count;
      const avgB = sumB / count;
      const gray = (avgR + avgG + avgB) / 3;
      const clampGain = (raw: number) =>
        Math.max(0.91, Math.min(1.11, 1 + (raw - 1) * 0.45));
      if (avgR > 10) gainR = clampGain(gray / avgR);
      if (avgG > 10) gainG = clampGain(gray / avgG);
      if (avgB > 10) gainB = clampGain(gray / avgB);
    }
  }

  const smoothStrength = Math.max(0, Math.min(70, options.skinSmooth)) / 100;
  const shadowStrength =
    (Math.max(0, Math.min(60, options.shadowLift)) / 100) * 0.65;
  const warmthStrength = Math.max(0, Math.min(20, options.warmth)) / 100;
  const sharpAmount = (Math.max(0, Math.min(60, options.sharpness)) / 100) * 1.35;

  const shadowLut = new Uint8Array(256);
  for (let v = 0; v < 256; v += 1) {
    const n = v / 255;
    const lifted =
      n + shadowStrength * Math.pow(1 - n, 2.2) * Math.pow(n, 0.55);
    shadowLut[v] = Math.max(0, Math.min(255, Math.round(lifted * 255)));
  }

  for (let i = 0; i < len; i += 4) {
    const a = src[i + 3];
    // Never touch transparent background pixels
    if (a < 8) continue;

    let r = src[i];
    let g = src[i + 1];
    let b = src[i + 2];

    // A. Edge-preserving skin smoothing (keeps eyes/brows/hair crisp)
    if (hasSmooth && blurred) {
      const br = blurred[i];
      const bg = blurred[i + 1];
      const bb = blurred[i + 2];
      const diff = (Math.abs(r - br) + Math.abs(g - bg) + Math.abs(b - bb)) / 3;
      if (diff < 24) {
        const edgeKeep = 1 - diff / 24;
        const isSkinTone =
          r > 80 && g > 42 && b > 26 && r > g && r > b && r - b > 10;
        const regionWeight = isSkinTone ? 1.0 : 0.15;
        const blend = smoothStrength * 0.65 * edgeKeep * regionWeight;
        r = r + (br - r) * blend;
        g = g + (bg - g) * blend;
        b = b + (bb - b) * blend;
      }
    }

    // B. DSLR-style Unsharp Mask sharpening (crispens eyes, eyebrows, hair without boosting noise)
    if (hasSharpen && detailBlurred && a > 200) {
      const dr = src[i] - detailBlurred[i];
      const dg = src[i + 1] - detailBlurred[i + 1];
      const db = src[i + 2] - detailBlurred[i + 2];
      const detailMag = (Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / 3;
      if (detailMag > 4) {
        const gain = sharpAmount * Math.min(1, (detailMag - 4) / 14);
        r += dr * gain;
        g += dg * gain;
        b += db * gain;
      }
    }

    // C. Auto white balance
    if (hasWb) {
      r *= gainR;
      g *= gainG;
      b *= gainB;
    }

    // D. Studio fill-light shadow lift
    if (hasShadow) {
      r = shadowLut[Math.max(0, Math.min(255, Math.round(r)))];
      g = shadowLut[Math.max(0, Math.min(255, Math.round(g)))];
      b = shadowLut[Math.max(0, Math.min(255, Math.round(b)))];
    }

    // E. Subtle studio skin warmth
    if (hasWarmth) {
      r = r * (1 + warmthStrength * 0.24) + warmthStrength * 8;
      g = g * (1 + warmthStrength * 0.08) + warmthStrength * 3;
      b = b * (1 - warmthStrength * 0.12);
    }

    out[i] = Math.max(0, Math.min(255, Math.round(r)));
    out[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
    out[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
  }

  return out;
}

/**
 * Applies studio-safe retouching + Unsharp Mask sharpening in-place onto
 * an offscreen high-res portrait canvas (preserving pure transparent backdrop).
 */
export function applyStudioRetouchToCanvas(
  canvas: HTMLCanvasElement,
  options: PassportRetouchOptions
) {
  const needsProcess =
    options.skinSmooth > 0 ||
    options.shadowLift > 0 ||
    options.autoWhiteBalance ||
    options.warmth > 0 ||
    options.sharpness > 0;
  if (!needsProcess) return;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  const { width, height } = canvas;
  const imgData = ctx.getImageData(0, 0, width, height);

  let blurredPixels: Uint8ClampedArray | null = null;
  if (options.skinSmooth > 0) {
    const blurCanvas = document.createElement("canvas");
    blurCanvas.width = width;
    blurCanvas.height = height;
    const bctx = blurCanvas.getContext("2d", { willReadFrequently: true });
    if (bctx) {
      const blurPx = Math.max(2.5, Math.min(6, width * 0.004));
      bctx.filter = `blur(${blurPx.toFixed(1)}px)`;
      bctx.drawImage(canvas, 0, 0);
      blurredPixels = bctx.getImageData(0, 0, width, height).data;
    }
  }

  let detailBlurredPixels: Uint8ClampedArray | null = null;
  if (options.sharpness > 0) {
    const dCanvas = document.createElement("canvas");
    dCanvas.width = width;
    dCanvas.height = height;
    const dctx = dCanvas.getContext("2d", { willReadFrequently: true });
    if (dctx) {
      const detailBlurPx = Math.max(1.1, Math.min(2.2, width * 0.0014));
      dctx.filter = `blur(${detailBlurPx.toFixed(1)}px)`;
      dctx.drawImage(canvas, 0, 0);
      detailBlurredPixels = dctx.getImageData(0, 0, width, height).data;
    }
  }

  const processed = applyStudioRetouchToPixels({
    src: imgData.data,
    blurred: blurredPixels,
    detailBlurred: detailBlurredPixels,
    options,
  });

  imgData.data.set(processed);
  ctx.putImageData(imgData, 0, 0);
}
