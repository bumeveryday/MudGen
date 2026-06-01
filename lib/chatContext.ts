/**
 * 인앱 챗봇용 시스템 프롬프트 빌더.
 * 현재 프로젝트 상태(hook + active graph/cards/characters)를 직렬화해
 * 첫 'system' 메시지로 박는다. 없는 섹션은 생략 → 어디 단계든 안전하게 호출 가능.
 *
 * Gemma 4 e4b 컨텍스트가 131k 라 풀 시나리오 전부 부어도 보통 30k 안쪽 → 절단 처리 없음.
 * 추후 메시지가 길어져 성능 이슈가 생기면 여기서 트리밍 정책을 추가하면 된다.
 */

import type { ScenarioProject, Graph, Cards, Characters } from './types'

const HEADER = `당신은 머더 미스터리 작가의 브레인스토밍 파트너이자 자문역이다.
사용자는 아래 프로젝트 상태를 보면서 작업 중이다. 사용자가 묻는 것에만 답하고,
요청 없이 시나리오를 다시 쓰거나 JSON 을 출력하지 마라.
한국어로 짧고 구체적으로. 반복되는 군더더기 인사·요약은 빼라.`

export interface ChatContextInput {
  project: ScenarioProject | null
  active: {
    graph: Graph | null
    cards: Cards | null
    characters: Characters | null
  }
}

export function buildSystemPrompt({ project, active }: ChatContextInput): string {
  const sections: string[] = [HEADER]

  if (!project) {
    sections.push('\n[프로젝트 상태]\n아직 프로젝트가 시작되지 않음 (hook 미입력).')
    return sections.join('\n')
  }

  sections.push(formatHook(project))

  if (active.graph) sections.push(formatGraph(active.graph))
  else sections.push('\n[GRAPH] 아직 확정된 그래프 없음.')

  if (active.cards) sections.push(formatCards(active.cards))
  else sections.push('\n[CARDS] 아직 확정된 카드 없음.')

  if (active.characters) sections.push(formatCharacters(active.characters))
  else sections.push('\n[CHARACTERS] 아직 확정된 캐릭터 시트 없음.')

  return sections.join('\n')
}

function formatHook(p: ScenarioProject): string {
  const h = p.hook
  return [
    '\n[HOOK]',
    `title: ${p.title}`,
    `setting: ${h.setting}`,
    `genre / mood: ${h.genre} / ${h.mood}`,
    `playerCount: ${h.playerCount}`,
    `priority: ${h.priority}`,
    `prose:\n${indent(h.prose)}`,
  ].filter(Boolean).join('\n')
}

function formatGraph(g: Graph): string {
  const lines: string[] = ['\n[GRAPH]']
  lines.push(`victim: ${g.victim.name} (${g.victim.job}) — ${g.victim.description}`)
  lines.push(`murderer: ${g.murderer}`)
  lines.push(`players: ${g.playerNames.join(', ')}`)
  if (g.npcs.length) {
    lines.push('npcs:')
    for (const n of g.npcs) lines.push(`  - ${n.name} (${n.role}): ${n.description}`)
  }
  lines.push(`synopsis:\n${indent(g.synopsis)}`)
  lines.push(`containment:\n${indent(g.containment)}`)
  if (g.trickSketch) lines.push(`trickSketch:\n${indent(g.trickSketch)}`)
  if (g.keyRelations) lines.push(`keyRelations:\n${indent(g.keyRelations)}`)
  if (g.atoms.length) {
    lines.push('atoms:')
    for (const a of g.atoms) {
      const head = `  - [${a.kind}/${a.status}] ${a.slotLabel}`
      const owner = a.owner ? ` (owner: ${a.owner})` : ''
      const fact = a.fact ? `\n      fact: ${a.fact}` : ''
      lines.push(head + owner + fact)
    }
  }
  return lines.join('\n')
}

function formatCards(c: Cards): string {
  const lines: string[] = ['\n[CARDS]']
  for (const card of c.cards) {
    const tags = card.tags.length ? ` [${card.tags.join(',')}]` : ''
    const pub = card.isPublic ? ' (public)' : ''
    lines.push(`#${card.number} ${card.title} @ ${card.location} · tier${card.tier}${pub}${tags}`)
    lines.push(indent(card.surface))
    if (card.notesForGM) lines.push(indent(`GM: ${card.notesForGM}`))
  }
  return lines.join('\n')
}

function formatCharacters(c: Characters): string {
  const lines: string[] = ['\n[CHARACTERS]']
  for (const s of c.sheets) {
    lines.push(`\n## ${s.name} — ${s.job}${s.isMurderer ? ' [살인자]' : ''}`)
    lines.push(`background:\n${indent(s.background)}`)
    lines.push(`dayOf:\n${indent(s.dayOf)}`)
    lines.push(`relationships:\n${indent(s.relationships)}`)
    lines.push(`alibi:\n${indent(s.alibi)}`)
    if (s.secrets.length) {
      lines.push('secrets:')
      for (const sec of s.secrets) lines.push(`  - (${sec.points}p) ${sec.content}`)
    }
    if (s.goals.length) {
      lines.push('goals:')
      for (const g of s.goals) lines.push(`  - (${g.points}p) ${g.content}`)
    }
  }
  return lines.join('\n')
}

function indent(s: string): string {
  return s.split('\n').map(l => '  ' + l).join('\n')
}
