import type { Hook } from '@/lib/types'
import { createProject, listProjects } from '@/lib/projectStore'

// GET /api/projects — 프로젝트 메타 목록
export async function GET() {
  return Response.json({ projects: listProjects() })
}

// POST /api/projects — 새 프로젝트 생성 (Hook 입력으로 시작)
export async function POST(req: Request) {
  try {
    const { hook } = (await req.json()) as {
      hook: Omit<Hook, 'id' | 'hash' | 'createdAt'>
    }
    if (!hook?.prose || !hook?.setting || !hook?.playerCount) {
      return Response.json({ error: 'hook 필수 필드 누락 (prose/setting/playerCount)' }, { status: 400 })
    }
    const project = createProject(hook)
    return Response.json({ id: project.id, project })
  } catch (err) {
    console.error('projects POST error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}
