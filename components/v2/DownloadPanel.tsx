'use client'

import { useState } from 'react'
import type { Hook, Graph, Cards, Characters } from '@/lib/types'
import type { StaleFlags } from '@/lib/projectStore'
import { generateProseBundle } from '@/lib/fileGenerator'

export interface DownloadPanelProps {
  hook: Hook
  graph: Graph
  cards: Cards
  characters: Characters
  stale: StaleFlags
  onBack: () => void
}

export function DownloadPanel({
  hook, graph, cards, characters, stale, onBack,
}: DownloadPanelProps) {
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  async function handleCopyProse() {
    try {
      const text = generateProseBundle(hook, graph, cards, characters)
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (e) {
      setError(`복사 실패: ${(e as Error).message}`)
    }
  }

  async function handleDownload() {
    setDownloading(true)
    setError(null)
    try {
      const res = await fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hook,
          graph,
          cards: cards.cards,
          characters: characters.sheets,
        }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({ error: '다운로드 실패' }))
        throw new Error(j.error ?? `HTTP ${res.status}`)
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `머더미스터리_${graph.victim.name}.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setDownloading(false)
    }
  }

  const isStale = stale.graph || stale.cards || stale.characters
  const truthCount = graph.atoms.filter(a => a.kind === 'truth').length
  const secretCount = graph.atoms.filter(a => a.kind === 'secret').length
  const tier1 = cards.cards.filter(c => c.tier === 1).length
  const tier2 = cards.cards.filter(c => c.tier === 2).length
  const tier3 = cards.cards.filter(c => c.tier === 3).length
  const publicCards = cards.cards.filter(c => c.isPublic).length
  const secondReadCards = cards.cards.filter(c => c.links.some(l => l.unlockedBy)).length
  const totalSecrets = characters.sheets.reduce((acc, c) => acc + c.secrets.length, 0)
  const totalGoals = characters.sheets.reduce((acc, c) => acc + c.goals.length, 0)

  return (
    <div className="space-y-4">
      {isStale && (
        <div className="bg-red-900/40 border border-red-500 rounded p-3 text-red-100 text-sm">
          <div className="font-bold mb-1">⚠ 상위 층이 수정됨</div>
          <div>
            다운로드 전 재생성 권장:
            {stale.graph && <span className="ml-2 text-amber-200">Graph</span>}
            {stale.cards && <span className="ml-2 text-amber-200">Cards</span>}
            {stale.characters && <span className="ml-2 text-amber-200">Characters</span>}
          </div>
        </div>
      )}

      <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-4 space-y-4">
        <h2 className="text-xl text-amber-300 font-serif">시나리오 요약</h2>

        <div>
          <h3 className="text-sm text-amber-200 mb-1">Hook</h3>
          <ul className="list-disc list-inside text-xs text-neutral-300 space-y-0.5">
            <li>시대·장소: {hook.setting}</li>
            <li>장르·톤: {hook.genre} / {hook.mood}</li>
            <li>플레이어: {hook.playerCount}명</li>
            <li>우선순위: {hook.priority}</li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm text-amber-200 mb-1">Graph</h3>
          <ul className="list-disc list-inside text-xs text-neutral-300 space-y-0.5">
            <li>Atoms: truth {truthCount}개 / secret {secretCount}개</li>
            <li>용의자: {graph.playerNames.join(', ')}</li>
            <li>범인: <span className="text-red-300">{graph.murderer}</span></li>
            <li>피해자: {graph.victim.name} ({graph.victim.job})</li>
            <li>NPC: {graph.npcs.length}명</li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm text-amber-200 mb-1">Cards</h3>
          <ul className="list-disc list-inside text-xs text-neutral-300 space-y-0.5">
            <li>총 {cards.cards.length}장 (tier1 {tier1} / tier2 {tier2} / tier3 {tier3})</li>
            <li>공개 카드: {publicCards}장</li>
            <li>second-read 카드: {secondReadCards}장</li>
          </ul>
        </div>

        <div>
          <h3 className="text-sm text-amber-200 mb-1">Characters</h3>
          <ul className="list-disc list-inside text-xs text-neutral-300 space-y-0.5">
            <li>시트 {characters.sheets.length}개</li>
            <li>secret 총 {totalSecrets}개 / goal 총 {totalGoals}개</li>
            {characters.sheets.map(s => (
              <li key={s.name}>
                {s.name} — secrets {s.secrets.length} / goals {s.goals.length}
                {s.isMurderer && <span className="ml-2 text-red-300">(범인)</span>}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-4 space-y-3">
        <h2 className="text-xl text-amber-300 font-serif">산문으로 복사</h2>
        <p className="text-xs text-neutral-400">
          Hook·사건 개요·등장인물·단서 카드를 한 덩어리 평문으로 합쳐 클립보드에 담는다.
          브라우저 Gemini 등에 붙여넣어 대화로 다듬고, 수정본을 다시 앱에 투입할 때 사용.
        </p>
        <button
          onClick={handleCopyProse}
          className="w-full py-2 text-sm bg-neutral-800 hover:bg-neutral-700 text-amber-200 rounded font-serif border border-amber-900/40"
        >
          {copied ? '✓ 복사됨' : '전체 산문 복사'}
        </button>
      </section>

      <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-4 space-y-3">
        <h2 className="text-xl text-amber-300 font-serif">ZIP 다운로드</h2>
        {error && (
          <div className="bg-red-900/40 border border-red-600 rounded p-2 text-red-200 text-sm">
            {error}
          </div>
        )}
        <button
          onClick={handleDownload}
          disabled={downloading}
          className="w-full py-3 text-base bg-amber-700 hover:bg-amber-600 text-amber-50 rounded font-serif disabled:opacity-50"
        >
          {downloading ? '압축 생성 중…' : `ZIP 다운로드 (머더미스터리_${graph.victim.name}.zip)`}
        </button>

        <div className="text-xs text-neutral-400">
          <div className="mb-1 text-amber-200">포함 파일</div>
          <ul className="list-disc list-inside space-y-0.5">
            <li>시놉시스.txt — 게임 시작 낭독문</li>
            <li>GM_진상.txt — GM 용 진상·관계·전개</li>
            <li>카드_전체목록.txt — 단서 카드 전량</li>
            {characters.sheets.map(s => (
              <li key={s.name}>캐릭터_{s.name}.txt — 플레이어 배부용 시트</li>
            ))}
            <li>게임설명서.txt — 플레이 가이드</li>
            <li>초기설정.txt — Hook 원문 보관</li>
          </ul>
        </div>
      </section>

      <div className="sticky bottom-0 bg-neutral-950/90 py-3 border-t border-amber-900/30 flex justify-start">
        <button
          onClick={onBack}
          className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-amber-200 rounded text-sm"
        >
          ← 이전 단계
        </button>
      </div>
    </div>
  )
}
