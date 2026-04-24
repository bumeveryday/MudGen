import type { Hook, Graph, Card, CharacterSheet } from './types'

export function withBOM(content: string): string {
  return '﻿' + content
}

const LINE = '═══════════════════════════════════════════════════════'
const DIVIDER = '───────────────────────────────────────────────────────'

// ─── 시놉시스 ──────────────────────────────────────────────────

export function generateSynopsisFile(graph: Graph): string {
  const lines: string[] = []
  lines.push('시놉시스')
  lines.push(LINE)
  lines.push('')
  lines.push('【게임 시작 낭독문】')
  lines.push(graph.synopsis)
  lines.push('')
  lines.push('【조사 배경 (경찰 없이 자체 조사하는 이유)】')
  lines.push(graph.containment)
  lines.push('')
  lines.push(LINE)
  lines.push('')
  lines.push('【피해자】')
  lines.push(`${graph.victim.name} (${graph.victim.job})`)
  lines.push(graph.victim.description)
  lines.push('')
  lines.push('【용의자 (= 플레이어 캐릭터)】')
  for (const name of graph.playerNames) lines.push(`- ${name}`)
  if (graph.npcs.length) {
    lines.push('')
    lines.push('【NPC】')
    for (const n of graph.npcs) lines.push(`- ${n.name} (${n.role}): ${n.description}`)
  }
  lines.push(LINE)
  return lines.join('\n')
}

// ─── GM 진상 (atom + 카드 매핑 + second-read 타이밍) ─────────────

export function generateGMFile(graph: Graph, cards: Card[]): string {
  const lines: string[] = []
  lines.push('GM 전용 — 사건 진상 및 운영 자료')
  lines.push(LINE)
  lines.push('')
  lines.push(`【범인】 ${graph.murderer}`)
  lines.push('')
  lines.push(LINE)
  lines.push('')
  lines.push('【진상 원자 (Truth Atoms)】')
  for (const a of graph.atoms.filter(a => a.kind === 'truth')) {
    lines.push(`◆ ${a.slotLabel}`)
    lines.push(`  ${a.fact ?? '(빈 fact)'}`)
    lines.push(`  [atom id: ${a.id}]`)
    lines.push('')
  }
  lines.push(LINE)
  lines.push('')
  lines.push('【캐릭터별 비밀 (Secret Atoms)】')
  for (const name of graph.playerNames) {
    const mine = graph.atoms.filter(a => a.kind === 'secret' && a.owner === name)
    if (!mine.length) continue
    lines.push(`▶ ${name}${name === graph.murderer ? ' (범인)' : ''}`)
    for (const a of mine) {
      lines.push(`  · ${a.slotLabel}: ${a.fact ?? ''}`)
      lines.push(`    [atom id: ${a.id}]`)
    }
    lines.push('')
  }
  lines.push(LINE)
  lines.push('')
  lines.push('【Atom ↔ 카드 매핑】')
  for (const a of graph.atoms) {
    const linked = cards.filter(c => c.links.some(l => l.atomId === a.id))
    lines.push(`· ${a.slotLabel} [${a.id}]`)
    if (!linked.length) {
      lines.push('    (연결된 카드 없음 — 경고: 커버리지 구멍)')
    } else {
      for (const c of linked) {
        const link = c.links.find(l => l.atomId === a.id)!
        const srMark = link.unlockedBy ? ` ← unlock: ${link.unlockedBy}` : ''
        lines.push(`    → 카드 #${c.number} "${c.title}" [${link.role}, weight ${link.weight}]${srMark}`)
      }
    }
    lines.push('')
  }
  lines.push(LINE)
  lines.push('')
  lines.push('【second-read 운영 가이드】')
  const srCards = cards.filter(c => c.links.some(l => l.unlockedBy))
  if (!srCards.length) {
    lines.push('(second-read 카드 없음)')
  } else {
    for (const c of srCards) {
      const srLinks = c.links.filter(l => l.unlockedBy)
      lines.push(`- 카드 #${c.number} "${c.title}"`)
      for (const l of srLinks) {
        const unlockAtom = graph.atoms.find(a => a.id === l.unlockedBy)
        lines.push(`    · [${unlockAtom?.slotLabel ?? l.unlockedBy}] 공개 후 이 카드를 다시 내밀고 "이 부분 다시 보세요" 라고 유도`)
        lines.push(`      → 재해석 대상 atom: ${l.atomId} (${l.role})`)
      }
      lines.push('')
    }
  }
  lines.push(LINE)
  return lines.join('\n')
}

// ─── 카드 전체 목록 ────────────────────────────────────────────

export function generateCardsFile(cards: Card[]): string {
  const lines: string[] = []
  lines.push('단서 카드 전체 목록')
  lines.push(LINE)
  lines.push('')
  for (const c of cards) {
    lines.push(LINE)
    lines.push(`${c.number}. ${c.title}`)
    lines.push(`장소: ${c.location} | tier ${c.tier} | ${c.isPublic ? '전체공개' : '비공개'}`)
    if (c.tags.length) lines.push(`태그: ${c.tags.join(', ')}`)
    lines.push(DIVIDER)
    lines.push(c.surface)
    lines.push('')
    lines.push(`[GM 비고] ${c.notesForGM}`)
    if (c.relevantChar) lines.push(`[관련 캐릭터] ${c.relevantChar}`)
    lines.push('[GM 전용 — 링크]')
    for (const l of c.links) {
      const sr = l.unlockedBy ? ` (unlockedBy=${l.unlockedBy})` : ''
      lines.push(`  · atom ${l.atomId} · ${l.role} · weight ${l.weight}${sr}`)
      lines.push(`    근거: ${l.basis}`)
    }
    lines.push(LINE)
    lines.push('')
  }
  return lines.join('\n')
}

