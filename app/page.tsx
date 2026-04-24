'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import type {
  ScenarioProject,
  Graph,
  Cards,
  Characters,
  Card,
  CharacterSheet,
  Atom,
  AuditReport,
  AuditIssue,
  GenerationStepV2,
} from '@/lib/types'
import type { StaleFlags } from '@/lib/projectStore'
import { readOpenRouterStream } from '@/lib/streaming'
import { parseJSON } from '@/lib/utils'

import { StepTabs, type StepState } from '@/components/v2/StepTabs'
import { HookInput, type HookFormValues } from '@/components/v2/HookInput'
import { GraphReview, type GraphDraft } from '@/components/v2/GraphReview'
import { CardsReview, type CardsDraft } from '@/components/v2/CardsReview'
import { CharactersReview, type CharactersDraft } from '@/components/v2/CharactersReview'
import { DownloadPanel } from '@/components/v2/DownloadPanel'

interface ProjectResponse {
  project: ScenarioProject
  active: { graph: Graph | null; cards: Cards | null; characters: Characters | null }
  stale: StaleFlags
}

function randomId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

function graphToDraft(g: Graph): GraphDraft {
  return {
    atoms: g.atoms,
    playerNames: g.playerNames,
    victim: g.victim,
    npcs: g.npcs,
    murderer: g.murderer,
    synopsis: g.synopsis,
    containment: g.containment,
  }
}

// LLM 이 반환한 graph 초안에 atom.id / atom.status 주입.
function normalizeGraphDraft(raw: unknown): GraphDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const atomsRaw = r.atoms
  if (!Array.isArray(atomsRaw)) return null
  const atoms: Atom[] = atomsRaw.map(a => {
    const ra = a as Record<string, unknown>
    const atom: Atom = {
      id: (ra.id as string) || randomId('atom'),
      kind: (ra.kind as Atom['kind']) ?? 'truth',
      status: (ra.status as Atom['status']) ?? 'fact',
      owner: ra.owner as string | undefined,
      slotLabel: (ra.slotLabel as string) ?? '',
      fact: ra.fact as string | undefined,
      origin: (ra.origin as Atom['origin']) ?? 'llm-suggested',
    }
    return atom
  })
  return {
    atoms,
    playerNames: (r.playerNames as string[]) ?? [],
    victim: (r.victim as GraphDraft['victim']) ?? { name: '', job: '', description: '' },
    npcs: (r.npcs as GraphDraft['npcs']) ?? [],
    murderer: (r.murderer as string) ?? '',
    synopsis: (r.synopsis as string) ?? '',
    containment: (r.containment as string) ?? '',
  }
}

function normalizeCardsDraft(raw: unknown): CardsDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const cardsRaw = r.cards
  if (!Array.isArray(cardsRaw)) return null
  const cards: Card[] = cardsRaw.map((c, i) => {
    const rc = c as Record<string, unknown>
    const linksRaw = (rc.links as unknown[]) ?? []
    return {
      id: (rc.id as string) || randomId('card'),
      number: (rc.number as number) ?? i + 1,
      title: (rc.title as string) ?? '',
      surface: (rc.surface as string) ?? '',
      location: (rc.location as string) ?? '',
      tags: Array.isArray(rc.tags) ? (rc.tags as string[]) : [],
      tier: ((rc.tier as number) ?? 2) as Card['tier'],
      isPublic: Boolean(rc.isPublic),
      links: linksRaw.map(l => {
        const rl = l as Record<string, unknown>
        return {
          atomId: (rl.atomId as string) ?? '',
          role: (rl.role as Card['links'][number]['role']) ?? 'corroborating',
          weight: typeof rl.weight === 'number' ? rl.weight : 0.5,
          basis: (rl.basis as string) ?? '',
          unlockedBy: rl.unlockedBy ? (rl.unlockedBy as string) : undefined,
        }
      }),
      notesForGM: (rc.notesForGM as string) ?? '',
      relevantChar: rc.relevantChar ? (rc.relevantChar as string) : undefined,
    }
  })
  return { cards }
}

