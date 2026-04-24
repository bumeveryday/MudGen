# W9 — Download API + 파일 생성 갱신

**선행**: W6 완료
**담당**: scout 위임
**참조**: `spec.md` §10, 기존 `lib/fileGenerator.ts` (v1)

---

## 목적

v2 데이터 모델에 맞춰 ZIP 출력 파일 생성. 특히 GM 진상 파일에 atom 전량 + atom-카드 매핑 + second-read 타이밍 가이드를 추가. 게임 설명서에 second-read 운영법 추가.

---

## 산출물

### 신규 파일

- `lib/fileGenerator-v2.ts` — v2 전용 파일 생성 유틸
- `app/api/v2/download/route.ts` — ZIP 응답
- `components/v2/DownloadPanel.tsx` — Step 5 UI

### 수정 없음

v1 `lib/fileGenerator.ts` / `app/api/download/` 는 W9 완료 후 일괄 정리 단계에서 삭제.

---

## 데이터 계약

### `POST /api/v2/download`

- body: `{ projectId: string }`
- 서버: project 로드 → active graph·cards·characters 전부 로드 → 각각 `null` 이면 400
- ZIP 조립 후 `Response` 로 반환. `Content-Type: application/zip`, `Content-Disposition: attachment; filename="{title}.zip"`

---

## 파일 구성 (spec §10)

### 1. `시놉시스.txt`

```
[제목]
{project.title}

[시놉시스]
{graph.synopsis}

[조사 배경]
{graph.containment}

[등장인물]
- {victim.name} (피해자, {victim.job}) — {victim.description}
{graph.playerNames.map(n => `- ${n} (플레이어)`).join('\n')}
{graph.npcs.map(n => `- ${n.name} ({n.role}): ${n.description}`).join('\n')}
```

### 2. `GM_진상.txt`

```
[범인]
{graph.murderer}

[진상 (Truth Atoms)]
{graph.atoms.filter(a => a.kind === 'truth').map(a => `${a.slotLabel}: ${a.fact}`).join('\n')}

[각 캐릭터의 비밀 (Secret Atoms)]
{graph.playerNames.map(name => {
  const secrets = graph.atoms.filter(a => a.kind === 'secret' && a.owner === name)
  return `== ${name} ==\n${secrets.map(s => `- ${s.slotLabel}: ${s.fact}`).join('\n')}`
}).join('\n\n')}

[NPC 지식]
{graph.npcs.map(n => `- ${n.name}: ${n.knowledge}`).join('\n')}

[Atom ↔ 카드 매핑]
{atoms.map(a => {
  const linkedCards = cards.cards.filter(c => c.links.some(l => l.atomId === a.id))
  return `${a.slotLabel} (${a.id}):\n` +
    linkedCards.map(c => {
      const link = c.links.find(l => l.atomId === a.id)!
      const unlock = link.unlockedBy ? ` [unlocked by ${link.unlockedBy}]` : ''
      return `  - 카드 #${c.number} (${c.title}) [${link.role}]${unlock}\n    근거: ${link.basis}`
    }).join('\n')
}).join('\n\n')}

[Second-read 타이밍 가이드]
{cards.cards.filter(c => c.links.some(l => l.unlockedBy)).map(c => {
  const srLinks = c.links.filter(l => l.unlockedBy)
  return srLinks.map(l => {
    const unlockAtom = atoms.find(a => a.id === l.unlockedBy)
    const targetAtom = atoms.find(a => a.id === l.atomId)
    return `- 카드 #${c.number} (${c.title}): "${unlockAtom?.slotLabel}" 공개 후 "${targetAtom?.slotLabel}" 을 가리키도록 재해석 유도`
  }).join('\n')
}).join('\n')}
```

### 3. `카드_전체목록.txt`

```
{cards.cards.map(c => `
═══════════════════════════════════
카드 #{c.number}: {c.title}
장소: {c.location}
종류: {c.isPublic ? '전체공개' : '탐색 카드'} · Tier {c.tier}
태그: {c.tags.join(', ')}

[본문]
{c.surface}

[GM 비고]
{c.notesForGM}

[링크]
{c.links.map(l => `- ${l.atomId} [${l.role}] weight=${l.weight}${l.unlockedBy ? ` unlockedBy=${l.unlockedBy}` : ''}\n  근거: ${l.basis}`).join('\n')}
`).join('\n')}
```

### 4. `캐릭터_{이름}.txt` × N

```
[{sheet.name}] {sheet.job}

