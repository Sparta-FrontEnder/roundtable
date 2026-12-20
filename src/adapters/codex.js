import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { COMPACT_AT, failure, findBinary, parseJson, runProcess, sourceOf } from '../proc.js'

const model = 'gpt-6.3-astra'
const reasoning = {
  models: { [model]: '6.3 Astra' }, defaultModel: model, defaultEffort: 'medium',
  efforts: { medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max', ultra: 'Ultra' },
}

const bin = () => findBinary('codex', {
  env: 'ROUNDTABLE_CODEX_BIN',
  preferred: ['/Applications', join(homedir(), 'Applications')].map(dir =>
    join(dir, 'ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex')),
  fallbacks: ['/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'],
})
// 仅对 Codex 子进程移除可能覆盖订阅登录的环境变量。
const accountEnv = { CODEX_API_KEY: undefined, OPENAI_API_KEY: undefined, OPENAI_BASE_URL: undefined }
async function account(path, signal) {
  let output = ''
  const status = await runProcess({ bin: path, args: ['login', 'status'], env: accountEnv, signal,
    timeoutMs: 15_000, onLine: line => { output += line + '\n' } })
  if (status.aborted) throw failure(status)
  const loggedIn = status.code === 0 && /^Logged in using ChatGPT\s*$/im.test(output + status.stderr)
  return { loggedIn, hint: loggedIn ? undefined : '未确认 ChatGPT 登录，请运行 codex login 并选择 ChatGPT，登录后刷新' }
}
const home = () => process.env.CODEX_HOME || join(homedir(), '.codex')
const imageDir = id => join(home(), 'generated_images', id)

// 命令行输出里没有窗口大小，也不说有没有压缩，只能看它自己的会话记录。
// 会话编号的开头就是创建时间，据此找到那天的文件夹
export async function sessionInfo(id) {
  try {
    const day = new Date(parseInt(id.replaceAll('-', '').slice(0, 12), 16)), two = n => String(n).padStart(2, '0')
    const dir = join(home(), 'sessions', String(day.getFullYear()), two(day.getMonth() + 1), two(day.getDate()))
    const name = (await readdir(dir)).find(f => f.endsWith(`${id}.jsonl`))
    const info = { compacted: 0 }
    for (const line of (await readFile(join(dir, name), 'utf8')).split('\n')) {
      if (line.includes('"type":"compacted"')) info.compacted += parseJson(line)?.type === 'compacted' ? 1 : 0
      if (!line.includes('"token_count"')) continue
      const t = parseJson(line)?.payload
      if (t?.type === 'token_count' && t.info?.model_context_window) Object.assign(info, { used: t.info.last_token_usage.total_tokens, window: t.info.model_context_window })
    }
    return info
  } catch { return null }
}

// Codex 自带的这几个能控制整台电脑或执行任意代码，不提供给任务用
const INTERNAL_MCP = new Set(['codex_app', 'computer-use', 'cua_repl', 'node_repl'])
let mcpCache, lastWindow
async function listMcp(path) {
  let out = ''
  await runProcess({ bin: path, args: ['mcp', 'list', '--json'], timeoutMs: 15_000, onLine: l => { out += l } })
  const list = parseJson(out)
  return (Array.isArray(list) ? list : [])
    .filter(s => s.enabled && /^[\w-]+$/.test(s.name) && !INTERNAL_MCP.has(s.name)).map(s => ({ id: s.name, name: s.name, note: sourceOf(s.transport?.url ?? s.transport?.command ?? '') }))
}

// ChatGPT 账号里连的应用（云端硬盘、Gmail 等）。只有 app-server 能列出来。
// 它会马上通知一份上次的列表；fresh 时等它重新查完整目录，要二十多秒
const APP = 'app_'
async function listApps(path, fresh) {
  const done = new AbortController(), line = o => `${JSON.stringify(o)}\n`
  let stdin, apps = []
  const take = list => { if (Array.isArray(list)) { apps = list; done.abort() } }
  await runProcess({
    bin: path, args: ['app-server'], env: accountEnv, timeoutMs: fresh ? 50_000 : 8_000, signal: done.signal,
    input: line({ id: 1, method: 'initialize', params: { clientInfo: { name: 'roundtable', title: 'Roundtable', version: '0.1.0' }, capabilities: { experimentalApi: true } } }),
    onStart: s => { stdin = s },
    onLine: l => {
      const m = parseJson(l)
      // 已经连上的排在最前面，看第一页就够
      if (m?.id === 1) stdin.write(line({ method: 'initialized' }) + line({ id: 2, method: 'app/list', params: { limit: 100, forceRefetch: Boolean(fresh) } }))
      if (m?.id === 2) take(m.result?.data ?? [])
      if (!fresh && m?.method === 'app/list/updated') take(m.params?.data)
    },
  })
  // connector_openai_ 开头的是 ChatGPT 自己的内部功能
  return apps.filter(a => a.isAccessible && /^[\w-]+$/.test(a.id) && !a.id.startsWith('connector_openai_'))
    .map(a => ({ id: APP + a.id, name: a.name, account: true, note: '你的 ChatGPT 账号，只能查看' }))
}
const listTools = async (path, fresh) => (await Promise.all([listMcp(path), listApps(path, fresh).catch(() => [])])).flat()

async function listImages(id) {
  if (!id) return []
  try {
    return (await readdir(imageDir(id))).filter(f => /\.(png|webp|jpe?g|gif)$/i.test(f)).map(f => join(imageDir(id), f))
  } catch { return [] }
}

export function buildArgs(req, schemaPath, window) {
  const args = ['exec']
  if (req.sessionId) args.push('resume')
  if (!req.mcpServers?.length) args.push('--ignore-user-config')
  args.push('-c', 'model_provider="openai"', '--json', '--skip-git-repo-check',
    // resume 没有 -s 参数，所以统一用 -c
    '-c', `sandbox_mode="${req.access === 'write' ? 'workspace-write' : 'read-only'}"`, '-c', 'approval_policy="never"')
  // 只对这一次运行放行，不改用户的 config.toml。没放行的 MCP 调用会被拒绝
  // 账号里的应用默认全开，所以先全关，再开选中的。writes：改动要先问，而 exec 里问不了，等于只能查看
  args.push('-c', 'apps._default.enabled=false')
  for (const s of req.mcpServers ?? []) {
    if (s.startsWith(APP)) args.push('-c', `apps.${s.slice(APP.length)}.enabled=true`, '-c', `apps.${s.slice(APP.length)}.default_tools_approval_mode="writes"`)
    else args.push('-c', `mcp_servers.${s}.default_tools_approval_mode="approve"`)
  }
  if (window) args.push('-c', `model_auto_compact_token_limit=${Math.round(window * COMPACT_AT)}`)
  if (req.params?.model && req.params.model !== model) throw new Error('Roundtable 的 GPT 固定使用 GPT-6.3-Astra')
  const effort = req.effort ?? reasoning.defaultEffort
  if (typeof effort !== 'string' || !Object.hasOwn(reasoning.efforts, effort)) throw new Error('不支持的思考强度')
  args.push('-m', model, '-c', `model_reasoning_effort=${JSON.stringify(effort)}`)
  if (schemaPath) args.push('--output-schema', schemaPath)
  for (const img of req.images ?? []) args.push(`--image=${img}`)
  if (req.sessionId) args.push(req.sessionId)
  args.push('-') // 提示词走标准输入
  return args
}

export default {
  id: 'codex',
  name: 'GPT',
  capabilities: { imageOutput: true, imageInput: true, mcp: true, browser: false, reasoning },

  async detect({ fresh } = {}) {
    const path = bin()
    if (!path) return { found: false, hint: '没找到 codex 命令，请安装 Codex 或 ChatGPT 桌面版' }
    let version = ''
    const [mcpServers, , login] = await Promise.all([
      listTools(path, fresh),
      runProcess({ bin: path, args: ['--version'], timeoutMs: 15_000, onLine: l => { version ||= l } }),
      account(path),
    ])
    mcpCache = mcpServers
    return { found: true, path, version, ...login, mcpServers, connect: 'https://chatgpt.com/apps', subscription: login.loggedIn }
  },

  async run(req) {
    const path = bin()
    if (!path) throw new Error('没找到 codex 命令')
    // codex exec 会直接拒绝所有需要确认的操作，做不到「每次先问用户」
    if (req.browser) throw new Error('GPT 目前不能在后台先问你再操作 Chrome，请换成 Claude')
    const login = await account(path, req.signal)
    if (!login.loggedIn) throw new Error(login.hint)
    if (req.mcpServers?.length) {
      const known = new Set((mcpCache ??= await listTools(path)).map(s => s.id))
      const missing = req.mcpServers.filter(s => !known.has(s))
      if (missing.length) throw new Error(`GPT 里没有配置这些外接工具：${missing.join('、')}`)
    }

    const prompt = req.image
      ? `$imagegen 用内置 image_gen 工具只生成一张图${req.sessionId ? '，在上一张图的基础上改' : ''}。不要用 CLI 备用方案，不要运行 shell 命令。画完只用一句话说明画面，不要汇报过程。\n\n${req.prompt}`
      : req.prompt + (req.narrate ? '\n\n（给出正式回答之前，先在 commentary 里分 2 到 4 次发进度说明，每次一两句话，告诉用户你正在权衡什么、倾向怎么变化。正式回答要完整独立，不要提到这些进度说明。）' : '')
    const past = req.sessionId && await sessionInfo(req.sessionId)
    const before = new Set(await listImages(req.sessionId))
    let tmp, schemaPath
    if (req.schema) {
      tmp = await mkdtemp(join(tmpdir(), 'roundtable-'))
      schemaPath = join(tmp, 'schema.json')
      await writeFile(schemaPath, JSON.stringify(req.schema))
    }
    let sessionId = req.sessionId, text = '', error = '', completed = false, blocked = false
    try {
      const proc = await runProcess({
        bin: path, env: accountEnv, args: buildArgs(req, schemaPath, past?.window ?? lastWindow), cwd: req.cwd, input: prompt, signal: req.signal, timeoutMs: req.timeoutMs,
        onLine: line => {
          const ev = parseJson(line)
          if (!ev) return
          if (ev.type === 'thread.started') sessionId = ev.thread_id
          if (ev.type === 'turn.completed') completed = true
          if (ev.type === 'turn.failed') error = ev.error?.message || 'Codex 运行失败'
          if (ev.type === 'error') error ||= ev.message
          if (ev.type === 'item.completed' && ev.item) {
            const { type, text: words } = ev.item
            if (type === 'mcp_tool_call' && /requires approval/.test(ev.item.error?.message ?? '')) blocked = true
            if (type === 'agent_message') { text = words; req.onTrace?.('say', words) }
            if (type === 'reasoning' && words) req.onTrace?.('think', words)
            const did = { web_search: ev.item.query && `搜索 ${ev.item.query}`, command_execution: `运行 ${ev.item.command}`, file_change: `改文件 ${(ev.item.changes ?? []).map(c => c.path).join('、')}`, mcp_tool_call: `使用 ${ev.item.server === 'codex_apps' ? String(ev.item.tool).replace('.', ' · ') : `${ev.item.server} · ${ev.item.tool}`}`, image_generation: '画图' }[type]
            if (did) req.onTrace?.('do', did.slice(0, 300))
          }
          if (ev.type === 'item.started') {
            const kind = ev.item?.tool ?? ev.item?.type
            req.onProgress?.({ image_generation: '正在画图', web_search: '正在搜索', command_execution: '正在处理文件', file_change: '正在改文件', mcp_tool_call: `正在用 ${ev.item?.server} · ${ev.item?.tool}` }[ev.item?.type === 'mcp_tool_call' ? 'mcp_tool_call' : kind] ?? '正在处理')
          }
        },
      })
      if (proc.aborted || proc.timedOut || proc.code !== 0 || !completed) throw failure(proc, error)
    } finally {
      if (tmp) await rm(tmp, { recursive: true, force: true })
    }
    // 输出里没有图片路径：比较运行前后的文件夹，多出来的就是这次画的
    const files = (await listImages(sessionId)).filter(f => !before.has(f))
    const now = await sessionInfo(sessionId)
    if (now?.window) lastWindow = now.window
    if (now && now.compacted > (past?.compacted ?? 0)) req.onTrace?.('note', '对话快满了，已自动压缩，接着做')
    const extra = Object.keys(req.params ?? {}).filter(k => k !== 'model')
    return {
      text, data: req.schema ? parseJson(text) : undefined, files, sessionId,
      usage: now?.window ? { used: now.used, window: now.window } : undefined,
      warnings: [...(blocked ? ['有一步要改动外部服务里的东西。GPT 在后台没法先问你，所以没有执行，这类任务请交给 Claude'] : []),
        ...(extra.length ? [`订阅登录的 Codex 不支持这些参数，已忽略：${extra.join('、')}`] : [])],
    }
  },
}
