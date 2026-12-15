/**
 * Official Passport / ID / Visa Photo Specifications, 300 DPI JFIF Header Patcher,
 * and 4x6 inch (1800x1200 @ 300 DPI) Print Sheet Layout Calculator.
 * 100% browser-safe (zero Node imports).
 */

export type PassportSpecId = "kr-passport" | "kr-id" | "us-visa";

export interface PassportPhotoSpec {
  id: PassportSpecId;
  label: string;
  shortLabel: string;
  badge: string;
  physicalMm: { width: number; height: number };
  /** Official online portal pixel dimensions (300 DPI exact physical ratio) */
  onlinePx: { width: number; height: number };
  /** Crisp single-cut high-res dimensions (600 DPI equivalent) */
  highResPx: { width: number; height: number };
  /** Strict online upload file size ceiling in KB */
  maxOnlineKb: number;
  /** Standard 4x6 inch (6x4 landscape @ 300 DPI = 1800x1200) print sheet grid */
  sheetGrid: {
    cols: number;
    rows: number;
    sheetWidthPx: number;
    sheetHeightPx: number;
    cellWidthPx: number;
    cellHeightPx: number;
  };
  /** Relative guide positions (0..1 of frame height) for official head/eye placement */
  guides: {
    crownMinY: number;
    crownMaxY: number;
    chinMinY: number;
    chinMaxY: number;
    eyeLineY: number;
    headHeightLabel: string;
  };
  allowedBackgrounds: Array<{ hex: string; label: string; official: boolean }>;
  rulesSummary: string[];
}

export const PASSPORT_SPECS: Record<PassportSpecId, PassportPhotoSpec> = {
  "kr-passport": {
    id: "kr-passport",
    label: "대한민국 여권 · 운전면허 · 주민등록",
    shortLabel: "여권 (3.5×4.5cm)",
    badge: "외교부 · 정부24 공식 규격",
    physicalMm: { width: 35, height: 45 },
    onlinePx: { width: 413, height: 531 },
    highResPx: { width: 826, height: 1062 },
    maxOnlineKb: 480,
    sheetGrid: {
      cols: 4,
      rows: 2,
      sheetWidthPx: 1800,
      sheetHeightPx: 1200,
      cellWidthPx: 413,
      cellHeightPx: 531,
    },
    guides: {
      crownMinY: 0.08,
      crownMaxY: 0.14,
      chinMinY: 0.82,
      chinMaxY: 0.89,
      eyeLineY: 0.44,
      headHeightLabel: "정수리~턱 3.2~3.6cm (전체의 71~80%)",
    },
    allowedBackgrounds: [
      { hex: "#FFFFFF", label: "순백색 (외교부 필수)", official: true },
    ],
    rulesSummary: [
      "가로 3.5cm × 세로 4.5cm · 정부24 온라인용 413×531px (300 DPI, 500KB 이하)",
      "정수리부터 턱 끝까지 머리 길이 3.2~3.6cm (안내 타원 안에 맞추세요)",
      "배경은 그림자 없는 균일한 흰색, 흰색 상의 착용 및 안경 빛반사 주의",
    ],
  },
  "kr-id": {
    id: "kr-id",
    label: "반명함 증명사진 (이력서 · 자격증)",
    shortLabel: "반명함 (3×4cm)",
    badge: "이력서 · 국가자격증 규격",
    physicalMm: { width: 30, height: 40 },
    onlinePx: { width: 354, height: 472 },
    highResPx: { width: 708, height: 944 },
    maxOnlineKb: 480,
    sheetGrid: {
      cols: 4,
      rows: 2,
      sheetWidthPx: 1800,
      sheetHeightPx: 1200,
      cellWidthPx: 354,
      cellHeightPx: 472,
    },
    guides: {
      crownMinY: 0.1,
      crownMaxY: 0.16,
      chinMinY: 0.78,
      chinMaxY: 0.86,
      eyeLineY: 0.44,
      headHeightLabel: "얼굴 비율 전체의 65~75% 권장",
    },
    allowedBackgrounds: [
      { hex: "#FFFFFF", label: "순백색 (기본)", official: true },
      { hex: "#F1F5F9", label: "스튜디오 라이트그레이", official: true },
      { hex: "#E0F2FE", label: "스튜디오 스카이블루", official: true },
    ],
    rulesSummary: [
      "가로 3.0cm × 세로 4.0cm · 온라인 제출용 354×472px (300 DPI)",
      "이력서·자격증·학생증에 바로 쓰기 좋은 흰색/스튜디오 그레이/블루 배경 지원",
      "4×6 인화지 1장에 8장 자동 배치되어 사진관·키오스크에서 저렴하게 인화 가능",
    ],
  },
  "us-visa": {
    id: "us-visa",
    label: "미국 · 인도 비자 (2×2 인치 정사각형)",
    shortLabel: "미국 비자 (5×5cm)",
    badge: "US DS-160 공식 규격",
    physicalMm: { width: 51, height: 51 },
    onlinePx: { width: 600, height: 600 },
    highResPx: { width: 1200, height: 1200 },
    maxOnlineKb: 230,
    sheetGrid: {
      cols: 2,
      rows: 1,
      sheetWidthPx: 1800,
      sheetHeightPx: 1200,
      cellWidthPx: 600,
      cellHeightPx: 600,
    },
    guides: {
      crownMinY: 0.12,
      crownMaxY: 0.18,
      chinMinY: 0.72,
      chinMaxY: 0.81,
      eyeLineY: 0.44,
      headHeightLabel: "머리 높이 25~35mm (전체의 50~69%)",
    },
    allowedBackgrounds: [
      { hex: "#FFFFFF", label: "순백색 (미국 대사관 필수)", official: true },
    ],
    rulesSummary: [
      "가로 5.1cm × 세로 5.1cm (2×2인치) · DS-160용 600×600px (240KB 이하)",
      "안경 착용 전면 금지 (도수 안경 포함), 순백색 배경 필수",
      "4×6 인화지에 안전 여백을 둔 정확한 2×2인치 2장 배치",
    ],
  },
};

