@AGENTS.md

---

> **재설계 논의 로그**: [`DESIGN_DISCUSSION.md`](./DESIGN_DISCUSSION.md)
> 2026-04-23 작성. 현재 spec.md 와 다른 방향(hook-first + 증거 하이퍼그래프 + 3층 검증)으로의 전환 논의.
> 이 프로젝트에 대해 새로 작업을 시작할 때 spec.md 보다 먼저 읽을 것.
> 현재 구현의 허술한 지점(§0), 재설계 원칙(§1~§13), spec.md 와의 차이(§14), 미결 항목(§15) 포함.
> **미래 비전 & 데이터 전략**: [`FUTURE_VISION.md`](./FUTURE_VISION.md) — 플랫폼화 및 음성 데이터 활용 로드맵.
> **Notion 통합 계획서**: [`.agent/plans/notion-integration.md`](./.agent/plans/notion-integration.md) — 2026-04-24 작성. 공동 작업자 workspace 공유·시나리오 교환 워크플로.
> 구현 전 반드시 해당 문서 §8 (개발 착수 전 결정 사항) 을 열고 **사용자와 한 번 더 대화** 후 시작할 것.

---

## v2 재설계 진행 상태 (2026-04-24)

Phase 1~5 완료. v1 레거시 전량 제거. v2 단일 체계.

**구조**
- 타입: `lib/types.ts` (구 types-v2 리네임)
- API: `/api/projects`, `/api/graph/draft`, `/api/cards/generate|audit`, `/api/characters/generate|audit|patch`, `/api/download`
- 컴포넌트: `components/v2/{StepTabs,HookInput,GraphReview,CardsReview,CharactersReview,DownloadPanel}.tsx`
- 프롬프트: `lib/prompts/{graph,cards,character,patch,auditors}.ts`

**보류 (실플레이 후 재판단)**
- `lib/prompts/character.ts` relevantCards 필터 확장 (fact/slotLabel 이름 매칭)
- `HTTP-Referer` 동적화
- `projectStore` 동시성 락 (단일 사용자 앱이라 우선순위 낮음)
- `components/v2` → `components` 승격 (디렉토리명 정리)

---

# Team Management Rules

## 팀 구성

| 역할 | 담당 | 설명 |
|------|------|------|
| **Claude** | Architect | 설계, spec 작성, 최종 판단 |
| **@scout** | Developer | `spec.md` 기반 구현, 룰: `.agent/rules/scout.md` |
| **@gemini** | Reviewer | 보안·로직·코드 품질 리뷰, 룰: `.agent/rules/gem.md` |

## 기본 워크플로우

1. Claude가 `spec.md` 또는 작업 지시 작성
2. @scout이 구현
3. @gemini가 리뷰 (병렬 가능)
4. Claude가 리뷰 결과 반영 후 확정

## 에이전트 호출 가이드

**@scout 호출 시 포함할 것:**
- 구체적 작업 지시 또는 `spec.md` 참조
- 수정 대상 파일 경로
- 관련 타입/유틸 요약 (필요 시)
- OpenRouter 모델 및 엔드포인트 정보 (변경 시)

**@gemini 리뷰 요청 시 포함할 것:**
- 변경된 코드 전문 (또는 diff)
- 변경 배경 및 목적
- 리뷰 관점 명시: API 보안 / 스트리밍 로직 / 타입 안전성 / 성능

**병렬 리뷰 패턴** (대형 작업):
- 섹션 A: API 라우트 보안·로직
- 섹션 B: 프론트엔드 컴포넌트·UX
- 섹션 C: 타입·유틸·성능

## 역할 경계

- API 키 노출 여부, 환경변수 설정 → **Claude만**
- 프롬프트 설계·비평단 구성 변경 → **Claude만**
- 프론트엔드·API 라우트 구현 → @scout에게 위임 가능
- Claude가 직접 구현할 경우 spec 생략 가능

## Gemini 리뷰 트리거 기준

**필수 (반드시 호출):**
- API 라우트 변경 (스트리밍·비평단 호출 로직)
- 환경변수·API 키 관련 변경
- OpenRouter 모델·엔드포인트 변경
- 인증·보안 관련 로직
- 파일 다운로드 생성 로직 변경

**생략 가능:**
- 순수 UI 변경 (색상, 레이아웃, 스타일)
- 텍스트·문구 수정
- 단순 버그 수정 (로직 변경 없는 것)
- 프롬프트 문구 조정

## 프로젝트 핵심 정보

**기술 스택**: Next.js 15 (App Router) + Tailwind CSS
**AI 호출**: OpenRouter API (native fetch 전용, Anthropic SDK 금지)
**환경변수**: `OPENROUTER_API_KEY` (서버 전용, `NEXT_PUBLIC_` 금지)

**생성 모델**: `google/gemini-2.5-flash` via OpenRouter (skeleton/characters/clues) — 2026-04-24 claude-3-5-sonnet-20241022 deprecate로 교체
**비평단 모델**: `gemini-2.5-flash-lite` via Gemini API 직접 호출 (review, 병렬)

## 에이전트 실행 방법

```bash
# @scout — OpenRouter (Claude 3.5 Sonnet)으로 개발 작업 위임
node .agent/scout.mjs "작업 지시 내용"
cat spec.md | node .agent/scout.mjs  # 파일 내용을 task로 전달

# @gemini — Gemini API 직접 (gemini-2.5-flash-lite)으로 리뷰 위임
node .agent/gemini.mjs "리뷰 요청 내용"
cat diff.txt | node .agent/gemini.mjs
```

**생성 흐름**:
```
input → skeleton (스트리밍) → 비평단 4인 → characters (스트리밍) → 비평단 3인 → clues (스트리밍) → 비평단 3인 → download
```
