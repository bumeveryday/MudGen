'use client'

import { useMemo, useState, useCallback } from 'react'
import type {
  Atom, Card, CardLink, CardTier, AuditReport, AuditorResult, AuditIssue,
} from '@/lib/types'
import { computeMetrics } from '@/lib/graph/metrics'

export type CardsDraft = { cards: Card[] }

export interface CardsReviewProps {
  atoms: Atom[]
  playerNames: string[]
  murderer: string
  draft: CardsDraft
  onChange: (d: CardsDraft) => void
  report: AuditReport | null
  onRunAudit: (provider?: 'gemini' | 'local') => void
  onRegenerate: () => void
  onConfirm: () => void
  busy?: boolean
}

const TIERS: CardTier[] = [1, 2, 3]

export function CardsReview({
  atoms, playerNames, murderer,
  draft, onChange,
  report, onRunAudit, onRegenerate, onConfirm,
  busy = false,
}: CardsReviewProps) {
  const [selectedCardId, setSelectedCardId] = useState<string | null>(draft.cards[0]?.id ?? null)
  const [mergeSelection, setMergeSelection] = useState<Set<string>>(new Set())
  const [showMatrix, setShowMatrix] = useState(false)

  const metrics = useMemo(
    () => computeMetrics({ atoms, cards: draft.cards, playerNames, murderer }),
    [atoms, draft.cards, playerNames, murderer],
  )

  const violationByCardId = useMemo(() => {
    const cardIds = new Set(draft.cards.map(c => c.id))
    const map = new Map<string, 'hard' | 'warning'>()
    for (const v of metrics.hardViolations) {
      for (const id of v.targetIds) if (cardIds.has(id)) map.set(id, 'hard')
    }
    for (const v of metrics.warnings) {
      for (const id of v.targetIds) if (cardIds.has(id) && !map.has(id)) map.set(id, 'warning')
    }
    return map
  }, [metrics.hardViolations, metrics.warnings, draft.cards])

  const sortedCards = useMemo(
    () => [...draft.cards].sort((a, b) => a.number - b.number),
    [draft.cards],
  )

  const updateCard = useCallback((id: string, patch: Partial<Card>) => {
    onChange({ cards: draft.cards.map(c => (c.id === id ? { ...c, ...patch } : c)) })
  }, [draft.cards, onChange])

  const deleteCard = useCallback((id: string) => {
    onChange({ cards: draft.cards.filter(c => c.id !== id) })
    if (selectedCardId === id) {
      const remaining = draft.cards.filter(c => c.id !== id)
      setSelectedCardId(remaining[0]?.id ?? null)
    }
  }, [draft.cards, onChange, selectedCardId])

  const addCard = useCallback(() => {
    const newId = `card_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const maxNumber = draft.cards.reduce((m, c) => Math.max(m, c.number), 0)
    const newCard: Card = {
      id: newId,
      number: maxNumber + 1,
      title: '새 카드',
      location: '',
      surface: '',
      tags: [],
      tier: 2,
      isPublic: false,
      links: [],
      notesForGM: '',
    }
    onChange({ cards: [...draft.cards, newCard] })
    setSelectedCardId(newId)
  }, [draft.cards, onChange])

  const updateLink = useCallback((cardId: string, linkIdx: number, patch: Partial<CardLink>) => {
    const card = draft.cards.find(c => c.id === cardId)
    if (!card) return
    const links = card.links.map((l, i) => (i === linkIdx ? { ...l, ...patch } : l))
    updateCard(cardId, { links })
  }, [draft.cards, updateCard])

  const addLink = useCallback((cardId: string) => {
    const card = draft.cards.find(c => c.id === cardId)
    if (!card) return
    const newLink: CardLink = {
      atomId: atoms[0]?.id ?? '',
      role: 'direct',
      weight: 0.7,
      basis: '',
    }
    updateCard(cardId, { links: [...card.links, newLink] })
  }, [atoms, draft.cards, updateCard])

  const deleteLink = useCallback((cardId: string, linkIdx: number) => {
    const card = draft.cards.find(c => c.id === cardId)
    if (!card) return
    updateCard(cardId, { links: card.links.filter((_, i) => i !== linkIdx) })
  }, [draft.cards, updateCard])

  const selectedCard = useMemo(
    () => draft.cards.find(c => c.id === selectedCardId) ?? null,
    [draft.cards, selectedCardId],
  )

  // atom × card 커버리지 매트릭스 데이터
  const coverageByAtom = useMemo(() => {
    const m = new Map<string, { card: Card; role: CardLink['role'] }[]>()
    for (const a of atoms) m.set(a.id, [])
    for (const c of draft.cards) {
      for (const l of c.links) {
        const list = m.get(l.atomId)
        if (list) list.push({ card: c, role: l.role })
      }
    }
    return m
  }, [atoms, draft.cards])

  const toggleMergeSelect = useCallback((cardId: string) => {
    setMergeSelection(prev => {
      const next = new Set(prev)
      if (next.has(cardId)) next.delete(cardId); else next.add(cardId)
      return next
    })
  }, [])

  // manual merge: 선택한 2장 중 첫 번째 (anchor) 의 link 들에 두 번째 카드의 *주 atom* 을 unlockedBy 로 부여.
  // 결과: anchor 카드는 두 번째 카드가 공개된 후 다르게 읽히는 second-read 카드가 됨.
  const performMerge = useCallback((mode: 'unlock-first' | 'unlock-second') => {
    if (mergeSelection.size !== 2) return
    const [a, b] = Array.from(mergeSelection)
      .map(id => draft.cards.find(c => c.id === id))
      .filter((c): c is Card => Boolean(c))
    if (!a || !b) return
    const [anchor, key] = mode === 'unlock-first' ? [a, b] : [b, a]
    // key 카드의 첫 번째 atomId 를 anchor 의 모든 link 에 unlockedBy 로 부여
    const keyAtomId = key.links[0]?.atomId
    if (!keyAtomId) return
    const next = draft.cards.map(c => {
      if (c.id !== anchor.id) return c
      return {
        ...c,
        links: c.links.map(l => ({ ...l, unlockedBy: keyAtomId })),
        notesForGM: (c.notesForGM ? c.notesForGM + '\n' : '') +
          `[merge] 카드 #${key.number} (${key.title}) 의 atom 공개 후 second-read 활성화.`,
      }
    })
    onChange({ cards: next })
    setMergeSelection(new Set())
    setSelectedCardId(anchor.id)
  }, [mergeSelection, draft.cards, onChange])

  const clearMergeSelection = useCallback(() => setMergeSelection(new Set()), [])

  function sevColor(sev: 'hard' | 'warning' | 'blocking' | 'suggestion'): string {
    switch (sev) {
      case 'hard':
      case 'blocking':
        return 'bg-red-900/60 text-red-200'
      case 'warning':
        return 'bg-yellow-900/40 text-yellow-200'
      case 'suggestion':
        return 'bg-neutral-700/50 text-neutral-300'
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 text-neutral-100">
      {/* 좌: 카드 리스트 + 메트릭 요약 */}
      <aside className="lg:col-span-1 space-y-3">
        <section className="bg-neutral-900/60 rounded p-3 border border-amber-900/30">
          <h4 className="text-amber-300 font-serif text-sm mb-2">메트릭 요약</h4>
          <div className="grid grid-cols-2 gap-1 text-xs">
            <div>Atom: <span className="text-amber-200 font-bold">{metrics.summary.atomCount}</span></div>
            <div>카드: <span className="text-amber-200 font-bold">{metrics.summary.cardCount}</span></div>
            <div>고아: <span className="text-amber-200 font-bold">{metrics.summary.orphanCardCount}</span></div>
            <div>2차 읽기: <span className="text-amber-200 font-bold">{metrics.summary.secondReadCardCount}</span></div>
            <div className="col-span-2">direct 단독: <span className="text-amber-200 font-bold">{(metrics.summary.directSoloRatio * 100).toFixed(0)}%</span></div>
          </div>
        </section>

        <section className="bg-neutral-900/60 rounded p-3 border border-amber-900/30">
          <div className="flex justify-between items-center mb-2 flex-wrap gap-1">
            <h4 className="text-amber-300 font-serif text-sm">카드 목록 ({sortedCards.length})</h4>
            <div className="flex gap-1">
              <button onClick={() => setShowMatrix(s => !s)}
                className="text-xs px-2 py-1 bg-blue-900/40 rounded text-blue-200 hover:bg-blue-900/60">
                {showMatrix ? '매트릭스 닫기' : '커버리지'}
              </button>
              <button onClick={addCard} className="text-xs px-2 py-1 bg-amber-900/40 rounded text-amber-200 hover:bg-amber-900/60">+ 카드</button>
            </div>
          </div>

          {mergeSelection.size > 0 && (
            <div className="mb-2 p-2 rounded bg-amber-950/40 border border-amber-700/40 text-xs space-y-1">
              <div className="text-amber-200">병합 선택: {mergeSelection.size} / 2</div>
              {mergeSelection.size === 2 && (
                <div className="flex gap-1 flex-wrap">
                  <button onClick={() => performMerge('unlock-first')}
                    className="px-2 py-1 bg-amber-800/60 rounded text-amber-100 hover:bg-amber-800">
                    1번 → 2번 공개 후 second-read
                  </button>
                  <button onClick={() => performMerge('unlock-second')}
                    className="px-2 py-1 bg-amber-800/60 rounded text-amber-100 hover:bg-amber-800">
                    2번 → 1번 공개 후 second-read
                  </button>
                </div>
              )}
              <button onClick={clearMergeSelection}
                className="text-[10px] text-neutral-400 hover:text-neutral-200 underline">
                해제
              </button>
            </div>
          )}

          <div className="space-y-1 max-h-[60vh] overflow-y-auto pr-1">
            {sortedCards.map(card => {
              const vio = violationByCardId.get(card.id)
              const selected = selectedCardId === card.id
              const inMerge = mergeSelection.has(card.id)
              return (
                <div key={card.id}
                  className={[
                    'w-full text-left p-2 rounded text-xs transition border-l-4 flex gap-2 items-start',
                    selected ? 'bg-amber-900/30 border-amber-400' : 'bg-neutral-950/60 hover:bg-neutral-800/40',
                    !selected && vio === 'hard' ? 'border-red-500' : '',
                    !selected && vio === 'warning' ? 'border-yellow-500' : '',
                    !selected && !vio ? 'border-transparent' : '',
                  ].join(' ')}>
                  <input type="checkbox" checked={inMerge}
                    onChange={() => toggleMergeSelect(card.id)}
                    onClick={ev => ev.stopPropagation()}
                    title="병합 선택 (2장)"
                    disabled={!inMerge && mergeSelection.size >= 2}
                    className="mt-1 accent-amber-500" />
                  <button onClick={() => setSelectedCardId(card.id)} className="flex-1 text-left">
                    <div className="flex justify-between items-start gap-1">
                      <span className="text-amber-200 font-bold">#{card.number}</span>
                      <span className="flex gap-1">
                        <span className="px-1 rounded bg-blue-900/50 text-blue-200 text-[10px]">T{card.tier}</span>
                        {card.isPublic && <span className="px-1 rounded bg-green-900/50 text-green-200 text-[10px]">공개</span>}
                        {card.links.some(l => l.unlockedBy) && <span className="px-1 rounded bg-purple-900/50 text-purple-200 text-[10px]">2nd</span>}
                      </span>
                    </div>
                    <div className="text-amber-100 truncate">{card.title || '(제목 없음)'}</div>
                    <div className="text-neutral-400 truncate">{card.location || '(장소 미정)'}</div>
                  </button>
                </div>
              )
            })}
            {sortedCards.length === 0 && <div className="text-xs text-neutral-500 p-2">카드 없음</div>}
          </div>
        </section>
      </aside>

      {/* 중앙: 매트릭스 또는 선택 카드 편집 */}
      <main className="lg:col-span-2 space-y-3">
        {showMatrix ? (
          <section className="bg-neutral-900/60 rounded p-4 border border-amber-900/30">
            <div className="flex justify-between items-center mb-3">
              <h3 className="text-amber-300 font-serif">Atom × Card 커버리지 매트릭스</h3>
              <button onClick={() => setShowMatrix(false)} className="text-xs text-neutral-400 hover:text-neutral-200">닫기</button>
            </div>
            <div className="text-[10px] text-neutral-400 mb-2">
              D=direct · C=corroborating · M=misdirection · ⨯=link 없음. atom 의 layer 별 권장 link 수: entry 3+ / mid 2~3 / core 2.
            </div>
            <div className="overflow-auto max-h-[70vh]">
              <table className="text-[10px] border-collapse">
                <thead className="sticky top-0 bg-neutral-900">
                  <tr>
                    <th className="text-left p-1 sticky left-0 bg-neutral-900 z-10">Atom</th>
                    <th className="text-center p-1">Total</th>
                    {sortedCards.map(c => (
                      <th key={c.id} className="p-1 text-center" title={c.title}>
                        <div className="-rotate-45 origin-bottom-left translate-y-3 whitespace-nowrap text-amber-200 w-4">#{c.number}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {atoms.map(a => {
                    const list = coverageByAtom.get(a.id) ?? []
                    const target = a.layer === '표층' ? 3 : 2
                    const totalColor =
                      list.length < target ? 'text-red-300' :
                      list.length > target + 2 ? 'text-yellow-300' :
                      'text-emerald-300'
                    return (
                      <tr key={a.id} className="border-t border-neutral-800">
                        <td className="p-1 sticky left-0 bg-neutral-900 max-w-[12rem] truncate" title={a.slotLabel}>
                          <span className="opacity-60">[{a.layer}]</span> {a.kind === 'secret' ? '🔒' : '✓'} {a.slotLabel}
                        </td>
                        <td className={`p-1 text-center font-bold ${totalColor}`}>{list.length}</td>
                        {sortedCards.map(c => {
                          const link = c.links.find(l => l.atomId === a.id)
                          const sym = !link ? '' :
                            link.role === 'direct' ? 'D' :
                            link.role === 'corroborating' ? 'C' : 'M'
                          const cellColor =
                            !link ? 'text-neutral-700' :
                            link.role === 'direct' ? 'text-emerald-300 bg-emerald-950/30' :
                            link.role === 'corroborating' ? 'text-blue-300 bg-blue-950/30' :
                            'text-yellow-300 bg-yellow-950/30'
                          return (
                            <td key={c.id} className={`p-1 text-center ${cellColor}`} title={link?.basis}>
                              {sym}{link?.unlockedBy ? '*' : ''}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : selectedCard === null ? (
          <section className="bg-neutral-900/60 rounded p-6 border border-amber-900/30 text-center text-neutral-400 text-sm">
            편집할 카드를 선택하거나 새로 추가하세요.
          </section>
        ) : (
          <section className="bg-neutral-900/60 rounded p-4 border border-amber-900/30 space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-amber-300 font-serif">카드 #{selectedCard.number} 편집</h3>
              <button onClick={() => deleteCard(selectedCard.id)} className="text-xs text-red-400 hover:text-red-300">카드 삭제</button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <label className="text-xs text-amber-200 col-span-1">
                번호
                <input type="number" value={selectedCard.number}
                  onChange={e => updateCard(selectedCard.id, { number: parseInt(e.target.value) || 0 })}
                  className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
              </label>
              <label className="text-xs text-amber-200 col-span-1">
                tier
                <select value={selectedCard.tier}
                  onChange={e => updateCard(selectedCard.id, { tier: parseInt(e.target.value) as CardTier })}
                  className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm">
                  {TIERS.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <label className="text-xs text-amber-200 col-span-1 flex flex-col">
                공개
                <span className="mt-1 flex items-center gap-2 p-2 rounded bg-neutral-950 border border-amber-900/40">
                  <input type="checkbox" checked={selectedCard.isPublic}
                    onChange={e => updateCard(selectedCard.id, { isPublic: e.target.checked })}
                    className="accent-amber-500" />
                  <span className="text-sm text-neutral-200">isPublic</span>
                </span>
              </label>
            </div>

            <label className="text-xs text-amber-200 block">
              제목
              <input value={selectedCard.title}
                onChange={e => updateCard(selectedCard.id, { title: e.target.value })}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <label className="text-xs text-amber-200 block">
              장소
              <input value={selectedCard.location}
                onChange={e => updateCard(selectedCard.id, { location: e.target.value })}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <label className="text-xs text-amber-200 block">
              surface (플레이어에게 공개되는 본문)
              <textarea value={selectedCard.surface}
                onChange={e => updateCard(selectedCard.id, { surface: e.target.value })}
                rows={5}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <label className="text-xs text-amber-200 block">
              notesForGM (GM 전용)
              <textarea value={selectedCard.notesForGM}
                onChange={e => updateCard(selectedCard.id, { notesForGM: e.target.value })}
                rows={3}
                className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-amber-200">
                tags (쉼표 구분)
                <input value={selectedCard.tags.join(', ')}
                  onChange={e => updateCard(selectedCard.id, {
                    tags: e.target.value.split(',').map(t => t.trim()).filter(Boolean),
                  })}
                  className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm" />
              </label>
              <label className="text-xs text-amber-200">
                relevantChar
                <select value={selectedCard.relevantChar ?? ''}
                  onChange={e => updateCard(selectedCard.id, {
                    relevantChar: e.target.value === '' ? undefined : e.target.value,
                  })}
                  className="w-full p-2 mt-1 rounded bg-neutral-950 border border-amber-900/40 text-neutral-100 text-sm">
                  <option value="">(없음)</option>
                  {playerNames.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            </div>

            <div className="space-y-2 pt-2 border-t border-amber-900/30">
              <div className="flex justify-between items-center">
                <h4 className="text-amber-300 font-serif text-sm">링크 ({selectedCard.links.length})</h4>
                <button onClick={() => addLink(selectedCard.id)} className="text-xs px-2 py-1 bg-amber-900/40 rounded text-amber-200 hover:bg-amber-900/60">+ 링크</button>
              </div>
              {selectedCard.links.map((link, idx) => (
                <div key={idx} className="p-2 rounded bg-neutral-950/70 border border-amber-900/40 space-y-2">
                  <div className="grid grid-cols-12 gap-2">
                    <label className="text-[10px] text-amber-200 col-span-5">
                      atomId
                      <select value={link.atomId}
                        onChange={e => updateLink(selectedCard.id, idx, { atomId: e.target.value })}
                        className="w-full p-1 mt-1 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-xs">
                        {atoms.length === 0 && <option value="">Atom 없음</option>}
                        {atoms.map(a => (
                          <option key={a.id} value={a.id}>
                            {a.kind === 'secret' ? `🔒` : `✓`} {a.slotLabel}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-[10px] text-amber-200 col-span-3">
                      role
                      <select value={link.role}
                        onChange={e => updateLink(selectedCard.id, idx, { role: e.target.value as CardLink['role'] })}
                        className="w-full p-1 mt-1 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-xs">
                        <option value="direct">direct</option>
                        <option value="corroborating">corrob.</option>
                        <option value="misdirection">misdir.</option>
                      </select>
                    </label>
                    <label className="text-[10px] text-amber-200 col-span-2">
                      weight
                      <input type="number" min={0} max={1} step={0.05} value={link.weight}
                        onChange={e => updateLink(selectedCard.id, idx, { weight: parseFloat(e.target.value) || 0 })}
                        className="w-full p-1 mt-1 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-xs" />
                    </label>
                    <div className="col-span-2 flex items-end">
                      <button onClick={() => deleteLink(selectedCard.id, idx)}
                        className="w-full text-xs text-red-400 hover:text-red-300 p-1">삭제</button>
                    </div>
                  </div>
                  <label className="text-[10px] text-amber-200 block">
                    unlockedBy (second-read)
                    <select value={link.unlockedBy ?? ''}
                      onChange={e => updateLink(selectedCard.id, idx, {
                        unlockedBy: e.target.value === '' ? undefined : e.target.value,
                      })}
                      className="w-full p-1 mt-1 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-xs">
                      <option value="">(없음)</option>
                      {atoms.map(a => (
                        <option key={a.id} value={a.id}>
                          {a.kind === 'secret' ? `🔒` : `✓`} {a.slotLabel}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[10px] text-amber-200 block">
                    basis (작가 주석)
                    <textarea value={link.basis}
                      onChange={e => updateLink(selectedCard.id, idx, { basis: e.target.value })}
                      rows={2}
                      className="w-full p-1 mt-1 rounded bg-neutral-900 border border-amber-900/40 text-neutral-100 text-xs" />
                  </label>
                </div>
              ))}
              {selectedCard.links.length === 0 && <div className="text-xs text-neutral-500">링크 없음 — 추가 필요</div>}
            </div>
          </section>
        )}
      </main>

      {/* 우: 검증 패널 */}
      <aside className="lg:col-span-1 space-y-3">
        <section className="bg-neutral-900/60 rounded p-3 border border-amber-900/30">
          <h4 className="text-amber-300 font-serif text-sm mb-2">결정론 메트릭</h4>
          {metrics.hardViolations.length === 0 && metrics.warnings.length === 0 ? (
            <div className="text-xs text-green-400">위반 없음</div>
          ) : (
            <div className="space-y-2">
              {metrics.hardViolations.map((v, i) => (
                <div key={`h${i}`} className={`p-2 rounded text-xs ${sevColor('hard')}`}>
                  <div className="font-bold">HARD · {v.kind}</div>
                  <div>{v.detail}</div>
                  {v.targetIds.length > 0 && (
                    <div className="mt-1 text-[10px]">
                      {v.targetIds.filter(id => draft.cards.some(c => c.id === id)).map(id => {
                        const c = draft.cards.find(cc => cc.id === id)!
                        return (
                          <button key={id} onClick={() => setSelectedCardId(id)}
                            className="underline mr-1 hover:text-amber-100">
                            #{c.number}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))}
              {metrics.warnings.map((v, i) => (
                <div key={`w${i}`} className={`p-2 rounded text-xs ${sevColor('warning')}`}>
                  <div className="font-bold">WARN · {v.kind}</div>
                  <div>{v.detail}</div>
                  {v.targetIds.length > 0 && (
                    <div className="mt-1 text-[10px]">
                      {v.targetIds.filter(id => draft.cards.some(c => c.id === id)).map(id => {
                        const c = draft.cards.find(cc => cc.id === id)!
                        return (
                          <button key={id} onClick={() => setSelectedCardId(id)}
                            className="underline mr-1 hover:text-amber-100">
                            #{c.number}
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-neutral-900/60 rounded p-3 border border-amber-900/30">
          <div className="flex justify-between items-center mb-2">
            <h4 className="text-amber-300 font-serif text-sm">감사관 보고서</h4>
            <div className="flex gap-1">
              <button onClick={() => onRunAudit('gemini')} disabled={busy}
                className="text-[10px] px-2 py-1 bg-amber-900/40 rounded text-amber-200 hover:bg-amber-900/60 disabled:opacity-50">
                Gemini
              </button>
              <button onClick={() => onRunAudit('local')} disabled={busy}
                className="text-[10px] px-2 py-1 bg-blue-900/40 rounded text-blue-200 hover:bg-blue-900/60 disabled:opacity-50">
                Gemma
              </button>
            </div>
          </div>
          {report === null ? (
            <div className="text-xs text-neutral-500">감사 미실행</div>
          ) : (
            <div className="space-y-2">
              {report.results.map((r: AuditorResult) => (
                <details key={r.kind} className="group bg-neutral-950/60 rounded p-2 border border-amber-900/30">
                  <summary className="cursor-pointer text-xs text-amber-200 flex justify-between">
                    <span>{r.kind}</span>
                    <span className="text-neutral-400">{r.issues.length} 건</span>
                  </summary>
                  <div className="mt-2 space-y-1">
                    {r.issues.length === 0 ? (
                      <div className="text-[10px] text-green-400">이슈 없음</div>
                    ) : (
                      r.issues.map((iss: AuditIssue, i) => (
                        <div key={i} className={`p-2 rounded text-[10px] ${sevColor(iss.severity)}`}>
                          <div className="font-bold">[{iss.severity}] {iss.where}</div>
                          <div>{iss.reason}</div>
                          {iss.misreadAs && <div className="mt-1 opacity-80">→ misread: {iss.misreadAs}</div>}
                        </div>
                      ))
                    )}
                  </div>
                </details>
              ))}
            </div>
          )}
        </section>
      </aside>

      {/* 하단 액션 바 */}
      <div className="lg:col-span-4 sticky bottom-0 z-10 bg-neutral-950/90 py-3 flex gap-2 justify-end border-t border-amber-900/30">
        <button onClick={onRegenerate} disabled={busy}
          className="px-4 py-2 rounded bg-neutral-800 hover:bg-neutral-700 text-amber-200 text-sm disabled:opacity-50">
          초안 재생성
        </button>
        <button onClick={onConfirm} disabled={busy || metrics.hardViolations.length > 0}
          className="px-4 py-2 rounded bg-amber-700 hover:bg-amber-600 text-amber-50 text-sm disabled:opacity-50"
          title={metrics.hardViolations.length > 0 ? 'hard 위반 해결 후 확정 가능' : ''}>
          Cards 확정 → Characters
        </button>
      </div>
    </div>
  )
}
