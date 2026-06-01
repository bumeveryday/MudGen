import fs from 'fs'
import path from 'path'
import {
  Hook,
  Graph,
  Cards,
  Characters,
  ScenarioProject,
  ProjectMeta,
  HISTORY_LIMIT,
  Atom,
} from './types'
import { computeHash, genId } from './hash'

// ─── 레거시 layer 마이그레이션 ────────────────────────────────
// 2026-04-26 이전: layer = 'entry' | 'mid' | 'core'
// 이후: layer = '표층' | '중층' | '비밀' | '트릭'
// 매핑: entry→표층, mid→중층, core→트릭 (사용자 지정).
// 멱등 — 이미 한국어면 통과. hash 는 유지 (논리 동일).
type LegacyAtomLayer = 'entry' | 'mid' | 'core'
const LEGACY_LAYER_MAP: Record<LegacyAtomLayer, Atom['layer']> = {
  entry: '표층',
  mid: '중층',
  core: '트릭',
}

function migrateProjectLayers(project: ScenarioProject): boolean {
  let changed = false
  for (const graph of project.graphHistory) {
    for (const atom of graph.atoms) {
      if (atom.layer in LEGACY_LAYER_MAP) {
        atom.layer = LEGACY_LAYER_MAP[atom.layer as unknown as LegacyAtomLayer]
        changed = true
      }
    }
  }
  return changed
}

// ─── 레거시 hook 메모 → graph 이전 (2026-04-26) ───────────────
// 이전: trickSketch/keyRelations 가 Hook 에 있었음.
// 이후: Graph 가 SoT — 두 필드는 Graph 의 작가 통합 메모.
// 활성 graph 가 있으면 거기에 이식. hash 는 HASH_EXCLUDE 덕분에 graph 측 영향 없음.
// hook 측은 필드 제거로 hash 가 변하므로, 일치하는 graph.hookHash 도 같이 갱신해
// 마이그레이션이 stale 를 유발하지 않게 한다.
function migrateHookMemoToGraph(project: ScenarioProject): boolean {
  const hookAny = project.hook as Hook & { trickSketch?: unknown; keyRelations?: unknown }
  const hadTrick = typeof hookAny.trickSketch === 'string' && hookAny.trickSketch.length > 0
  const hadRelations = typeof hookAny.keyRelations === 'string' && hookAny.keyRelations.length > 0
  if (!hadTrick && !hadRelations && !('trickSketch' in hookAny) && !('keyRelations' in hookAny)) {
    return false
  }

  const trickSketch = hadTrick ? (hookAny.trickSketch as string) : undefined
  const keyRelations = hadRelations ? (hookAny.keyRelations as string) : undefined

  const oldHash = project.hook.hash

  // 메모는 *해당 hook 상태에서 만들어진 모든 graph* 에 이식.
  // 과거 graph 를 다시 active 로 되돌릴 때도 메모가 따라가야 함.
  for (const g of project.graphHistory) {
    if (g.hookHash !== oldHash) continue
    if (trickSketch && !g.trickSketch) g.trickSketch = trickSketch
    if (keyRelations && !g.keyRelations) g.keyRelations = keyRelations
  }

  delete hookAny.trickSketch
  delete hookAny.keyRelations

  project.hook.hash = computeHash(project.hook)
  if (project.hook.hash !== oldHash) {
    for (const g of project.graphHistory) {
      if (g.hookHash === oldHash) g.hookHash = project.hook.hash
    }
  }
  return true
}

// ─────────────────────────────────────────────────────────────
// v2 프로젝트 스토어 (파일 기반 JSON)
// 경로: data/projects-v2/{id}.json
// v1 스토어 (app/api/projects/route.ts) 와 병존. v2 완성 후 v1 삭제 예정.
// ─────────────────────────────────────────────────────────────

const PROJECTS_DIR_V2 = path.join(process.cwd(), 'data', 'projects-v2')

function ensureDir() {
  fs.mkdirSync(PROJECTS_DIR_V2, { recursive: true })
}

function filePath(id: string) {
  return path.join(PROJECTS_DIR_V2, `${id}.json`)
}

function writeProject(project: ScenarioProject) {
  ensureDir()
  fs.writeFileSync(filePath(project.id), JSON.stringify(project, null, 2), 'utf-8')
}

// history 5개 상한을 넘으면 가장 오래된 것부터 drop.
// active 포인터가 drop 대상을 가리키고 있으면 drop 안 함 (안전장치).
function trimHistory<T extends { id: string }>(history: T[], activeId: string | null): T[] {
  if (history.length <= HISTORY_LIMIT) return history
  if (activeId && history[0].id === activeId) return history
  return history.slice(history.length - HISTORY_LIMIT)
}

// ─── CRUD ─────────────────────────────────────────────────────

export function readProject(id: string): ScenarioProject | null {
  if (!fs.existsSync(filePath(id))) return null
  const project = JSON.parse(fs.readFileSync(filePath(id), 'utf-8')) as ScenarioProject
  let migrated = false
  if (migrateProjectLayers(project)) migrated = true
  if (migrateHookMemoToGraph(project)) migrated = true
  if (migrated) writeProject(project)
  return project
}

