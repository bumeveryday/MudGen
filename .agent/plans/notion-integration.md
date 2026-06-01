# Notion 통합 계획서

**작성일**: 2026-04-24
**상태**: 계획 단계 — 구현 전 재토론 필요
**다음 액션**: 구현 착수 전에 이 문서를 열고 대화 한 번 더, 미결 항목(§8) 확정

---

## 1. 배경·목적

머더 미스터리 제작은 혼자 하는 작업이 아니다. 공동 작가·감수자·플레이테스트 진행자가 소수로 붙어서 브레인스토밍하며, 이 사람들과는 **Notion workspace를 공동 사용하는 경우가 흔함**. 현재 앱은 단일 사용자 가정이라 이 협업 루프와 단절돼 있음.

**해결하고자 하는 것**:
- (a) 생성된 시나리오를 공동 작업자가 **클릭 한 번으로 읽을 수 있는 형태**로 공유
- (b) 공동 작업자의 Notion 내 브레인스토밍·메모를 **앱으로 다시 끌어와 구조화**
- (c) 기존 시나리오 여러 개 중에서 **"오늘 이어서 할 프로젝트 뭐지"를 Notion UI에서 골라 불러옴**

**덤으로 얻는 것**:
- markdown 파일 공유의 friction (뷰어 유무·첨부·업로드) 제거
- 플레이 후 피드백 기록이 Notion 페이지에 자연스럽게 남음 → 다음 시나리오 참고자료

## 2. 전제·제약

### 전제
- 앱은 **내수용 단일 사용자** 가정에서 **공유 workspace에 integration이 초대된 복수 작가** 가정으로 확대됨
- 공동 작업자 전원이 같은 Notion workspace 멤버
- integration token 1개를 이 workspace에 등록해두면 해당 workspace 모든 페이지 접근 가능 — OAuth 불필요
- Notion API 2025-09-03 버전 기준. 2026년 3월부 rate limit 5 req/s, 버스트 10 req/s

### 제약
- Notion Block API는 verbose — 페이지 1개 생성·업데이트에 수십 req 단위. push 한 번에 수 초 소요
- Notion은 앱의 불변식(murderer ∈ playerNames, atom.owner 참조 무결성 등) 을 **강제 못 함** → 사람이 날림 편집하면 스키마 깨짐
- 웹훅은 2026년 2월 베타, 전달 보장 없음 → **실시간 양방향 동기화는 지금도 위험**
- integration token은 자산 — `.env.local` 에만 두고 클라에 노출 금지

## 3. 핵심 설계 원칙 — 이중 표현 + 버튼 기반 단방향 동기

### 원칙 1. JSON이 정답 (canonical), pretty는 보조
- 각 시나리오 페이지 맨 아래 **접힌 토글 → code block(language=json)** 에 앱 state 전문을 저장
- 위쪽은 Notion 네이티브 블록으로 **예쁘게 렌더 (사람이 읽는 용도)**
- Import 시에는 **JSON 블록만 파싱**. pretty 섹션에서 사람이 편집한 내용은 의도적으로 무시 (정책으로 명시)

### 원칙 2. 버튼 기반, 자동 동기화 없음
- "Notion으로 내보내기", "Notion에서 불러오기" 두 버튼만 존재
- 웹훅·폴링 없음 → 경쟁 조건·rate limit 부담 소거

### 원칙 3. 구조 편집은 앱에서, 서사 감상·메모는 Notion에서
- Notion pretty 섹션은 **읽기·코멘트·자유 낙서** 공간
- Atom 추가, Card 링크 수정 같은 **구조 변경은 반드시 앱에서** — 이후 다시 export 하면 Notion pretty 갱신
- 이 원칙을 내보내기 콜아웃에 박아둠: "구조 편집은 앱에서만. 여기서 쓴 메모는 앱으로 돌아오지 않습니다."

## 4. 저장 구조 (Notion 측)

### 루트
- 환경변수 `NOTION_ROOT_PAGE_ID` — workspace 내 "머더 미스터리 시나리오" 상위 페이지
- 이 루트 아래 모든 시나리오가 자식 페이지로 위치