function normalizeSheet(raw: unknown): CharacterSheet | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const secretsRaw = (r.secrets as unknown[]) ?? []
  const goalsRaw = (r.goals as unknown[]) ?? []
  return {
    name: (r.name as string) ?? '',
    job: (r.job as string) ?? '',
    isMurderer: Boolean(r.isMurderer),
    background: (r.background as string) ?? '',
    dayOf: (r.dayOf as string) ?? '',
    relationships: (r.relationships as string) ?? '',
    alibi: (r.alibi as string) ?? '',
    secrets: secretsRaw.map(s => {
      const rs = s as Record<string, unknown>
      return {
        content: (rs.content as string) ?? '',
        points: typeof rs.points === 'number' ? rs.points : 10,
        atomId: (rs.atomId as string) ?? '',
      }
    }),
    goals: goalsRaw.map(g => {
      const rg = g as Record<string, unknown>
      return {
        content: (rg.content as string) ?? '',
        points: typeof rg.points === 'number' ? rg.points : 10,
      }
    }),
    introduction: (r.introduction as string) ?? '',
  }
}

export default function Home() {
  const [projectId, setProjectId] = useState<string | null>(null)
  const [project, setProject] = useState<ScenarioProject | null>(null)
  const [active, setActive] = useState<ProjectResponse['active']>({ graph: null, cards: null, characters: null })
  const [stale, setStale] = useState<StaleFlags>({ graph: false, cards: false, characters: false })
  const [step, setStep] = useState<GenerationStepV2>('hook')

  const [graphDraft, setGraphDraft] = useState<GraphDraft | null>(null)
  const [cardsDraft, setCardsDraft] = useState<CardsDraft | null>(null)
  const [charsDraft, setCharsDraft] = useState<CharactersDraft | null>(null)

  const [cardsAudit, setCardsAudit] = useState<AuditReport | null>(null)
  const [charsAudit, setCharsAudit] = useState<AuditReport | null>(null)

  const [busy, setBusy] = useState(false)
  const [streamingText, setStreamingText] = useState<string>('')
  const [streamingLabel, setStreamingLabel] = useState<string>('')
  const [patching, setPatching] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)

  // 초기 로드 — URL ?id= 읽어서 프로젝트 로드
  useEffect(() => {
    const url = new URL(window.location.href)
    const id = url.searchParams.get('id')
    if (id) {
      setProjectId(id)
      void loadProject(id, { initial: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const loadProject = useCallback(async (
    id: string,
    opts: { initial?: boolean; preserveStep?: boolean } = {},
  ) => {
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/projects/${id}`)
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? `프로젝트 로드 실패 (${res.status})`)
      }
      const data = (await res.json()) as ProjectResponse
      setProject(data.project)
      setActive(data.active)
      setStale(data.stale)

      if (data.active.graph) setGraphDraft(graphToDraft(data.active.graph))
      else setGraphDraft(null)

      if (data.active.cards) setCardsDraft({ cards: data.active.cards.cards })
      else setCardsDraft(null)

      if (data.active.characters) setCharsDraft({ sheets: data.active.characters.sheets })
      else setCharsDraft({ sheets: [] })

      if (opts.initial && !opts.preserveStep) {
        const s: GenerationStepV2 =
          data.active.characters ? 'download' :
          data.active.cards ? 'characters' :
          data.active.graph ? 'cards' :
          'graph'
        setStep(s)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }, [])

  // ─── Hook ──────────────────────────────────────────────────────

  async function submitHook(v: HookFormValues) {
    setBusy(true); setError(null)
    try {
      if (!projectId) {
        const res = await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hook: v }),
        })
        if (!res.ok) {
          const j = await res.json().catch(() => ({}))
          throw new Error(j.error ?? `프로젝트 생성 실패`)
        }
        const { id } = (await res.json()) as { id: string }
        setProjectId(id)
        window.history.replaceState(null, '', `?id=${id}`)
        await loadProject(id)
        setStep('graph')
      } else {
        const res = await fetch(`/api/projects/${projectId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ op: 'update_hook', hook: v }),
        })
        if (!res.ok) {
          const j = await res.json().catch(() => ({}))
          throw new Error(j.error ?? `hook 수정 실패`)
        }
        await loadProject(projectId)
        setStep('graph')
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // ─── Graph ────────────────────────────────────────────────────

  async function generateGraph() {
    if (!project) return
    setBusy(true); setError(null); setStreamingText(''); setStreamingLabel('Graph 초안 생성 중…')
    const ac = new AbortController(); abortRef.current = ac
    try {
      const res = await fetch('/api/graph/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hook: project.hook }),
        signal: ac.signal,
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? `graph draft 생성 실패`)
      }
      const full = await readOpenRouterStream(res, setStreamingText, ac.signal)
      const parsed = parseJSON<unknown>(full)
      const draft = normalizeGraphDraft(parsed)
      if (!draft) throw new Error('Graph JSON 파싱 실패')
      setGraphDraft(draft)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    } finally {
      setBusy(false); setStreamingText(''); setStreamingLabel('')
    }
  }

  async function confirmGraph() {
    if (!projectId || !graphDraft) return
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'push_graph', graph: graphDraft }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? 'graph 저장 실패')
      }
      await loadProject(projectId)
      // Graph 가 바뀌면 cards/characters 는 stale 되므로 drafts 도 초기화
      setCardsDraft(null); setCharsDraft({ sheets: [] })
      setCardsAudit(null); setCharsAudit(null)
      setStep('cards')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // ─── Cards ────────────────────────────────────────────────────

  async function generateCards() {
    if (!project || !active.graph) { setError('활성 Graph 없음'); return }
    setBusy(true); setError(null); setStreamingText(''); setStreamingLabel('Cards 생성 중…')
    const ac = new AbortController(); abortRef.current = ac
    try {
      const res = await fetch('/api/cards/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hook: project.hook, graph: active.graph }),
        signal: ac.signal,
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? `cards 생성 실패`)
      }
      const full = await readOpenRouterStream(res, setStreamingText, ac.signal)
      const parsed = parseJSON<unknown>(full)
      const draft = normalizeCardsDraft(parsed)
      if (!draft) throw new Error('Cards JSON 파싱 실패')
      setCardsDraft(draft)
      setCardsAudit(null)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    } finally {
      setBusy(false); setStreamingText(''); setStreamingLabel('')
    }
  }

  async function runCardsAudit(provider: 'gemini' | 'local' = 'gemini') {
    if (!project || !active.graph || !cardsDraft) return
    setBusy(true); setError(null)
    try {
      const res = await fetch('/api/cards/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hook: project.hook,
          graph: active.graph,
          cards: cardsDraft.cards,
          provider,
        }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? 'cards 감사 실패')
      }
      const report = (await res.json()) as AuditReport
      setCardsAudit(report)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function confirmCards() {
    if (!projectId || !cardsDraft) return
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'push_cards', cards: { cards: cardsDraft.cards } }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? 'cards 저장 실패')
      }
      await loadProject(projectId)
      // Cards 확정 시 characters 리셋
      setCharsDraft({ sheets: [] })
      setCharsAudit(null)
      setStep('characters')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // ─── Characters ───────────────────────────────────────────────

  async function generateCharacterSheet(name: string) {
    if (!project || !active.graph || !cardsDraft) return
    setBusy(true); setError(null); setStreamingText(''); setStreamingLabel(`${name} 시트 생성 중…`)
    const ac = new AbortController(); abortRef.current = ac
    try {
      const res = await fetch('/api/characters/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hook: project.hook,
          graph: active.graph,
          cards: cardsDraft.cards,
          targetName: name,
        }),
        signal: ac.signal,
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? `${name} 시트 생성 실패`)
      }
      const full = await readOpenRouterStream(res, setStreamingText, ac.signal)
      const parsed = parseJSON<unknown>(full)
      const sheet = normalizeSheet(parsed)
      if (!sheet) throw new Error('CharacterSheet JSON 파싱 실패')
      // 이름 강제 매칭
      sheet.name = name
      setCharsDraft(prev => {
        const sheets = prev?.sheets ?? []
        const idx = sheets.findIndex(s => s.name === name)
        if (idx >= 0) {
          const next = [...sheets]; next[idx] = sheet; return { sheets: next }
        }
        return { sheets: [...sheets, sheet] }
      })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    } finally {
      setBusy(false); setStreamingText(''); setStreamingLabel('')
    }
  }

  async function runCharsAudit() {
    if (!project || !active.graph || !cardsDraft || !charsDraft || charsDraft.sheets.length === 0) return
    setBusy(true); setError(null)
    try {
      const res = await fetch('/api/characters/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hook: project.hook,
          graph: active.graph,
          cards: cardsDraft.cards,
          characters: charsDraft.sheets,
        }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? 'characters 감사 실패')
      }
      const report = (await res.json()) as AuditReport
      setCharsAudit(report)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function patchCharacter(name: string, issues: AuditIssue[]) {
    if (!project || !active.graph || !cardsDraft || !charsDraft) return
    const current = charsDraft.sheets.find(s => s.name === name)
    if (!current) return
    setPatching(name); setError(null); setStreamingText(''); setStreamingLabel(`${name} 패치 중…`)
    const ac = new AbortController(); abortRef.current = ac
    try {
      const res = await fetch('/api/characters/patch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hook: project.hook,
          graph: active.graph,
          cards: cardsDraft.cards,
          current,
          issues,
        }),
        signal: ac.signal,
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? `${name} 패치 실패`)
      }
      const full = await readOpenRouterStream(res, setStreamingText, ac.signal)
      const parsed = parseJSON<unknown>(full)
      const sheet = normalizeSheet(parsed)
      if (!sheet) throw new Error('패치 결과 파싱 실패')
      sheet.name = name
      setCharsDraft(prev => {
        if (!prev) return prev
        const sheets = prev.sheets.map(s => (s.name === name ? sheet : s))
        return { sheets }
      })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    } finally {
      setPatching(null); setStreamingText(''); setStreamingLabel('')
    }
  }

  async function confirmCharacters() {
    if (!projectId || !charsDraft) return
    setBusy(true); setError(null)
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'push_characters', characters: { sheets: charsDraft.sheets } }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? 'characters 저장 실패')
      }
      await loadProject(projectId)
      setStep('download')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // ─── UI helpers ──────────────────────────────────────────────

  function abort() {
    abortRef.current?.abort()
  }

  function newProject() {
    if (busy) return
    window.history.replaceState(null, '', window.location.pathname)
    setProjectId(null); setProject(null)
    setActive({ graph: null, cards: null, characters: null })
    setStale({ graph: false, cards: false, characters: false })
    setGraphDraft(null); setCardsDraft(null); setCharsDraft(null)
    setCardsAudit(null); setCharsAudit(null)
    setStep('hook'); setError(null)
  }

  const stepState: StepState = {
    step,
    staleGraph: stale.graph,
    staleCards: stale.cards,
    staleCharacters: stale.characters,
    hasGraph: active.graph !== null,
    hasCards: active.cards !== null,
    hasCharacters: active.characters !== null,
  }

  // ─── 렌더 ─────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100">
      <header className="border-b border-amber-900/40 bg-neutral-900/60 sticky top-0 z-20 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 py-3 flex justify-between items-center">
          <div>
            <h1 className="text-amber-200 font-serif text-xl">머더 미스터리 생성기 v2</h1>
            {project && (
              <div className="text-xs text-neutral-400">
                {project.title} · hook#{project.hook.hash.slice(0, 6)}
              </div>
            )}
          </div>
          <div className="flex gap-2 items-center">
            {busy && (
              <button onClick={abort}
                className="text-xs px-2 py-1 bg-red-900/50 text-red-200 rounded hover:bg-red-900/70">
                중단
              </button>
            )}
            <button onClick={newProject} disabled={busy}
              className="text-xs px-2 py-1 bg-neutral-800 text-amber-200 rounded hover:bg-neutral-700 disabled:opacity-50">
              새 프로젝트
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6">
        <StepTabs state={stepState} onNavigate={setStep} />

        {error && (
          <div className="mb-4 bg-red-900/40 border border-red-600 rounded p-3 text-red-200 text-sm flex justify-between items-start">
            <span>오류: {error}</span>
            <button onClick={() => setError(null)} className="ml-2 text-red-300 hover:text-red-100">✕</button>
          </div>
        )}

        {streamingLabel && (
          <div className="mb-4 bg-neutral-900/60 border border-amber-900/40 rounded p-3">
            <div className="text-xs text-amber-300 font-serif mb-1">{streamingLabel}</div>
            <pre className="text-xs text-neutral-400 whitespace-pre-wrap max-h-40 overflow-y-auto font-mono">
              {streamingText || '(응답 대기 중…)'}
            </pre>
          </div>
        )}

        {/* Hook step */}
        {step === 'hook' && (
          <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-4">
            <h2 className="text-amber-300 font-serif text-lg mb-3">
              {projectId ? 'Hook 수정 (재확정 시 상위 층 stale 배지)' : '새 시나리오 — Hook 입력'}
            </h2>
            <HookInput
              initial={project ? {
                prose: project.hook.prose,
                setting: project.hook.setting,
                genre: project.hook.genre,
                mood: project.hook.mood,
                playerCount: project.hook.playerCount,
                priority: project.hook.priority,
                trickSketch: project.hook.trickSketch,
                keyRelations: project.hook.keyRelations,
              } : undefined}
              onSubmit={submitHook}
              busy={busy}
            />
          </section>
        )}

        {/* Graph step */}
        {step === 'graph' && project && (
          graphDraft === null ? (
            <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-6 text-center">
              <p className="text-neutral-300 mb-4">아직 Graph 초안이 없습니다.</p>
              <button onClick={generateGraph} disabled={busy}
                className="px-4 py-2 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded font-serif disabled:opacity-50">
                {busy ? '생성 중…' : 'Graph 초안 생성'}
              </button>
            </section>
          ) : (
            <GraphReview
              draft={graphDraft}
              onChange={setGraphDraft}
              onConfirm={confirmGraph}
              onRegenerate={generateGraph}
              busy={busy}
            />
          )
        )}

        {/* Cards step */}
        {step === 'cards' && project && active.graph && (
          cardsDraft === null ? (
            <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-6 text-center">
              <p className="text-neutral-300 mb-4">Cards 초안이 없습니다.</p>
              <button onClick={generateCards} disabled={busy}
                className="px-4 py-2 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded font-serif disabled:opacity-50">
                {busy ? '생성 중…' : 'Cards 초안 생성'}
              </button>
            </section>
          ) : (
            <CardsReview
              atoms={active.graph.atoms}
              playerNames={active.graph.playerNames}
              murderer={active.graph.murderer}
              draft={cardsDraft}
              onChange={setCardsDraft}
              report={cardsAudit}
              onRunAudit={runCardsAudit}
              onRegenerate={generateCards}
              onConfirm={confirmCards}
              busy={busy}
            />
          )
        )}

        {/* Characters step */}
        {step === 'characters' && project && active.graph && cardsDraft && (
          <div className="space-y-3">
            <CharactersReview
              playerNames={active.graph.playerNames}
              draft={charsDraft ?? { sheets: [] }}
              onChange={setCharsDraft}
              report={charsAudit}
              onRunAudit={runCharsAudit}
              onPatch={patchCharacter}
              onRegenerate={generateCharacterSheet}
              onConfirm={confirmCharacters}
              busy={busy}
              patching={patching}
            />
          </div>
        )}

        {/* Download step */}
        {step === 'download' && project && active.graph && active.cards && active.characters && (
          <DownloadPanel
            hook={project.hook}
            graph={active.graph}
            cards={active.cards}
            characters={active.characters}
            stale={stale}
            onBack={() => setStep('characters')}
          />
        )}

        {/* Download 단계인데 아직 characters 미확정인 경우 */}
        {step === 'download' && (!active.characters || !active.cards || !active.graph) && (
          <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-6 text-center text-neutral-400">
            Characters 확정이 필요합니다.
            <button onClick={() => setStep('characters')}
              className="ml-2 px-3 py-1 bg-neutral-800 hover:bg-neutral-700 text-amber-200 rounded text-sm">
              Characters 로
            </button>
          </section>
        )}
      </main>
    </div>
  )
}
