#!/usr/bin/env node
/**
 * 팀 병렬 런너 — scout + gemini 동시 실행
 *
 * 사용법:
 *   node .agent/team.mjs "공통 작업 설명"
 *   node .agent/team.mjs < task.txt
 *
 *   # 각자 다른 task를 주려면:
 *   node .agent/team.mjs --scout "구현해줘" --gemini "이 코드 리뷰해줘"
 *
 * 환경변수: OPENROUTER_API_KEY, GEMINI_API_KEY (.env.local)
 */

import { readFileSync, existsSync } from 'fs'
import { createInterface } from 'readline'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

const OPENROUTER_MODEL = 'google/gemini-2.5-flash'
const GEMINI_MODEL = 'gemini-2.5-flash-lite'
const GEMINI_BASE = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`

// ── 공통 유틸 ─────────────────────────────────────────────────

function loadEnv() {
  const envPath = resolve(ROOT, '.env.local')
  if (!existsSync(envPath)) return
  const lines = readFileSync(envPath, 'utf-8').split('\n')
  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const idx = trimmed.indexOf('=')
    if (idx === -1) continue
    const key = trimmed.slice(0, idx).trim()
    const val = trimmed.slice(idx + 1).trim()
    if (!process.env[key]) process.env[key] = val
  }
}

function loadRules(filename) {
  const p = resolve(__dirname, 'rules', filename)
  if (!existsSync(p)) return ''
  return readFileSync(p, 'utf-8').replace(/^---[\s\S]*?---\n/, '').trim()
}

async function readStdin() {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin })
    const lines = []
    rl.on('line', l => lines.push(l))
    rl.on('close', () => resolve(lines.join('\n')))
  })
}

// ── args 파싱 ─────────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2)
  const scoutIdx = args.indexOf('--scout')
  const geminiIdx = args.indexOf('--gemini')

  if (scoutIdx !== -1 && geminiIdx !== -1) {
    return {
      scoutTask: args[scoutIdx + 1] ?? '',
      geminiTask: args[geminiIdx + 1] ?? '',
    }
  }

  // 공통 task
  const shared = args.filter(a => !a.startsWith('--')).join(' ').trim()
  return { scoutTask: shared, geminiTask: shared, shared: true }
}

// ── scout 호출 (OpenRouter 스트리밍) ──────────────────────────

async function runScout(task, systemPrompt) {
  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) return '[OPENROUTER_API_KEY 없음]'

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost:3000',
      'X-Title': 'Murder Mystery - Scout',
    },
    body: JSON.stringify({
      model: OPENROUTER_MODEL,
      stream: true,
      max_tokens: 8000,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: task },
      ],
    }),
  })

  if (!res.ok) return `[Scout 오류 ${res.status}]`

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let output = ''
  let atLineStart = true

  process.stdout.write('\x1b[36m[scout]\x1b[0m ')
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    const chunk = decoder.decode(value, { stream: true })
    for (const line of chunk.split('\n')) {
      if (!line.startsWith('data: ') || line === 'data: [DONE]') continue
      try {
        const data = JSON.parse(line.slice(6))
        const text = data.choices?.[0]?.delta?.content
        if (text) {
          output += text
          // 줄바꿈 이후 레이블 재부착
          const rendered = text.replace(/\n/g, '\n\x1b[36m[scout]\x1b[0m ')
          process.stdout.write(rendered)
          atLineStart = text.endsWith('\n')
        }
      } catch { /* 무시 */ }
    }
  }
  if (!atLineStart) process.stdout.write('\n')
  return output
}

// ── gemini 호출 (단일 JSON 응답) ──────────────────────────────

async function runGemini(task, systemPrompt) {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return '[GEMINI_API_KEY 없음]'

  const res = await fetch(`${GEMINI_BASE}?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: task }] }],
      generationConfig: { maxOutputTokens: 8000 },
    }),
  })

  if (!res.ok) return `[Gemini 오류 ${res.status}]`

  const data = await res.json()
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '[응답 없음]'
}

// ── 메인 ──────────────────────────────────────────────────────

async function main() {
  loadEnv()

  const { scoutTask, geminiTask, shared } = parseArgs()

  let commonTask = ''
  if (!scoutTask && !process.stdin.isTTY) {
    commonTask = await readStdin()
  }

  const finalScout = scoutTask || commonTask
  const finalGemini = geminiTask || commonTask

  if (!finalScout && !finalGemini) {
    console.error('사용법: node .agent/team.mjs "공통 task"')
    console.error('       node .agent/team.mjs --scout "구현" --gemini "리뷰"')
    process.exit(1)
  }

  const scoutPrompt = loadRules('scout.md')
  const geminiPrompt = loadRules('gem.md')

  console.error(`\n${'─'.repeat(60)}`)
  console.error(`\x1b[36m[scout]\x1b[0m  ${OPENROUTER_MODEL} via OpenRouter`)
  console.error(`\x1b[33m[gemini]\x1b[0m ${GEMINI_MODEL} via Gemini API`)
  if (shared) console.error(`공통 task: ${finalScout.slice(0, 80)}${finalScout.length > 80 ? '...' : ''}`)
  console.error(`${'─'.repeat(60)}\n`)

  // 병렬 실행
  const [scoutResult, geminiResult] = await Promise.all([
    runScout(finalScout, scoutPrompt),
    runGemini(finalGemini, geminiPrompt),
  ])

  // gemini 결과는 버퍼링됐으므로 마지막에 출력
  console.log(`\n\n${'─'.repeat(60)}`)
  console.log(`\x1b[33m[gemini 결과]\x1b[0m`)
  console.log(`${'─'.repeat(60)}`)
  console.log(geminiResult)
}

main().catch(e => {
  console.error('오류:', e.message)
  process.exit(1)
})
