# Team Management Rules

## 팀 구성
- **Claude** (Architect): 설계, spec 작성, 프롬프트 엔지니어링, 최종 머지
- **@scout** (Developer): `spec.md` 기반 구현, 룰: `.agent/rules/scout.md`
- **@gemini** (Performance Reviewer): 로딩 속도·UX 반응성 리뷰, 룰: `.agent/rules/gem.md`

> 내수용 단일 사용자 앱 → 보안 리뷰 불필요. @gemini는 성능·체감 속도 전담.

## 기본 워크플로우
1. Claude가 `spec.md` 작성
2. @scout이 `spec.md` 기반으로 구현
3. @gemini가 구현된 코드 리뷰 (병렬 가능 — 섹션 분할)
4. Claude가 리뷰 결과 반영 후 머지

## 에이전트 호출 가이드

**@scout 호출 시 포함할 것:**
- `spec.md` 또는 구체적 작업 지시
- 수정 대상 파일 경로
- 관련 프롬프트 구조 요약 (필요 시)

**@gemini 리뷰 요청 시 포함할 것:**
- 변경된 코드 전문 (또는 diff)
- 변경 배경 및 목적
- 리뷰 관점 명시: 보안 / 스트리밍 로직 / 상태 관리 / 실용성

**병렬 리뷰 패턴** (대형 작업):
- 섹션 A: API 보안·스트리밍 로직
- 섹션 B: 프론트엔드 상태·UX
- 섹션 C: 성능·코드 품질

## 역할 경계
- Claude API 프롬프트 설계·수정 → **Claude만**
- Next.js 구현 → @scout에게 위임 가능
- Claude가 직접 구현할 경우 spec.md 생략 가능

## Gemini 리뷰 트리거 기준

**필수 (반드시 호출):**
- 스트리밍·API 호출 흐름 변경 (TTFB, 재렌더링, 중복 요청)
- OpenRouter 비평단 병렬 호출 로직 변경
- 생성 상태 관리 로직 변경 (뼈대·캐릭터·단서 연동)
- 페이지 레이아웃 대형 변경 (체감 속도 영향)

**생략 가능:**
- 텍스트·문구 수정
- 색상·스타일 미세 조정
- 단순 버그 수정 (로직 변경 없는 것)