### 시나리오 페이지 레이아웃 (각각)
```
[시나리오 제목]
├── Callout: 메타 정보 (플레이어 수, 장르, 생성일, hook hash)
├── Heading: 시놉시스
│   └── Quote block: synopsis 본문
├── Heading: Hook 원문
│   └── Toggle → prose + trickSketch + keyRelations
├── Heading: 등장인물
│   ├── Subpage: [피해자 이름] (피해자 정보)
│   ├── Subpage: [용의자 1] (캐릭터 시트 전문)
│   ├── Subpage: [용의자 2]
│   └── ...
├── Heading: 단서 카드
│   └── Inline Database
│       Properties: Number(숫자), Title(title), Location(rich_text),
│                    Body(rich_text), Tags(multi_select), GMNote(rich_text)
│       Rows: 카드당 1
├── Heading: 진상·비밀 Atom
│   └── Toggle → 리스트 (truth/secret 구분)
└── Toggle (기본 접힘): 💾 앱 재불러오기용 데이터 (편집 금지)
    └── Code block (language=json): 앱 state 전문
```

### 왜 subpage · database 혼합?
- 캐릭터 시트는 분량 커서 별도 페이지가 읽기 편함
- 카드는 정렬·필터·태그 검색이 유용 → database
- Atom은 참고용이라 토글로 충분

## 5. 통신 API 설계 (앱 측)

### 신규 라우트
```
POST /api/notion/export          { projectId } → { notionPageId, notionPageUrl }
GET  /api/notion/list                          → { items: [{id, title, updatedAt, hookHash}] }
POST /api/notion/import          { notionPageId } → { projectId } (새 프로젝트로 생성)
```

### export 동작
1. `projectStore` 에서 project·graph·cards·characters 전부 로드
2. 기존 Notion 페이지 있으면 업데이트, 없으면 새로 생성 (project record에 `notionPageId` 필드 추가)
3. Block API로 pretty 섹션 재구성 (기존 블록 전체 삭제 후 재작성 — "덮어쓰기" 시맨틱)
4. JSON 토글·code block 갱신
5. 리턴: 페이지 URL

### list 동작
- `NOTION_ROOT_PAGE_ID` 의 자식 페이지 조회
- 제목·updatedAt·hookHash (property로 저장) 반환
- 앱 UI에서 드롭다운 또는 리스트로 표시

### import 동작
1. 페이지 child blocks 순회 → json code block 찾기
2. `JSON.parse` → `ScenarioProject` 스키마 검증 (타입 가드)
3. 파싱 실패 시 에러 (pretty만 존재하는 페이지는 "앱에서 만든 게 아님" 판단)
4. 앱 projectStore에 새 프로젝트로 저장 (id 충돌 방지 위해 새 id 할당)
5. 리턴: 새 projectId → 프론트가 그걸로 리다이렉트

## 6. 공유 시나리오 플로우

### 시나리오 A — A가 만들고 B에게 보여줌
1. A: 앱에서 시나리오 완성 → "Notion으로 내보내기" → URL 복사
2. A: Discord·카톡으로 URL 전달
3. B: URL 클릭 → Notion 앱에서 예쁘게 읽음, 코멘트 단다면 Notion에서 단다

### 시나리오 B — B가 코멘트 반영하고 싶을 때
1. B: 앱 열기 → "Notion에서 불러오기" → 시나리오 목록에서 해당 페이지 선택
2. 앱: JSON 블록 파싱 → B의 로컬 프로젝트로 import (A가 Notion에서 단 코멘트는 **가져오지 않음** — 의도적)
3. B: 앱에서 내용 수정 → "Notion으로 내보내기" → A 페이지 **덮어쓰기** 또는 새 페이지 생성 (정책 결정 필요 — §8)

### 시나리오 C — 브레인스토밍 먼저 Notion에서
1. A·B: Notion에 자유롭게 설정·인물 아이디어 적음
2. A: 그걸 복붙해서 앱 Hook 입력에 넣고 생성 시작
3. **이 루트는 앱 쪽 import가 아님** — 단순 복붙. 사람이 사이에서 번역. OK.

