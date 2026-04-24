# v2 구현 계획 — MVP 위임 인덱스

**기준 문서**: [`spec.md`](../../spec.md) (v2 target 설계) + [`DESIGN_DISCUSSION.md`](../../DESIGN_DISCUSSION.md) §16
**W1 상태**: Claude 직접 구현 완료 — `lib/types-v2.ts`, `lib/hash.ts`, `lib/projectStore.ts`
**W2~W9 상태**: 이 문서 기반으로 scout 위임 예정

---

## 실행 그래프

```
W1 (완료, Claude)
 ├─→ W2 ─┐
 └─→ W3 ─┴─→ W4 ─→ W5
                  ├─→ W6 ─┬─→ W7
                          ├─→ W8
                          └─→ W9
```

**병렬 가능**: (W2, W3) 동시 진행 / (W7, W8, W9) W6 이후 동시 진행

---

## 공통 규칙 (모든 W 에 적용)

### 파일 구조 원칙

- 신규 타입 → `lib/types-v2.ts` (이미 존재, 재export 만 필요하면 추가)
- 신규 순수 유틸 → `lib/*.ts` (`hash.ts`, `projectStore.ts` 패턴)
- 신규 프롬프트 → `lib/prompts/v2/{name}.ts`
- 신규 API 라우트 → `app/api/{경로}/route.ts`
- 신규 컴포넌트 → `components/v2/{Name}.tsx`
- 기존 v1 파일 (`app/api/generate/*`, `lib/prompts/skeleton|characters|clues|critics|fix.ts`, `components/*` v1 컴포넌트) 은 **W9 완료 후 일괄 삭제**. 중간에 건드리지 말 것.

### 타입 import

```ts
import { Hook, Graph, Cards, /* ... */ } from '@/lib/types-v2'
```

절대 `@/lib/types` (v1) 에서 새 타입을 가져오지 말 것.

### 프로젝트 저장소

```ts
import { readProject, createProject, pushGraph, pushCards, pushCharacters,
         updateHook, setActive, computeStale, getActive } from '@/lib/projectStore'
```

버전 push 는 반드시 이 스토어 함수로. 직접 파일 쓰기 금지.

### 프로베넌스 해시

새 엔티티 생성 시 `id`/`hash`/`createdAt` 은 스토어 함수 내부에서 채움. scout 은 `data: Omit<Graph, 'id'|'hash'|'createdAt'|'hookHash'>` 형태로 전달.

### API 라우트 공통 계약

- POST body 는 TypeScript interface 로 상단에 선언
- 스트리밍은 SSE 형식 — `data: {json}\n\n` (double newline delimiter)
- 감사관·구조화 JSON 은 `Response.json()`
- `OPENROUTER_API_KEY` / `GEMINI_API_KEY` 환경변수는 서버 전용, `process.env.*` 직접 접근
- CLAUDE.md 지시대로 native `fetch` 만 사용, Anthropic SDK 금지

### 모델·엔드포인트

- 생성: OpenRouter `anthropic/claude-3-5-sonnet-20241022`
  - URL: `https://openrouter.ai/api/v1/chat/completions`
  - Header: `Authorization: Bearer ${OPENROUTER_API_KEY}`, `HTTP-Referer`, `X-Title` 옵션
- 감사관: Gemini API 직접 `gemini-2.5-flash-lite`
  - URL: `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${GEMINI_API_KEY}`
  - streamGenerateContent 도 사용 가능하지만 감사관은 JSON 일괄 수신이 깔끔

### SSE 파싱

클라이언트 측 파서는 `\n\n` 경계 기반으로 다시 작성. 기존 `lib/utils.ts:readStream` 은 `\n` 기준이라 delta 누락 위험 (§0-A 참조). 새 유틸은 `lib/utils-v2.ts:readSSE` 로 분리하고, 모든 v2 컴포넌트는 이것만 사용.

### 작업 단위 커밋

각 W 완료 시:
1. scout 의 변경을 Claude 가 diff 로 검토
2. 필요 시 프롬프트 섹션만 Claude 가 손보고 다시 작성
3. 커밋 메시지: `W{n}: {subject}` (예: `W2: Hook 입력 + Graph 초안 API·UI`)
4. gemini 리뷰 호출 (성능·UX 반응성 관점, 내수용이라 보안 리뷰 불필요)

### 테스트 / 확인

- 타입 체크: `npx tsc --noEmit` 통과 필수
- dev 서버 수동 검증: `npm run dev` → Step 단계 돌려보기
- 순수 함수 (W3) 는 간단한 Node 스크립트로 단위 테스트

---

## 위임 인덱스

| W | 파일 | 제목 | 선행 |
|---|------|------|------|
| W2 | [`w2-hook-graph.md`](./w2-hook-graph.md) | Hook 입력 + Graph 초안 API·UI | W1 |
| W3 | [`w3-metrics.md`](./w3-metrics.md) | 결정론 메트릭 엔진 | W1 |
| W4 | [`w4-cards.md`](./w4-cards.md) | Cards 생성 API + Step 3 UI | W2, W3 |
| W5 | [`w5-cards-audit.md`](./w5-cards-audit.md) | Cards 감사관 4인 + 감사 패널 | W4 |
| W6 | [`w6-characters.md`](./w6-characters.md) | Characters 1패스 + Step 4 UI | W4 |
| W7 | [`w7-characters-audit.md`](./w7-characters-audit.md) | Characters 감사관 + 2패스 패치 | W6 |
| W8 | [`w8-stale-version.md`](./w8-stale-version.md) | Stale 배지 + 버전 이력 UI | W6 |
| W9 | [`w9-download.md`](./w9-download.md) | Download API + 파일 생성 갱신 | W6 |

---

## v1 → v2 전환 순서 (참고)

1. W1~W9 진행 중에는 v1 코드 건드리지 않음 (page.tsx 는 v1 흐름 유지).
2. W9 완료 후 `page.tsx` 를 v2 흐름 (hook → graph → cards → characters → download) 으로 교체.
3. v1 파일 일괄 삭제:
   - `app/api/generate/skeleton/`, `app/api/generate/characters/`, `app/api/generate/clues/`
   - `app/api/review/`, `app/api/fix/`
   - `app/api/projects/` (v2 라우트로 대체)
   - `lib/prompts/skeleton.ts`, `characters.ts`, `clues.ts`, `critics.ts`, `fix.ts`
   - `lib/types.ts` (v1)
   - `components/SkeletonReview.tsx`, `SkeletonPanel.tsx`, `CharacterReview.tsx`, `CharacterEditor.tsx`, `ClueReview.tsx`, `CritiqueDisplay.tsx`, `ProjectBrowser.tsx` 등 v1 컴포넌트
4. `lib/types-v2.ts` → `lib/types.ts` rename, import 전체 치환.
5. `components/v2/*` → `components/*` 로 이동.
6. `data/projects/` 디렉토리 삭제 (v1 데이터), `data/projects-v2/` 를 `data/projects/` 로 rename, 스토어 상수 갱신.

이 전환은 마지막 정리 W10 으로 별도 태스크화 가능 (또는 W9 끝에 묶음).