export function listProjects(): ProjectMeta[] {
  ensureDir()
  const files = fs.readdirSync(PROJECTS_DIR_V2).filter(f => f.endsWith('.json'))
  const metas: ProjectMeta[] = files
    .map(f => readProject(f.replace('.json', '')))
    .filter((p): p is ScenarioProject => p !== null)
    .map(p => ({
      id: p.id,
      title: p.title,
      updatedAt: p.updatedAt,
      graphCount: p.graphHistory.length,
      cardsCount: p.cardsHistory.length,
      charactersCount: p.charactersHistory.length,
    }))
  metas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return metas
}

export function createProject(hookInput: Omit<Hook, 'id' | 'hash' | 'createdAt'>): ScenarioProject {
  const now = new Date().toISOString()
  const hook: Hook = {
    id: genId('hook'),
    hash: '',
    createdAt: now,
    ...hookInput,
  }
  hook.hash = computeHash(hook)

  const project: ScenarioProject = {
    id: genId('proj'),
    title: `${hookInput.setting} (${new Date(now).toLocaleDateString()})`,
    createdAt: now,
    updatedAt: now,
    hook,
    graphHistory: [],
    cardsHistory: [],
    charactersHistory: [],
    activeGraphId: null,
    activeCardsId: null,
    activeCharactersId: null,
  }
  writeProject(project)
  return project
}

// ─── Hook 수정 (재생성 아님 — Hook 은 단일 인스턴스) ────────────

export function updateHook(id: string, hookInput: Omit<Hook, 'id' | 'hash' | 'createdAt'>): ScenarioProject | null {
  const project = readProject(id)
  if (!project) return null
  const hook: Hook = {
    id: project.hook.id,
    hash: '',
    createdAt: project.hook.createdAt,
    ...hookInput,
  }
  hook.hash = computeHash(hook)
  project.hook = hook
  project.updatedAt = new Date().toISOString()
  writeProject(project)
  return project
}

// ─── 각 층 push + active 포인터 갱신 ──────────────────────────

export function pushGraph(
  id: string,
  draft: Omit<Graph, 'id' | 'hash' | 'createdAt' | 'hookHash'>,
): ScenarioProject | null {
  const project = readProject(id)
  if (!project) return null
  const now = new Date().toISOString()
  const graph: Graph = {
    id: genId('graph'),
    hash: '',
    hookHash: project.hook.hash,
    createdAt: now,
    ...draft,
  }
  graph.hash = computeHash(graph)
  project.graphHistory = trimHistory([...project.graphHistory, graph], project.activeGraphId)
  project.activeGraphId = graph.id
  project.updatedAt = now
  writeProject(project)
  return project
}

export function pushCards(
  id: string,
  draft: Omit<Cards, 'id' | 'hash' | 'createdAt' | 'graphHash'>,
): ScenarioProject | null {
  const project = readProject(id)
  if (!project) return null
  const activeGraph = project.graphHistory.find(g => g.id === project.activeGraphId)
  if (!activeGraph) return null
  const now = new Date().toISOString()
  const cards: Cards = {
    id: genId('cards'),
    hash: '',
    graphHash: activeGraph.hash,
    createdAt: now,
    ...draft,
  }
  cards.hash = computeHash(cards)
  project.cardsHistory = trimHistory([...project.cardsHistory, cards], project.activeCardsId)
  project.activeCardsId = cards.id
  project.updatedAt = now
  writeProject(project)
  return project
}

export function pushCharacters(
  id: string,
  draft: Omit<Characters, 'id' | 'hash' | 'createdAt' | 'cardsHash'>,
): ScenarioProject | null {
  const project = readProject(id)
  if (!project) return null
  const activeCards = project.cardsHistory.find(c => c.id === project.activeCardsId)
  if (!activeCards) return null
  const now = new Date().toISOString()
  const characters: Characters = {
    id: genId('chars'),
    hash: '',
    cardsHash: activeCards.hash,
    createdAt: now,
    ...draft,
  }
  characters.hash = computeHash(characters)
  project.charactersHistory = trimHistory(
    [...project.charactersHistory, characters],
    project.activeCharactersId,
  )
  project.activeCharactersId = characters.id
  project.updatedAt = now
  writeProject(project)
  return project
}

// ─── 스마트 저장 — 변경된 층만 push ──────────────────────────
// 사용자가 "현재 상태 저장" 버튼을 눌렀을 때, 각 층의 draft hash 가
// active 와 다르면 push, 같으면 skip. 같은 내용을 반복 저장해 history 가
// 낭비되는 것을 막는다.

export interface SaveSnapshotInput {
  graph?: Omit<Graph, 'id' | 'hash' | 'createdAt' | 'hookHash'>
  cards?: Omit<Cards, 'id' | 'hash' | 'createdAt' | 'graphHash'>
  characters?: Omit<Characters, 'id' | 'hash' | 'createdAt' | 'cardsHash'>
}