// ─── 캐릭터 시트 ───────────────────────────────────────────────

export function generateCharacterFile(char: CharacterSheet): string {
  const lines: string[] = []
  lines.push(LINE)
  lines.push(`캐릭터 시트: ${char.name}`)
  lines.push(`직업: ${char.job}`)
  if (char.isMurderer) lines.push('※ [GM 전용] 이 캐릭터가 범인입니다.')
  lines.push(LINE)
  lines.push('')
  lines.push('【배경】')
  lines.push(char.background)
  lines.push('')
  lines.push('【사건 당일 행적】')
  lines.push(char.dayOf)
  lines.push('')
  lines.push('【관계】')
  lines.push(char.relationships)
  lines.push('')
  lines.push('【공식 알리바이】')
  lines.push(char.alibi)
  lines.push('')
  for (const s of char.secrets) {
    lines.push(`【비밀】 ★ 유지 시 +${s.points}점`)
    lines.push(s.content)
    lines.push('')
  }
  for (const g of char.goals) {
    lines.push(`【목표】 ★ 달성 시 +${g.points}점`)
    lines.push(g.content)
    lines.push('')
  }
  lines.push('【자기소개 (공개 가능)】')
  lines.push(char.introduction)
  lines.push(LINE)
  return lines.join('\n')
}

// ─── 게임 설명서 ───────────────────────────────────────────────

export function generateRulebookFile(hook: Hook, cards: Card[]): string {
  const totalCards = cards.length
  const tier1 = cards.filter(c => c.tier === 1).length
  const tier2 = cards.filter(c => c.tier === 2).length
  const tier3 = cards.filter(c => c.tier === 3).length
  const srCount = cards.filter(c => c.links.some(l => l.unlockedBy)).length
  const lines: string[] = []
  lines.push('게임 설명서')
  lines.push(LINE)
  lines.push('')
  lines.push('【개요】')
  lines.push(`머더 미스터리는 ${hook.playerCount}인용 추리 롤플레이 게임입니다.`)
  lines.push('각 플레이어는 사건과 관련된 캐릭터를 맡아 범인을 찾거나,')
  lines.push('자신의 비밀을 지키며 목표를 달성합니다.')
  lines.push('')
  lines.push('【게임 준비】')
  lines.push('1. GM 이 각 플레이어에게 캐릭터 시트를 배분합니다.')
  lines.push('2. GM 이 시놉시스를 낭독합니다.')
  lines.push('3. 플레이어는 자신의 캐릭터를 소개합니다.')
  lines.push(`4. 단서 카드 ${totalCards}장을 준비합니다.`)
  lines.push(`   - tier 1 시작 공개: ${tier1}장 — 모두가 즉시 볼 수 있도록 장소에 펼칩니다.`)
  lines.push(`   - tier 2 탐색: ${tier2}장 — 제목만 보이도록 장소에 뒤집어 놓습니다.`)
  lines.push(`   - tier 3 교환 전용: ${tier3}장 — 특정 캐릭터에게 배분, 교환을 유도합니다.`)
  lines.push('')
  lines.push('【게임 진행】')
  lines.push('■ 정보 수집 단계')
  lines.push('  tier 1 카드는 즉시 공개. tier 2 카드는 장소 탐색으로 획득.')
  lines.push('  같은 카드를 먼저 가져가면 독점 소유.')
  lines.push('')
  lines.push('■ 심문과 협상 단계')
  lines.push('  플레이어 간 정보를 교환하고 의심 인물을 추궁합니다.')
  lines.push('  tier 3 카드는 대화 중 자발적/거래적으로 공개합니다.')
  lines.push('')
  lines.push('■ 최후 추리 단계')
  lines.push('  각 플레이어가 범인을 지목하고 이유를 발표합니다.')
  lines.push('  GM 이 진상을 공개합니다.')
  lines.push('')
  if (srCount > 0) {
    lines.push(`【second-read 카드 (${srCount}장)】`)
    lines.push('특정 비밀이 공개된 뒤 GM 이 해당 카드의 다른 해석을 유도합니다.')
    lines.push('GM_진상 파일의 "second-read 운영 가이드" 를 참고하세요.')
    lines.push('')
  }
  lines.push('【점수 계산】')
  lines.push('- 범인 맞히기: +10점')
  lines.push('- 비밀 유지: 각 캐릭터 시트의 비밀 점수 합산')
  lines.push('- 목표 달성: 각 캐릭터 시트의 목표 점수 합산')
  lines.push('- 범인은 끝까지 들키지 않으면 +15점')
  lines.push('')
  lines.push(LINE)
  return lines.join('\n')
}

// ─── 초기 입력 (Hook) ─────────────────────────────────────────

export function generateHookFile(hook: Hook): string {
  const lines: string[] = []
  lines.push('초기 설정 (Hook)')
  lines.push(LINE)
  lines.push('')
  lines.push('【기본 설정】')
  lines.push(`- 인원 수: ${hook.playerCount}명`)
  lines.push(`- 장르: ${hook.genre === 'modern' ? '현대' : '판타지/비현대'}`)
  lines.push(`- 시대·장소: ${hook.setting}`)
  lines.push(`- 톤: ${hook.mood}`)
  lines.push(`- 우선순위: ${hook.priority}`)
  lines.push('')
  lines.push('【산문 치료서】')
  lines.push(hook.prose)
  if (hook.trickSketch) {
    lines.push('')
    lines.push('【핵심 트릭 요약】')
    lines.push(hook.trickSketch)
  }
  if (hook.keyRelations) {
    lines.push('')
    lines.push('【관계 압력 요약】')
    lines.push(hook.keyRelations)
  }
  lines.push('')
  lines.push(LINE)
  return lines.join('\n')
}