## 7. 구현 단계

### Phase 1 — Export only (~3~4h)
- Notion 클라이언트 래퍼 (`lib/notion.ts`)
- `/api/notion/export` 라우트
- project record에 `notionPageId` 필드 추가 (스키마 마이그레이션 한 줄)
- 프론트 DownloadPanel 또는 별도 SharePanel에 "Notion으로 내보내기" 버튼
- `.env.local` 에 `NOTION_TOKEN`, `NOTION_ROOT_PAGE_ID` 추가 가이드

### Phase 2 — Import + List (~2~3h)
- `/api/notion/list`, `/api/notion/import`
- 새 UI: 프로젝트 선택 화면에 "Notion에서 불러오기" 진입점
- JSON 블록 파싱 + 스키마 검증 (실패 시 사용자에게 "이 페이지는 앱에서 만들어지지 않았습니다" 명시)

### Phase 3 — 실플레이 후 재판단 (선택)
- 덮어쓰기 vs 새 페이지 정책 확정
- 페이지 이름 충돌 처리
- "공유 전용 Export" (토큰 없는 읽기 전용 모드) 필요한지

## 8. 개발 착수 전 다시 결정해야 할 것

다음 대화에서 이 항목들 확정 후 구현 시작:

1. **덮어쓰기 정책** — import 후 수정 → export 시 원래 Notion 페이지 덮어쓰기? 아니면 버전별 새 페이지 생성? (데이터 유실 방지 vs 페이지 난립)
2. **database vs subpage for 카드** — 정말 inline database 로 갈지, 토글+리스트로 가볍게 갈지. Database 는 Block API 오버헤드 큼
3. **Hook hash property 사용** — 같은 hook으로 여러 번 생성 시 Notion 페이지 어떻게 구분할지. title 에 version 번호 붙일지 (`[2026-04-24 19:30]` 같은 suffix)
4. **쓰기 실패·부분 실패 복구** — 30개 블록 쓰다가 rate limit 맞으면? retry 루프 만들지, 실패 시 깨끗이 롤백할지
5. **import 시 atom id 보존 여부** — 새 프로젝트로 가져올 때 atom/card id를 유지하면 편하지만 동일 id 충돌 리스크. 재발급하면 외부 참조 깨짐
6. **integration token 공유 방식** — 모든 멤버가 같은 token 쓰는지, 각자 본인 token 등록하는지. 감사 로깅 관점에서 개별 token이 나음
7. **Notion 페이지 삭제·정리 루틴** — 앱에서 프로젝트 삭제 시 Notion 페이지도 archive 할지, 남겨둘지

## 9. 예상 비용·리스크

### 비용
- Notion API 요금: workspace plan에 포함됨 (별도 과금 없음)
- 구현 시간: Phase 1+2 합쳐 6~7시간
- 유지보수: Notion API 버전 업그레이드 시 블록 스키마 변경 대응 (드물지만 발생)

### 리스크
- **Notion 서비스 장애 시** 공유·임포트 불가. 하지만 앱 자체 기능은 영향 없음 (일방적 의존)
- **유저가 JSON 코드블록 실수로 편집** → import 깨짐. 대응: pretty 섹션에 큰 경고 콜아웃 + JSON 블록 자체에도 주석 1행으로 경고
- **Block API verbose** → 큰 시나리오(카드 30개+ 캐릭터 8명)는 export 10~15초 소요 가능. 프로그레스 바 UI 필요

## 10. 미구현 상태 체크리스트 (구현 시작 전 이 문서 열어서 확인)

- [ ] §8 미결 항목 7개 전부 결정됨
- [ ] `NOTION_TOKEN`, `NOTION_ROOT_PAGE_ID` 확보
- [ ] 공동 작업자와 workspace·루트 페이지 공유 완료
- [ ] 이 계획서 마지막 수정일이 너무 오래되진 않음 (재검토)
