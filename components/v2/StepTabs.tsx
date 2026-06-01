'use client'

import type { GenerationStepV2 } from '@/lib/types'

export interface StepState {
  step: GenerationStepV2
  staleGraph: boolean
  staleCardsSkeleton: boolean
  staleCards: boolean
  staleCharacters: boolean
  hasGraph: boolean
  hasCardsSkeleton: boolean
  hasCards: boolean
  hasCharacters: boolean
}

const LABELS: Record<GenerationStepV2, string> = {
  hook: '1. Hook',
  graph: '2. Graph',
  cardsSkeleton: '3. Skeleton',
  cards: '4. Cards',
  characters: '5. Characters',
  download: '6. Download',
}

const ORDER: GenerationStepV2[] = ['hook', 'graph', 'cardsSkeleton', 'cards', 'characters', 'download']

export function StepTabs({
  state, onNavigate,
}: {
  state: StepState
  onNavigate: (s: GenerationStepV2) => void
}) {
  function stale(s: GenerationStepV2): boolean {
    if (s === 'graph') return state.staleGraph
    if (s === 'cardsSkeleton') return state.staleCardsSkeleton
    if (s === 'cards') return state.staleCards
    if (s === 'characters') return state.staleCharacters
    return false
  }
  function reachable(s: GenerationStepV2): boolean {
    if (s === 'hook') return true
    if (s === 'graph') return true
    if (s === 'cardsSkeleton') return state.hasGraph
    if (s === 'cards') return state.hasGraph
    if (s === 'characters') return state.hasCards
    if (s === 'download') return state.hasCharacters
    return false
  }
  return (
    <div className="flex gap-2 items-center border-b border-amber-900/40 pb-3 mb-6">
      {ORDER.map(s => {
        const active = state.step === s
        const can = reachable(s)
        const isStale = stale(s)
        return (
          <button
            key={s}
            onClick={() => can && onNavigate(s)}
            disabled={!can}
            className={[
              'px-3 py-2 rounded-t border-b-2 text-sm transition font-serif',
              active
                ? 'border-amber-400 text-amber-200 bg-amber-900/20'
                : can
                  ? 'border-transparent text-amber-300/80 hover:text-amber-200'
                  : 'border-transparent text-neutral-600 cursor-not-allowed',
            ].join(' ')}
          >
            {LABELS[s]}
            {isStale && <span className="ml-1 text-red-400" title="상위 층이 수정됨 — 재생성 필요">⚠</span>}
          </button>
        )
      })}
    </div>
  )
}
