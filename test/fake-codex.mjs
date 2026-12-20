#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
if (process.argv[2] === 'app-server') {
  process.stdin.on('data', d => {
    if (String(d).includes('"initialize"')) console.log(JSON.stringify({ id: 1, result: {} }))
    if (String(d).includes('app/list')) console.log(JSON.stringify({ method: 'app/list/updated', params: { data: [{ id: 'connector_drive', name: 'Google Drive', isAccessible: true }, { id: 'connector_openai_x', name: '内部', isAccessible: true }] } }))
    if (String(d).includes('"forceRefetch":true')) console.log(JSON.stringify({ id: 2, result: { data: [{ id: 'connector_drive', name: 'Google Drive', isAccessible: true }, { id: 'connector_gmail', name: 'Gmail', isAccessible: true }, { id: 'other', name: '没连', isAccessible: false }] } }))
  })
  await new Promise(() => {})
}
const args = process.argv.slice(2), prompt = readFileSync(0, 'utf8')
if (args[0] === 'login') {
  console.error(process.env.FAKE_LOGIN || 'Logged in using ChatGPT')
  process.exit(process.env.FAKE_LOGIN === 'offline' ? 1 : 0)
}
if (args[0] === 'mcp') { console.log(JSON.stringify([{ name: 'maxcut-ai', enabled: true }, { name: 'cua_repl', enabled: true }, { name: 'off', enabled: false }])); process.exit() }
const out = o => console.log(JSON.stringify(o))
const id = args[1] === 'resume' ? args.at(-2) : randomUUID()
out({ type: 'thread.started', thread_id: id })
if (prompt.includes('CODEX_FAIL')) { out({ type: 'turn.failed', error: { message: '模型不可用' } }); process.exit(1) }
if (prompt.includes('image_gen') && !prompt.includes('NO_IMAGE')) {
  const dir = join(process.env.CODEX_HOME, 'generated_images', id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, `exec-${randomUUID()}.png`), 'png')
}
out({ type: 'item.completed', item: { type: 'agent_message', text: '我先权衡一下', phase: 'commentary' } })
if (process.env.FAKE_SLOW) await new Promise(r => setTimeout(r, 1500))
out({ type: 'item.completed', item: { type: 'web_search', query: '豆浆机' } })
const need = prompt.includes('GPTASK') && !prompt.includes('用户的回答')
if (need) out({ type: 'item.completed', item: { type: 'agent_message', text: '<ask_user>{"questions":[{"question":"住在哪个城市？","why":"","options":[]}]}</ask_user>' } })
else out({ type: 'item.completed', item: { type: 'agent_message', text: `codex收到[${args.join(' ')}] ${prompt}` } })
if (prompt.includes('APP_WRITE')) out({ type: 'item.completed', item: { type: 'mcp_tool_call', server: 'codex_apps', tool: 'google_drive.update_file', status: 'failed', error: { message: 'MCP tool call requires approval, but approval policy is never' } } })
out({ type: 'turn.completed' })
