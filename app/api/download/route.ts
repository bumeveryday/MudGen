import JSZip from 'jszip'
import type { Hook, Graph, Card, CharacterSheet } from '@/lib/types'
import {
  withBOM,
  generateSynopsisFile,
  generateGMFile,
  generateCardsFile,
  generateCharacterFile,
  generateRulebookFile,
  generateHookFile,
} from '@/lib/fileGenerator'

export async function POST(req: Request) {
  try {
    const { hook, graph, cards, characters } = (await req.json()) as {
      hook: Hook
      graph: Graph
      cards: Card[]
      characters: CharacterSheet[]
    }
    if (!hook || !graph || !cards || !characters) {
      return Response.json({ error: '필수 데이터 누락 (hook/graph/cards/characters)' }, { status: 400 })
    }

    const zip = new JSZip()

    zip.file('시놉시스.txt', withBOM(generateSynopsisFile(graph)))
    zip.file('GM_진상.txt', withBOM(generateGMFile(graph, cards)))
    zip.file('카드_전체목록.txt', withBOM(generateCardsFile(cards)))
    for (const c of characters) {
      zip.file(`캐릭터_${c.name}.txt`, withBOM(generateCharacterFile(c)))
    }
    zip.file('게임설명서.txt', withBOM(generateRulebookFile(hook, cards)))
    zip.file('초기설정.txt', withBOM(generateHookFile(hook)))

    const buf = await zip.generateAsync({ type: 'arraybuffer' })
    const filename = encodeURIComponent(`머더미스터리_${graph.victim.name}.zip`)
    return new Response(buf, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename*=UTF-8''${filename}`,
      },
    })
  } catch (err) {
    console.error('download route error:', err)
    return Response.json({ error: (err as Error).message }, { status: 500 })
  }
}
