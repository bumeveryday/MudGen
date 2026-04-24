#!/usr/bin/env node
/**
 * @scout runner — OpenRouter API (google/gemini-2.5-flash)
 *
 * 사용법:
 *   node .agent/scout.mjs "작업 지시"
 *   echo "작업 내용" | node .agent/scout.mjs
 *   node .agent/scout.mjs < task.txt
 *
 * 환경변수: OPENROUTER_API_KEY (.env.local 또는 shell에서 설정)
 */

import { readFileSync, existsSync } from 'fs'
import { createInterface } from 'readline'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')

// .env.local에서 환경변수 로드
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

// scout 시스템 프롬프트 로드
function loadSystemPrompt() {
  const rulesPath = resolve(__dirname, 'rules/scout.md')
  if (!existsSync(rulesPath)) return '너는 시니어 풀스택 개발자야.'
  const raw = readFileSync(rulesPath, 'utf-8')
  // frontmatter 제거
  return raw.replace(/^---[\s\S]*?---\n/, '').trim()
}

// stdin 또는 args에서 task 읽기
async function readTask() {
  const args = process.argv.slice(2).join(' ').trim()
  if (args) return args

  if (process.stdin.isTTY) {
    console.error('사용법: node .agent/scout.mjs "작업 지시" 또는 stdin으로 입력')
    process.exit(1)
  }

  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin })
    const lines = []
    rl.on('line', (line) => lines.push(line))
    rl.on('close', () => resolve(lines.join('\n')))
  })
}

async function main() {
  loadEnv()

  const apiKey = process.env.OPENROUTER_API_KEY
  if (!apiKey) {
    console.error('❌ OPENROUTER_API_KEY가 없습니다. .env.local을 확인하세요.')
    process.exit(1)
  }

  const task = await readTask()
  const systemPrompt = loadSystemPrompt()

  console.error('🔧 @scout 작업 중...\n')

  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': 'http://localhost:3000',
      'X-Title': 'Murder Mystery Generator - Scout',
    },
    body: JSON.stringify({
      model: 'google/gemini-2.5-flash',
      stream: true,
      max_tokens: 8000,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: task },
      ],
    }),
  })

  if (!res.ok) {
    const err = await res.text()
    console.error('❌ OpenRouter 오류:', err)
    process.exit(1)
  }

  // SSE 스트리밍 출력
  const reader = res.body.getReader()
  const decoder = new TextDecoder()

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    const chunk = decoder.decode(value, { stream: true })
    for (const line of chunk.split('\n')) {
      if (!line.startsWith('data: ') || line === 'data: [DONE]') continue
      try {
        const data = JSON.parse(line.slice(6))
        const text = data.choices?.[0]?.delta?.content
        if (text) process.stdout.write(text)
      } catch { /* 파싱 실패 무시 */ }
    }
  }
  process.stdout.write('\n')
}

main().catch((e) => {
  console.error('❌ 오류:', e.message)
  process.exit(1)
})
