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
  Inference,
  MurdererArcStep,
  PastEvent,
  PartialWitness,
  CardSkeletonEntry,
} from '@/lib/types'
import type { StaleFlags } from '@/lib/projectStore'
import { readOpenRouterStream } from '@/lib/streaming'
import { parseJSON } from '@/lib/utils'

import { StepTabs, type StepState } from '@/components/v2/StepTabs'
import { HookInput, type HookFormValues } from '@/components/v2/HookInput'
import { GraphReview, type GraphDraft } from '@/components/v2/GraphReview'
import { CardsReview, type CardsDraft } from '@/components/v2/CardsReview'
import { CardsSkeletonReview, type CardsSkeletonDraft } from '@/components/v2/CardsSkeletonReview'
import { CharactersReview, type CharactersDraft } from '@/components/v2/CharactersReview'
import { DownloadPanel } from '@/components/v2/DownloadPanel'
import { PromptPanel } from '@/components/v2/PromptPanel'
import { ProjectLibrary } from '@/components/v2/ProjectLibrary'
import { ProjectChat } from '@/components/v2/ProjectChat'

interface ProjectResponse {
  project: ScenarioProject
  active: { graph: Graph | null; cards: Cards | null; characters: Characters | null }
  stale: StaleFlags
}

function randomId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

// AtomLayer 한국어 4값 + 레거시 영어값(entry/mid/core) 정규화.
// 레거시 매핑: entry→표층, mid→중층, core→트릭 (트릭/비밀 중 트릭으로 흡수).
function normalizeAtomLayer(raw: unknown): Atom['layer'] | undefined {
  if (raw === '표층' || raw === '중층' || raw === '비밀' || raw === '트릭') return raw
  if (raw === 'entry') return '표층'
  if (raw === 'mid') return '중층'
  if (raw === 'core') return '트릭'
  return undefined
}

function graphToDraft(g: Graph): GraphDraft {
  return {
    atoms: g.atoms,
    inferences: g.inferences ?? [],
    playerNames: g.playerNames,
    victim: g.victim,
    npcs: g.npcs,
    murderer: g.murderer,
    synopsis: g.synopsis,
    containment: g.containment,
    murdererArc: g.murdererArc ?? [],
    pastEvents: g.pastEvents ?? [],
    trickSketch: g.trickSketch,
    keyRelations: g.keyRelations,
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
    const layer = normalizeAtomLayer(ra.layer) ?? '중층'
    const atom: Atom = {
      id: (ra.id as string) || randomId('atom'),
      kind: (ra.kind as Atom['kind']) ?? 'truth',
      status: (ra.status as Atom['status']) ?? 'fact',
      owner: ra.owner as string | undefined,
      slotLabel: (ra.slotLabel as string) ?? '',
      fact: ra.fact as string | undefined,
      origin: (ra.origin as Atom['origin']) ?? 'llm-suggested',
      layer,
    }
    return atom
  })

  // murdererArc — atomIds 가 LLM 출력 시점엔 slotLabel 문자열. 실제 atom.id 로 매핑.
  const slotLabelToId = new Map(atoms.map(a => [a.slotLabel, a.id]))
  const arcRaw = (r.murdererArc as unknown[]) ?? []
  const murdererArc: MurdererArcStep[] = arcRaw.map((s, i) => {
    const rs = s as Record<string, unknown>
    const idsRaw = Array.isArray(rs.atomIds) ? (rs.atomIds as unknown[]) : []
    const mapped = idsRaw
      .map(x => String(x ?? ''))
      .filter(Boolean)
      .map(s2 => slotLabelToId.get(s2) ?? s2) // 매핑 실패 시 원문 보존 (디버깅용)
    return {
      stage: typeof rs.stage === 'number' ? rs.stage : i + 1,
      kind: (rs.kind as MurdererArcStep['kind']) ?? 'belief',
      description: (rs.description as string) ?? '',
      atomIds: mapped,
    }
  })

  // pastEvents — id 보존. partialWitnesses 정규화.
  const peRaw = (r.pastEvents as unknown[]) ?? []
  const pastEvents: PastEvent[] = peRaw.map((e, i) => {
    const re = e as Record<string, unknown>
    const witRaw = Array.isArray(re.partialWitnesses) ? (re.partialWitnesses as unknown[]) : []
    const witnesses: PartialWitness[] = witRaw.map(w => {
      const rw = w as Record<string, unknown>
      return {
        name: (rw.name as string) ?? '',
        knows: (rw.knows as string) ?? '',
        asMisreading: rw.asMisreading === true ? true : undefined,
      }
    })
    return {
      id: (re.id as string) || `past-${i + 1}`,
      when: (re.when as string) ?? '',
      where: (re.where as string) ?? '',
      summary: (re.summary as string) ?? '',
      traces: Array.isArray(re.traces) ? (re.traces as string[]) : [],
      partialWitnesses: witnesses,
      arcStage: typeof re.arcStage === 'number' ? re.arcStage : 1,
    }
  })

  // inferences — 1차 증분: 보통 비어 옴(작가 수작업). 있으면 slotLabel→id 매핑 + 기본값.
  const infRaw = Array.isArray(r.inferences) ? (r.inferences as unknown[]) : []
  const mapToId = (v: unknown) => { const s = String(v ?? ''); return slotLabelToId.get(s) ?? s }
  const inferences: Inference[] = infRaw.map(x => {
    const ri = x as Record<string, unknown>
    return {
      id: (ri.id as string) || randomId('inf'),
      conclusion: mapToId(ri.conclusion),
      inputs: (Array.isArray(ri.inputs) ? (ri.inputs as unknown[]) : []).map(mapToId).filter(Boolean),
      gate: ri.gate === 'or' ? 'or' : 'and',
      basis: (ri.basis as string) ?? '',
    }
  })

  return {
    atoms,
    inferences,
    playerNames: (r.playerNames as string[]) ?? [],
    victim: (r.victim as GraphDraft['victim']) ?? { name: '', job: '', description: '' },
    npcs: (r.npcs as GraphDraft['npcs']) ?? [],
    murderer: (r.murderer as string) ?? '',
    synopsis: (r.synopsis as string) ?? '',
    containment: (r.containment as string) ?? '',
    murdererArc,
    pastEvents,
  }
}

