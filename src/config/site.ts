export interface ProjectItem {
  id: string;
  code: string;
  name: string;
  tagline: string;
  description: string;
  status: "진행 중" | "기획 예정" | "로드맵";
  tags: string[];
  href?: string;
}

export interface AgentRole {
  id: string;
  role: string;
  koreanName: string;
  tier: "리더 · 검수 (고성능)" | "실무 팀원";
  summary: string;
  responsibilities: string[];
  accent: "emerald" | "rose" | "sky" | "amber" | "violet" | "cyan";
}

export const siteConfig = {
  brand: {
    nameKo: "하이드어웨이 랩",
    nameEn: "Hideaway Lab",
    domain: "hideawaylab.kr",
    url: "https://hideawaylab.kr",
    tagline:
      "앱 개발부터 유튜브 영상 제작까지 — 멀티 AI 팀이 크로스체크로 기획·제작·검증하는 1인 수익화 스튜디오.",
  },
  business: {
    companyName: "하이드어웨이 랩 (Hideaway Lab)",
    ceoName: "신정우",
    registrationNumber: "662-08-01900",
    email: "k072810@gmail.com",
    address: "",
    foundedYear: 2026,
  },
  projects: [
    {
      id: "ai-workspace",
      code: "CORE · 00",
      name: "Hideaway AI Workspace",
      tagline: "6인 AI 멀티 에이전트 협업 · 리뷰 플랫폼",
      description:
        "대표의 지시를 총괄 PM AI가 분해하고, 기획·개발·마케팅·재무 AI가 협업한 결과를 품질 리뷰어 AI가 검수·재토론시킨 뒤 대표가 최종 승인하는 1인 기업 운영 시스템입니다.",
      status: "진행 중",
      tags: ["Next.js", "Gemini API", "SQLite", "Quality Gate"],
      href: "/workspace",
    },
    {
      id: "passport-studio",
      code: "APP · 01",
      name: "Hideaway Passport Photo AI Studio",
      tagline: "스마트폰 여권 · 증명 · 미국비자 사진 AI 스튜디오",
      description:
        "스마트폰 촬영 한 번으로 AI 순백색 배경 제거, 외교부 7대 반려 항목 AI 검수, 정부24 300 DPI 온라인 파일 및 4×6 인화지 8장 배치까지 무료로 완성하는 하이드어웨이 랩의 첫 번째 상용급 웹앱입니다.",
      status: "진행 중",
      tags: ["PWA", "AI Cutout", "300 DPI", "4×6 Print Sheet"],
      href: "/passport",
    },
    {
      id: "stepcook",
      code: "APP · 02",
      name: "StepCook — 순차적 스마트 레시피",
      tagline: "유튜브·웹·사진 AI 레시피 추출 & 클라우드 보관함",
      description:
        "유튜브 링크, 블로그 URL, 요리책 사진에서 AI가 재료와 단계별 타이머를 자동 추출해 오라클 서버 DB에 영구 보관하고, 인분 자동 환산·음성 안내·앱 설치(PWA)까지 지원하는 2호 플래그십 웹앱입니다.",
      status: "진행 중",
      tags: ["PWA", "SQLite DB", "AI Recipe Extractor", "Step Timer"],
      href: "/stepcook",
    },
    {
      id: "app-02",
      code: "BIZ · 03",
      name: "Revenue & Business Experiments",
      tagline: "마이크로 SaaS · 자동화 · 수익화 비즈니스 실험",
      description:
        "앱 개발을 넘어 현장의 문제를 해결하는 경량 웹 도구, 업무 자동화, 디지털 수익화 프로젝트를 유연하게 기획하고 실행합니다.",
      status: "로드맵",
      tags: ["Business Lab", "Micro-SaaS", "Monetization"],
    },
  ] as ProjectItem[],
  agents: [
    {
      id: "pm",
      role: "Chief PM Agent",
      koreanName: "총괄 PM AI",
      tier: "리더 · 검수 (고성능)",
      summary:
        "대표의 목표를 실행 가능한 태스크로 분해하고 팀 토론을 조율해 최종 보고서를 통합합니다.",
      responsibilities: [
        "요구사항 분석 및 4개 실무팀 분배",
        "재토론 의견 조율 및 보고서 통합",
        "대표자 최종 결재 보고서 작성",
      ],
      accent: "emerald",
    },
    {
      id: "reviewer",
      role: "Quality Reviewer Agent",
      koreanName: "품질 리뷰어 AI",
      tier: "리더 · 검수 (고성능)",
      summary:
        "대표 지시대로 결과가 나왔는지 냉정하게 채점하고, 미달 시 리젝·재토론 또는 긴급 회의를 소집합니다.",
      responsibilities: [
        "대표 지시 충족도 100점 기준 검수",
        "미달 시 리젝 및 AI 팀 재토론 지시",
        "쟁점 미해결 시 긴급 회의 소집 · 대표 호출",
      ],
      accent: "rose",
    },
    {
      id: "finance",
      role: "Finance Analyst Agent",
      koreanName: "재무 분석가 AI",
      tier: "실무 팀원",
      summary:
        "프로젝트에 드는 초기 구축비, 월 운영비, API 비용과 손익분기점을 정밀하게 분석합니다.",
      responsibilities: [
        "초기 투자비 · 월 고정/변동 운영비 산출",
        "무료 티어 vs 유료 전환 시점 비용 시뮬레이션",
        "손익분기점(BEP) 및 3단계 수익 시나리오",
      ],
      accent: "cyan",
    },
    {
      id: "research",
      role: "Research & Product Agent",
      koreanName: "기획 · 리서치 AI",
      summary:
        "시장과 사용자 문제를 조사하고 명확한 서비스 기획서(PRD)와 MVP 범위를 작성합니다.",
      tier: "실무 팀원",
      responsibilities: [
        "경쟁 서비스 및 사용자 페인포인트 조사",
        "핵심 MVP 기능 정의 및 UX 흐름 설계",
        "수익화 모델 및 검증 가설 수립",
      ],
      accent: "sky",
    },
    {
      id: "engineering",
      role: "Engineering Agent",
      koreanName: "개발 AI",
      tier: "실무 팀원",
      summary:
        "1인 기업 환경에 최적화된 풀스택 아키텍처와 구현 단계를 설계하고 배포를 지원합니다.",
      responsibilities: [
        "기술 스택 · DB 스키마 · 화면 구조 설계",
        "구현 난이도 및 기술 리스크 사전 점검",
        "오라클 서버 · CI/CD 배포 파이프라인",
      ],
      accent: "amber",
    },
    {
      id: "growth",
      role: "Growth & Copy Agent",
      koreanName: "마케팅 · 카피 AI",
      tier: "실무 팀원",
      summary:
        "제품의 가치를 명확한 언어로 다듬고 0원으로 시작하는 초기 고객 확보 전략을 설계합니다.",
      responsibilities: [
        "브랜드 네이밍 · 핵심 슬로건 · 랜딩 카피",
        "SEO 및 저비용 초기 유입 채널 설계",
        "고객 피드백 정리 및 전환율 개선안 도출",
      ],
      accent: "violet",
    },
  ] as AgentRole[],
  roadmap: [
    {
      phase: "Phase A",
      title: "듀얼 파이프라인 허브 · 게스트 · 히스토리",
      status: "완료",
      detail:
        "앱 개발 & 유튜브 제작 2대 수익화 파이프라인 진입 허브, 게스트 무료 체험(1일 3회) 창구, 전용 히스토리 조회·삭제 탭 구축",
    },
    {
      phase: "Phase B",
      title: "멀티 AI 3사 크로스체크 조직",
      status: "완료",
      detail:
        "Gemini High · ChatGPT · Claude · OpenRouter(무료 이종 모델) 어댑터 통합 및 팀원 간 상호 크로스체크 토론 가동",
    },
    {
      phase: "Phase C",
      title: "레이어드 앱 빌더 & 자동 QA 검수 게이트",
      status: "완료",
      detail:
        "기능별 독립 레이어 분리 코딩(기존 레이어 원본 잠금 보존)과 V8 문법·실행·반영 자동 검증 통과 시에만 리비전 공개",
    },
    {
      phase: "Phase D",
      title: "유튜브 자동 영상 합성(ffmpeg) 파이프라인",
      status: "완료",
      detail:
        "사진·영상 업로드 → 멀티모달 AI 대본/자막/무료 음성(TTS) → 오라클 서버 ffmpeg 기반 16:9 · 9:16 쇼츠 MP4 자동 렌더링 및 다운로드",
    },
  ],
};