export const PASSPORT_SPEC_LIST: readonly PassportPhotoSpec[] = [
  PASSPORT_SPECS["kr-passport"],
  PASSPORT_SPECS["kr-id"],
  PASSPORT_SPECS["us-visa"],
] as const;

export interface PassportComplianceCheck {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface PassportInspectionReport {
  overallVerdict: "PASS" | "WARN" | "FAIL";
  score: number;
  summary: string;
  checks: PassportComplianceCheck[];
  retakeTips: string[];
  modelUsed: string;
}

export interface PassportFaceLandmarks {
  /** Normalized 0..1 coordinates on the source portrait image */
  crownY: number;
  chinY: number;
  faceCenterX: number;
  leftEye?: { x: number; y: number };
  rightEye?: { x: number; y: number };
  confidence?: number;
  modelUsed?: string;
}

export interface AutoFrameResult {
  offsetX: number;
  offsetY: number;
  zoom: number;
  rotation: number;
}

/**
 * Computes exact pan/zoom/tilt transform so the detected face matches the spec's
 * official crown-to-chin ratio, horizontal center, and leveled eye line.
 */
export function computeAutoFrameTransform(params: {
  landmarks: PassportFaceLandmarks;
  imgWidth: number;
  imgHeight: number;
  spec: PassportPhotoSpec;
  flipX?: boolean;
}): AutoFrameResult {
  const { landmarks, imgWidth, imgHeight, spec, flipX = false } = params;
  const W = spec.onlinePx.width;
  const H = spec.onlinePx.height;

  if (imgWidth <= 0 || imgHeight <= 0 || W <= 0 || H <= 0) {
    return { offsetX: 0, offsetY: 0, zoom: 1, rotation: 0 };
  }

  const crownY = Math.max(0, Math.min(0.85, landmarks.crownY));
  const chinY = Math.max(crownY + 0.12, Math.min(1, landmarks.chinY));
  const rawCenterX = Math.max(0.05, Math.min(0.95, landmarks.faceCenterX));
  const faceCenterX = flipX ? 1 - rawCenterX : rawCenterX;

  // 1. Auto-level head tilt using eye line
  let rotation = 0;
  if (landmarks.leftEye && landmarks.rightEye) {
    const eA = flipX
      ? { x: 1 - landmarks.leftEye.x, y: landmarks.leftEye.y }
      : landmarks.leftEye;
    const eB = flipX
      ? { x: 1 - landmarks.rightEye.x, y: landmarks.rightEye.y }
      : landmarks.rightEye;
    const left = eA.x <= eB.x ? eA : eB;
    const right = eA.x <= eB.x ? eB : eA;
    const edx = (right.x - left.x) * imgWidth;
    const edy = (right.y - left.y) * imgHeight;
    if (edx > 4) {
      const tiltDeg = (Math.atan2(edy, edx) * 180) / Math.PI;
      if (Math.abs(tiltDeg) >= 0.8) {
        // Round to nearest 0.5 degree within safe [-10, 10] bounds
        rotation = Math.max(
          -10,
          Math.min(10, Math.round(-tiltDeg * 2) / 2)
        );
      }
    }
  }

  // 2. Auto-zoom so crown-to-chin fills official target ratio
  const targetCrownY = (spec.guides.crownMinY + spec.guides.crownMaxY) / 2;
  const targetChinY = (spec.guides.chinMinY + spec.guides.chinMaxY) / 2;
  const targetHeadFrac = Math.max(0.4, targetChinY - targetCrownY);
  const targetMidY = (targetCrownY + targetChinY) / 2;

  const headFracImg = Math.max(0.12, Math.min(0.95, chinY - crownY));
  const coverScale = Math.max(W / imgWidth, H / imgHeight);
  const rawZoom = (targetHeadFrac * H) / (headFracImg * imgHeight * coverScale);
  const zoom = Math.max(0.4, Math.min(2.6, Math.round(rawZoom * 100) / 100));

  // 3. Auto-pan so head midpoint lands on target center after rotation
  const drawW = imgWidth * coverScale * zoom;
  const drawH = imgHeight * coverScale * zoom;
  const headMidY = (crownY + chinY) / 2;
  const dx = (faceCenterX - 0.5) * drawW;
  const dy = (headMidY - 0.5) * drawH;
  const rad = (rotation * Math.PI) / 180;
  const rx = dx * Math.cos(rad) - dy * Math.sin(rad);
  const ry = dx * Math.sin(rad) + dy * Math.cos(rad);

  const offsetX = Math.max(-0.8, Math.min(0.8, -rx / W));
  const offsetY = Math.max(-0.8, Math.min(0.8, targetMidY - 0.5 - ry / H));

  return { offsetX, offsetY, zoom, rotation };
}

/**
 * Patches the JPEG JFIF APP0 header so strict government & visa portals detect
 * exact 300 DPI (or requested DPI) print resolution instead of browser default 72/96 DPI.
 * Pure byte manipulation — zero external dependencies.
 */
export function patchJpegDpi(jpegBytes: Uint8Array, dpi = 300): Uint8Array {
  if (
    jpegBytes.length < 20 ||
    jpegBytes[0] !== 0xff ||
    jpegBytes[1] !== 0xd8
  ) {
    return jpegBytes;
  }

  const out = new Uint8Array(jpegBytes);
  const clampedDpi = Math.max(72, Math.min(1200, Math.round(dpi)));
  const hi = (clampedDpi >> 8) & 0xff;
  const lo = clampedDpi & 0xff;

  // Check if APP0 JFIF marker immediately follows SOI (0xFF 0xD8 0xFF 0xE0 ... "JFIF\0")
  if (
    out[2] === 0xff &&
    out[3] === 0xe0 &&
    out[6] === 0x4a && // 'J'
    out[7] === 0x46 && // 'F'
    out[8] === 0x49 && // 'I'
    out[9] === 0x46 && // 'F'
    out[10] === 0x00
  ) {
    out[13] = 1; // units = dots per inch
    out[14] = hi; // Xdensity hi
    out[15] = lo; // Xdensity lo
    out[16] = hi; // Ydensity hi
    out[17] = lo; // Ydensity lo
    return out;
  }

  // Otherwise insert a clean 18-byte JFIF APP0 segment right after SOI (FF D8)
  const jfifHeader = new Uint8Array([
    0xff,
    0xe0, // APP0
    0x00,
    0x10, // Length = 16
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00, // "JFIF\0"
    0x01,
    0x01, // Version 1.1
    0x01, // units = dots per inch
    hi,
    lo, // Xdensity
    hi,
    lo, // Ydensity
    0x00,
    0x00, // No thumbnail
  ]);

  const combined = new Uint8Array(out.length + jfifHeader.length);
  combined[0] = 0xff;
  combined[1] = 0xd8;
  combined.set(jfifHeader, 2);
  combined.set(out.subarray(2), 2 + jfifHeader.length);
  return combined;
}

/**
 * Computes exact cell coordinates for placing N physical-scale photos on a 4x6 inch
 * (1800x1200 px @ 300 DPI) print sheet with balanced white margins and trim guides.
 */
export function computePrintSheetCells(spec: PassportPhotoSpec): Array<{
  x: number;
  y: number;
  width: number;
  height: number;
}> {
  const { cols, rows, sheetWidthPx, sheetHeightPx, cellWidthPx, cellHeightPx } =
    spec.sheetGrid;
  const gapX = Math.max(
    18,
    Math.floor((sheetWidthPx - cols * cellWidthPx) / (cols + 1))
  );
  const gapY = Math.max(
    20,
    Math.floor((sheetHeightPx - rows * cellHeightPx) / (rows + 1))
  );

  const totalW = cols * cellWidthPx + (cols - 1) * gapX;
  const totalH = rows * cellHeightPx + (rows - 1) * gapY;
  const startX = Math.floor((sheetWidthPx - totalW) / 2);
  const startY = Math.floor((sheetHeightPx - totalH) / 2);

  const cells: Array<{ x: number; y: number; width: number; height: number }> =
    [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      cells.push({
        x: startX + c * (cellWidthPx + gapX),
        y: startY + r * (cellHeightPx + gapY),
        width: cellWidthPx,
        height: cellHeightPx,
      });
    }
  }
  return cells;
}