function normalizeSkeletonDraft(raw: unknown): CardsSkeletonDraft | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const entriesRaw = r.entries
  if (!Array.isArray(entriesRaw)) return null
  const entries: CardSkeletonEntry[] = entriesRaw.map((e, i) => {
    const re = e as Record<string, unknown>
    const layerHint = normalizeAtomLayer(re.layerHint)
    const sourceRaw = re.source
    const source: 'present' | 'past' = sourceRaw === 'past' ? 'past' : 'present'
    return {
      id: (re.id as string) || `ent_${Date.now().toString(36)}_${i}`,
      atomIds: Array.isArray(re.atomIds) ? (re.atomIds as string[]).filter(Boolean) : [],
      topic: (re.topic as string) ?? '',
      anchor: (re.anchor as string) ?? '',
      layerHint,
      source,
      pastEventId: (re.pastEventId as string | undefined) ?? undefined,
    }
  })
  return { entries }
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
  const [skeletonDraft, setSkeletonDraft] = useState<CardsSkeletonDraft | null>(null)
  const [cardsDraft, setCardsDraft] = useState<CardsDraft | null>(null)
  const [charsDraft, setCharsDraft] = useState<CharactersDraft | null>(null)

  const [cardsAudit, setCardsAudit] = useState<AuditReport | null>(null)
  const [charsAudit, setCharsAudit] = useState<AuditReport | null>(null)

  const [libraryOpen, setLibraryOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [streamingText, setStreamingText] = useState<string>('')
  const [streamingLabel, setStreamingLabel] = useState<string>('')
  const [currentPrompt, setCurrentPrompt] = useState<string | null>(null)
  const [currentPromptLabel, setCurrentPromptLabel] = useState<string>('')
  const [graphPromptDraft, setGraphPromptDraft] = useState<string | null>(null)
  const [patching, setPatching] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saveToast, setSaveToast] = useState<string | null>(null)

  const abortRef = useRef<AbortController | null>(null)
  const skeletonRestoredFor = useRef<string | null>(null)

  const skeletonStorageKey = useCallback((id: string) => `mm-skeleton:${id}`, [])

  // skeletonDraft 자동 저장 (서버에 저장되지 않는 임시 층).
  useEffect(() => {
    if (!projectId) return
    if (skeletonRestoredFor.current !== projectId) return
    try {
      if (skeletonDraft) {
        localStorage.setItem(skeletonStorageKey(projectId), JSON.stringify(skeletonDraft))
      } else {
        localStorage.removeItem(skeletonStorageKey(projectId))
      }
    } catch { /* quota / 비활성 모드 */ }
  }, [projectId, skeletonDraft, skeletonStorageKey])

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

  // graph step 진입 시 프롬프트 미리보기 로드 (한 번만).
  // hook 이 바뀌거나 새 프로젝트 시작 시 null 로 리셋되면 다시 로드됨.
  useEffect(() => {
    if (step !== 'graph') return
    if (!project) return
    if (graphPromptDraft !== null) return
    const ac = new AbortController()
    ;(async () => {
      try {
        const res = await fetch('/api/graph/draft/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            hook: project.hook,
            ...(graphDraft ? { priorDraft: graphDraft } : {}),
          }),
          signal: ac.signal,
        })
        if (!res.ok) return
        const { prompt } = (await res.json()) as { prompt: string }
        setGraphPromptDraft(prompt)
      } catch { /* 취소/네트워크 실패 시 조용히 무시 */ }
    })()
    return () => ac.abort()
  }, [step, project, graphPromptDraft])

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

      // skeleton 은 서버에 저장되지 않으므로 localStorage 에서 복원
      try {
        const raw = localStorage.getItem(skeletonStorageKey(id))
        if (raw) {
          const parsed = JSON.parse(raw) as CardsSkeletonDraft
          if (parsed && Array.isArray(parsed.entries)) setSkeletonDraft(parsed)
          else setSkeletonDraft(null)
        } else {
          setSkeletonDraft(null)
        }
      } catch { setSkeletonDraft(null) }
      skeletonRestoredFor.current = id

      if (data.active.characters) setCharsDraft({ sheets: data.active.characters.sheets })
      else setCharsDraft({ sheets: [] })

      if (opts.initial && !opts.preserveStep) {
        const s: GenerationStepV2 =
          data.active.characters ? 'download' :
          data.active.cards ? 'characters' :
          data.active.graph ? 'cardsSkeleton' :
          'graph'
        setStep(s)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }, [skeletonStorageKey])

  // ─── 수동 저장 (현재 상태 스냅샷) ──────────────────────────────

  async function saveCurrent() {
    if (!projectId) {
      setError('프로젝트가 아직 생성되지 않았습니다 (Hook 먼저 제출).')
      return
    }
    setBusy(true); setError(null)
    try {
      const snapshot: {
        graph?: GraphDraft
        cards?: { cards: Card[] }
        characters?: { sheets: CharacterSheet[] }
      } = {}
      if (graphDraft) snapshot.graph = graphDraft
      if (cardsDraft) snapshot.cards = { cards: cardsDraft.cards }
      if (charsDraft && charsDraft.sheets.length > 0) snapshot.characters = { sheets: charsDraft.sheets }

      const res = await fetch(`/api/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'save_snapshot', snapshot }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? '저장 실패')
      }
      const data = (await res.json()) as { pushed: { graph: boolean; cards: boolean; characters: boolean } }
      await loadProject(projectId, { preserveStep: true })

      const parts: string[] = []
      if (data.pushed.graph) parts.push('Graph')
      if (data.pushed.cards) parts.push('Cards')
      if (data.pushed.characters) parts.push('Characters')
      if (skeletonDraft) parts.push('Skeleton(local)')

      const msg = parts.length === 0
        ? '저장됨 (변경 없음)'
        : `저장됨: ${parts.join(' · ')}`
      setSaveToast(`${msg} · ${new Date().toLocaleTimeString()}`)
      setTimeout(() => setSaveToast(null), 3000)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // ─── Hook ──────────────────────────────────────────────────────

  async function submitHook(v: HookFormValues) {
    setBusy(true); setError(null)
    // hook 이 바뀌면 preview 프롬프트 무효 → null 로 리셋해 effect 가 재fetch 하도록
    setGraphPromptDraft(null)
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
    setCurrentPrompt(null); setCurrentPromptLabel('Graph 초안')
    const ac = new AbortController(); abortRef.current = ac
    try {
      const overrideClean = graphPromptDraft?.trim() ?? ''
      const res = await fetch('/api/graph/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hook: project.hook,
          ...(overrideClean ? { promptOverride: overrideClean } : {}),
          ...(graphDraft ? { priorDraft: graphDraft } : {}),
        }),
        signal: ac.signal,
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? `graph draft 생성 실패`)
      }
      const onPromptSync = (p: string) => {
        setCurrentPrompt(p)
        setGraphPromptDraft(p)
      }
      const full = await readOpenRouterStream(res, setStreamingText, ac.signal, onPromptSync)
      console.log('[graph] raw response len:', full.length, 'tail200:', full.slice(-200))
      const parsed = parseJSON<unknown>(full)
      if (parsed === null) {
        console.error('[graph] parseJSON returned null. full text:\n', full)
        throw new Error(`Graph JSON 파싱 실패 (응답 ${full.length}자, 콘솔 확인)`)
      }
      const draft = normalizeGraphDraft(parsed)
      if (!draft) {
        console.error('[graph] normalize failed. parsed object:', parsed)
        throw new Error('Graph 정규화 실패 — atoms 누락? (콘솔 확인)')
      }
      // 작가 메모 (trickSketch/keyRelations) 는 LLM 응답에 없음 — priorDraft 에서 보존.
      setGraphDraft(prev => ({
        ...draft,
        trickSketch: prev?.trickSketch ?? draft.trickSketch,
        keyRelations: prev?.keyRelations ?? draft.keyRelations,
      }))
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
      // Graph 가 바뀌면 skeleton/cards/characters 는 stale 되므로 drafts 도 초기화
      setSkeletonDraft(null); setCardsDraft(null); setCharsDraft({ sheets: [] })
      setCardsAudit(null); setCharsAudit(null)
      setStep('cardsSkeleton')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  // ─── Cards Skeleton (Pass 1) ──────────────────────────────────

  async function generateSkeleton() {
    if (!project || !active.graph) { setError('활성 Graph 없음'); return }
    setBusy(true); setError(null); setStreamingText(''); setStreamingLabel('Cards Skeleton 생성 중…')
    setCurrentPrompt(null); setCurrentPromptLabel('Cards Skeleton 생성')
    const ac = new AbortController(); abortRef.current = ac
    try {
      const res = await fetch('/api/cards/skeleton', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hook: project.hook, graph: active.graph }),
        signal: ac.signal,
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? `skeleton 생성 실패`)
      }
      const full = await readOpenRouterStream(res, setStreamingText, ac.signal, setCurrentPrompt)
      console.log('[skeleton] raw response len:', full.length, 'tail200:', full.slice(-200))
      const parsed = parseJSON<unknown>(full)
      if (parsed === null) {
        console.error('[skeleton] parseJSON returned null. full text:\n', full)
        throw new Error(`Skeleton JSON 파싱 실패 (응답 ${full.length}자, 콘솔 확인)`)
      }
      const draft = normalizeSkeletonDraft(parsed)
      if (!draft) {
        console.error('[skeleton] normalize failed. parsed object:', parsed)
        throw new Error('Skeleton 정규화 실패 — entries 누락? (콘솔 확인)')
      }
      setSkeletonDraft(draft)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message)
    } finally {
      setBusy(false); setStreamingText(''); setStreamingLabel('')
    }
  }

  function confirmSkeleton() {
    if (!skeletonDraft) return
    setStep('cards')
    setCardsDraft(null)
    setCardsAudit(null)
  }

  // ─── Cards (Pass 2 — surface) ─────────────────────────────────

  async function generateCards() {
    if (!project || !active.graph) { setError('활성 Graph 없음'); return }
    if (!skeletonDraft || skeletonDraft.entries.length === 0) {
      setError('Skeleton 이 없습니다 — 먼저 Skeleton 단계를 거치세요.')
      return
    }
    setBusy(true); setError(null); setStreamingText(''); setStreamingLabel('Cards 생성 중…')
    setCurrentPrompt(null); setCurrentPromptLabel('Cards 생성')
    const ac = new AbortController(); abortRef.current = ac
    try {
      const res = await fetch('/api/cards/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hook: project.hook,
          graph: active.graph,
          entries: skeletonDraft.entries,
        }),
        signal: ac.signal,
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        throw new Error(j.error ?? `cards 생성 실패`)
      }
      const full = await readOpenRouterStream(res, setStreamingText, ac.signal, setCurrentPrompt)
      console.log('[cards] raw response len:', full.length, 'tail200:', full.slice(-200))
      const parsed = parseJSON<unknown>(full)
      if (parsed === null) {
        console.error('[cards] parseJSON returned null. full text:\n', full)
        throw new Error(`Cards JSON 파싱 실패 (응답 ${full.length}자, 콘솔 확인)`)
      }
      const draft = normalizeCardsDraft(parsed)
      if (!draft) {
        console.error('[cards] normalize failed. parsed object:', parsed)
        throw new Error('Cards 정규화 실패 (콘솔 확인)')
      }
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
    setCurrentPrompt(null); setCurrentPromptLabel(`${name} 시트 생성`)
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
      const full = await readOpenRouterStream(res, setStreamingText, ac.signal, setCurrentPrompt)
      console.log(`[char:${name}] raw response len:`, full.length, 'tail200:', full.slice(-200))
      const parsed = parseJSON<unknown>(full)
      if (parsed === null) {
        console.error(`[char:${name}] parseJSON returned null. full text:\n`, full)
        throw new Error(`${name} CharacterSheet 파싱 실패 (응답 ${full.length}자, 콘솔 확인)`)
      }
      const sheet = normalizeSheet(parsed)
      if (!sheet) {
        console.error(`[char:${name}] normalize failed. parsed:`, parsed)
        throw new Error(`${name} 정규화 실패 (콘솔 확인)`)
      }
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
    setCurrentPrompt(null); setCurrentPromptLabel(`${name} 패치`)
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
      const full = await readOpenRouterStream(res, setStreamingText, ac.signal, setCurrentPrompt)
      console.log(`[patch:${name}] raw response len:`, full.length, 'tail200:', full.slice(-200))
      const parsed = parseJSON<unknown>(full)
      if (parsed === null) {
        console.error(`[patch:${name}] parseJSON returned null. full text:\n`, full)
        throw new Error(`${name} 패치 응답 파싱 실패 (응답 ${full.length}자, 콘솔 확인)`)
      }
      const sheet = normalizeSheet(parsed)
      if (!sheet) {
        console.error(`[patch:${name}] normalize failed. parsed:`, parsed)
        throw new Error(`${name} 패치 정규화 실패 (콘솔 확인)`)
      }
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
    setGraphDraft(null); setSkeletonDraft(null); setCardsDraft(null); setCharsDraft(null)
    setCardsAudit(null); setCharsAudit(null)
    setStep('hook'); setError(null)
    setCurrentPrompt(null); setCurrentPromptLabel('')
    setGraphPromptDraft(null)
    skeletonRestoredFor.current = null
  }

  const stepState: StepState = {
    step,
    staleGraph: stale.graph,
    staleCardsSkeleton: stale.graph || stale.cards,
    staleCards: stale.cards,
    staleCharacters: stale.characters,
    hasGraph: active.graph !== null,
    hasCardsSkeleton: skeletonDraft !== null,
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
            <button onClick={saveCurrent} disabled={busy || !projectId}
              className="text-xs px-2 py-1 bg-emerald-900/60 text-emerald-100 rounded hover:bg-emerald-800/70 disabled:opacity-40"
              title="현재 작업 중인 모든 layer 의 draft 를 저장 (변경된 것만)">
              💾 저장
            </button>
            <button onClick={() => setLibraryOpen(true)} disabled={busy}
              className="text-xs px-2 py-1 bg-neutral-800 text-amber-200 rounded hover:bg-neutral-700 disabled:opacity-50">
              📂 라이브러리
            </button>
            <button onClick={() => setChatOpen(true)}
              className="text-xs px-2 py-1 bg-neutral-800 text-amber-200 rounded hover:bg-neutral-700"
              title="로컬 Gemma 와 브레인스토밍">
              💬 브레인스토밍
            </button>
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

        {saveToast && (
          <div className="mb-4 bg-emerald-900/40 border border-emerald-700 rounded p-2 text-emerald-100 text-xs flex justify-between items-center">
            <span>✓ {saveToast}</span>
            <button onClick={() => setSaveToast(null)} className="ml-2 text-emerald-300 hover:text-emerald-100">✕</button>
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

        {currentPrompt && step !== 'graph' && (
          <div className="mb-4">
            <PromptPanel prompt={currentPrompt} label={currentPromptLabel} />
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
              } : undefined}
              onSubmit={submitHook}
              busy={busy}
            />
          </section>
        )}

        {/* Graph step */}
        {step === 'graph' && project && (
          <>
            {graphPromptDraft !== null && (
              <div className="mb-4">
                <PromptPanel
                  prompt={graphPromptDraft}
                  value={graphPromptDraft}
                  onChange={setGraphPromptDraft}
                  label="Graph 초안"
                />
              </div>
            )}
            {graphDraft === null ? (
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
            )}
          </>
        )}

        {/* Cards Skeleton step (Pass 1) */}
        {step === 'cardsSkeleton' && project && active.graph && (
          skeletonDraft === null ? (
            <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-6 text-center">
              <p className="text-neutral-300 mb-4">단서 후보 목록(Skeleton)이 없습니다.</p>
              <p className="text-xs text-neutral-500 mb-4">
                LLM 이 atom 별로 단서 후보를 *과잉 생성* 하면, 다음 단계에서 본문이 작성됩니다.
                작가는 비슷한 후보를 직접 병합·삭제·재배치할 수 있습니다.
              </p>
              <button onClick={generateSkeleton} disabled={busy}
                className="px-4 py-2 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded font-serif disabled:opacity-50">
                {busy ? '생성 중…' : 'Skeleton 생성'}
              </button>
            </section>
          ) : (
            <CardsSkeletonReview
              atoms={active.graph.atoms}
              pastEvents={active.graph.pastEvents ?? []}
              draft={skeletonDraft}
              onChange={setSkeletonDraft}
              onRegenerate={generateSkeleton}
              onConfirm={confirmSkeleton}
              busy={busy}
            />
          )
        )}

        {/* Cards step */}
        {step === 'cards' && project && active.graph && (
          cardsDraft === null ? (
            <section className="bg-neutral-900/60 border border-amber-900/30 rounded p-6 text-center">
              <p className="text-neutral-300 mb-4">Cards 초안이 없습니다.</p>
              {skeletonDraft === null ? (
                <>
                  <p className="text-xs text-neutral-500 mb-4">
                    Skeleton(단서 후보 목록)이 필요합니다. Skeleton 단계로 이동해 생성하세요.
                  </p>
                  <button onClick={() => setStep('cardsSkeleton')} disabled={busy}
                    className="px-4 py-2 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded font-serif disabled:opacity-50">
                    Skeleton 단계로
                  </button>
                </>
              ) : (
                <>
                  <p className="text-xs text-neutral-500 mb-4">
                    Skeleton {skeletonDraft.entries.length} entries → 카드 본문을 펼칩니다.
                  </p>
                  <button onClick={generateCards} disabled={busy}
                    className="px-4 py-2 bg-amber-700 hover:bg-amber-600 text-amber-50 rounded font-serif disabled:opacity-50">
                    {busy ? '생성 중…' : 'Cards 본문 생성'}
                  </button>
                </>
              )}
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

      {libraryOpen && (
        <ProjectLibrary
          initialSelectedId={projectId}
          onClose={() => setLibraryOpen(false)}
          onPick={async id => {
            setLibraryOpen(false)
            setProjectId(id)
            window.history.replaceState(null, '', `?id=${id}`)
            await loadProject(id, { initial: true })
          }}
        />
      )}

      <ProjectChat
        projectId={projectId}
        open={chatOpen}
        onClose={() => setChatOpen(false)}
      />
    </div>
  )
}
