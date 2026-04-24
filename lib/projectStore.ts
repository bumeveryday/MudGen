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
} from './types'
import { computeHash, genId } from './hash'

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
  return JSON.parse(fs.readFileSync(filePath(id), 'utf-8')) as ScenarioProject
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