[자기소개 (공개)]
{sheet.introduction}

[배경]
{sheet.background}

[사건 당일 실제 행적 (본인만 앎)]
{sheet.dayOf}

[알리바이 (다른 플레이어에게 말할 내용)]
{sheet.alibi}

[관계]
{sheet.relationships}

[비밀]
{sheet.secrets.map(s => `- (${s.points}점) ${s.content}`).join('\n')}

[목표]
{sheet.goals.map(g => `- (${g.points}점) ${g.content}`).join('\n')}
```

### 5. `게임설명서.txt`

```
[인원·카드 수]
{playerCount}인 / 카드 {cardCount}장

[카드 배치]
- 전체공개 카드 ({publicCount}장): 장소별로 내용이 보이게 놓는다
- 탐색 카드 ({hiddenCount}장): 장소에 제목만 보이게 뒤집어 놓는다 — 플레이어는 제목만 보고 집을지 결정
- Tier 1: 시작 시 공개 / Tier 2: 조사로 획득 / Tier 3: 플레이어 간 교환 필수

[진행]
1. 등장인물 낭독 (각자 introduction)
2. 시놉시스·조사 배경 낭독
3. 조사 (카드 수집)
4. 중간 공유 (교환·심문)
5. 최종 추리·투표

[Second-read 운영 (GM 참고)]
중요한 atom 이 공개되는 순간 (대개 중반 교환 이후) 에, GM 은 해당 second-read 카드를 가진 플레이어에게 귓속말 또는 메모로 "이 카드는 ○○이 드러나고 나면 다르게 읽힌다" 를 전달한다.
GM_진상.txt 의 second-read 타이밍 가이드를 참고하라.

[점수 계산]
- 범인 찾기: 맞히면 +5점
- 비밀 지키기: 비밀이 공개되지 않으면 해당 비밀 점수
- 목표 달성: 각 목표 점수
- 합산 최고점 승자
```

**인코딩**: UTF-8 BOM (`﻿` prefix) — 한국어 Windows 호환 (v1 동일).

**ZIP 라이브러리**: `jszip` (이미 설치됨). v1 과 동일.

---

## UI 세부 (`DownloadPanel`)

Step 5 간단한 화면:

```
┌── Download ──────────────────────────┐
│ [프로젝트: {title}]                   │
│                                       │
│ 포함될 파일:                          │
│ · 시놉시스.txt                        │
│ · GM_진상.txt                         │
│ · 카드_전체목록.txt                   │
│ · 캐릭터_{이름}.txt × {N}             │
│ · 게임설명서.txt                      │
│                                       │
│ ⚠ Graph 가 stale 입니다 — 재생성 후 다│
│   운로드 권장                         │
│                                       │
│ [ZIP 다운로드]                        │
└───────────────────────────────────────┘
```

- stale 상태면 상단에 경고 배너
- 모든 층이 활성이어야 다운로드 가능 (없으면 버튼 비활성)

---

## 검증 체크리스트

- [ ] `npx tsc --noEmit` 에러 0
- [ ] `/api/v2/download` ZIP 응답
- [ ] 파일 5종 생성 확인 (캐릭터 N 명이면 총 4 + N 파일)
- [ ] UTF-8 BOM 붙어서 Windows 메모장 한글 정상
- [ ] GM_진상 파일에 atom-카드 매핑, second-read 타이밍 가이드 포함
- [ ] 게임설명서에 second-read 운영 섹션 포함
- [ ] stale 상태에서도 다운로드 가능 (경고만 표시)
- [ ] v1 파일 건드리지 않음

---

## scout 위임 프롬프트 템플릿

```
참조: .agent/plans/IMPLEMENTATION.md, .agent/plans/w9-download.md, spec.md §10, 기존 lib/fileGenerator.ts 의 BOM 패턴

작업: W9 전체.
- jszip 재사용
- 템플릿 문자열은 이 스펙의 구조 그대로
- 완료 시 실제 ZIP 한 번 받아서 각 파일 열어본 결과 보고
```