export interface SaveSnapshotResult {
  pushed: { graph: boolean; cards: boolean; characters: boolean }
  project: ScenarioProject
}

export function saveSnapshot(id: string, input: SaveSnapshotInput): SaveSnapshotResult | null {
  const initial = readProject(id)
  if (!initial) return null

  const pushed = { graph: false, cards: false, characters: false }
  let project: ScenarioProject = initial

  if (input.graph) {
    const draftHash = computeHash({ ...input.graph, hookHash: project.hook.hash })
    const activeGraph = project.graphHistory.find(g => g.id === project.activeGraphId)
    if (!activeGraph || activeGraph.hash !== draftHash) {
      const updated = pushGraph(id, input.graph)
      if (updated) { project = updated; pushed.graph = true }
    }
  }

  if (input.cards) {
    const activeGraph = project.graphHistory.find(g => g.id === project.activeGraphId)
    if (activeGraph) {
      const draftHash = computeHash({ ...input.cards, graphHash: activeGraph.hash })
      const activeCards = project.cardsHistory.find(c => c.id === project.activeCardsId)
      if (!activeCards || activeCards.hash !== draftHash) {
        const updated = pushCards(id, input.cards)
        if (updated) { project = updated; pushed.cards = true }
      }
    }
  }

  if (input.characters) {
    const activeCards = project.cardsHistory.find(c => c.id === project.activeCardsId)
    if (activeCards) {
      const draftHash = computeHash({ ...input.characters, cardsHash: activeCards.hash })
      const activeCharacters = project.charactersHistory.find(
        c => c.id === project.activeCharactersId,
      )
      if (!activeCharacters || activeCharacters.hash !== draftHash) {
        const updated = pushCharacters(id, input.characters)
        if (updated) { project = updated; pushed.characters = true }
      }
    }
  }

  return { pushed, project }
}

// ─── active 포인터 직접 조작 (이력에서 복원) ──────────────────

export type Layer = 'graph' | 'cards' | 'characters'

export function setActive(id: string, layer: Layer, versionId: string): ScenarioProject | null {
  const project = readProject(id)
  if (!project) return null
  const history =
    layer === 'graph' ? project.graphHistory :
    layer === 'cards' ? project.cardsHistory :
    project.charactersHistory
  if (!history.some(v => v.id === versionId)) return null
  if (layer === 'graph') project.activeGraphId = versionId
  else if (layer === 'cards') project.activeCardsId = versionId
  else project.activeCharactersId = versionId
  project.updatedAt = new Date().toISOString()
  writeProject(project)
  return project
}

// ─── 버전 메모 (작가용 식별 라벨) ─────────────────────────────
// note 는 hash 에서 제외되므로 (lib/hash.ts HASH_EXCLUDE) 하위 층 stale 시키지 않음.

export function updateVersionNote(
  id: string,
  layer: Layer,
  versionId: string,
  note: string,
): ScenarioProject | null {
  const project = readProject(id)
  if (!project) return null
  const history =
    layer === 'graph' ? project.graphHistory :
    layer === 'cards' ? project.cardsHistory :
    project.charactersHistory
  const target = history.find(v => v.id === versionId)
  if (!target) return null
  const trimmed = note.trim()
  if (trimmed) target.note = trimmed
  else delete (target as { note?: string }).note
  project.updatedAt = new Date().toISOString()
  writeProject(project)
  return project
}

// ─── stale 판정 ──────────────────────────────────────────────

export interface StaleFlags {
  graph: boolean                   // hook 변경으로 graph 가 낡음
  cards: boolean                   // graph 변경으로 cards 가 낡음
  characters: boolean              // cards 변경으로 characters 가 낡음
}

export function computeStale(project: ScenarioProject): StaleFlags {
  const activeGraph = project.graphHistory.find(g => g.id === project.activeGraphId) ?? null
  const activeCards = project.cardsHistory.find(c => c.id === project.activeCardsId) ?? null
  const activeCharacters = project.charactersHistory.find(
    c => c.id === project.activeCharactersId,
  ) ?? null

  return {
    graph: activeGraph !== null && activeGraph.hookHash !== project.hook.hash,
    cards:
      activeCards !== null &&
      activeGraph !== null &&
      activeCards.graphHash !== activeGraph.hash,
    characters:
      activeCharacters !== null &&
      activeCards !== null &&
      activeCharacters.cardsHash !== activeCards.hash,
  }
}

// ─── active 객체 조회 헬퍼 ───────────────────────────────────

export function getActive(project: ScenarioProject): {
  graph: Graph | null
  cards: Cards | null
  characters: Characters | null
} {
  return {
    graph: project.graphHistory.find(g => g.id === project.activeGraphId) ?? null,
    cards: project.cardsHistory.find(c => c.id === project.activeCardsId) ?? null,
    characters:
      project.charactersHistory.find(c => c.id === project.activeCharactersId) ?? null,
  }
}
