import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { markdown } from '../public/markdown.js'

// 要在第一个 test 之前启动：顶层 await 会让收尾提前执行
const port = 20000 + Math.floor(Math.random() * 20000)
// 假的 osascript 和 open，测试时不真的弹窗
const bin = mkdtempSync(join(tmpdir(), 'roundtable-bin-')), log = join(bin, 'log')
writeFileSync(join(bin, 'osascript'), `#!/bin/sh\nprintf '%s|' "$@" > '${log}'\nsleep 0.3\n[ -f '${bin}/cancel' ] || echo '/tmp/新 项目/'\n`, { mode: 0o755 })
writeFileSync(join(bin, 'open'), `#!/bin/sh\nprintf '%s|' "$@" > '${log}'\n`, { mode: 0o755 })
const child = spawn(process.execPath, [join(import.meta.dirname, '../src/server.js')], {
  env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, PORT: port, ROUNDTABLE_SHARE_PORT: port + 1, ROUNDTABLE_PROJECTS: join(bin, 'projects'), ROUNDTABLE_DATA: mkdtempSync(join(tmpdir(), 'roundtable-web-')) }, stdio: ['ignore', 'pipe', 'inherit'],
})
after(() => child.kill())
await new Promise(r => child.stdout.once('data', r))

test('Markdown：不执行 AI 输出里的 HTML 和危险链接', () => {
  assert.equal(markdown('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>')
  assert.doesNotMatch(markdown('[x](javascript:alert(1))'), /href/)
  assert.doesNotMatch(markdown('https://a.com/"onmouseover="x'), /"onmouseover/)
})
test('Markdown：列表、代码、表格', () => {
  assert.equal(markdown('- a\n  - b\n- c'), '<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul>')
  assert.equal(markdown('```js\n**x**\n```'), '<pre><code>**x**</code></pre>')
  assert.match(markdown('|a|b|\n|-|-|\n|1|2|'), /<th>a<\/th>.*<td>2<\/td>/)
  assert.equal(markdown('**粗** `c`'), '<p><strong>粗</strong> <code>c</code></p>')
})

const call = (method, path, headers = {}, body, to = port) => new Promise((resolve, reject) => {
  const req = request({ port: to, host: '127.0.0.1', agent: false, method, path, headers: { host: `localhost:${port}`, ...headers } }, res => {
    let s = ''; res.on('data', d => { s += d }); res.on('end', () => resolve({ code: res.statusCode, body: s, cookie: res.headers['set-cookie']?.[0] }))
  })
  req.on('error', reject); req.end(body)
})
const JSON_TYPE = { 'content-type': 'application/json' }

test('服务器：挡住其他网站的请求', async () => {
  assert.equal((await call('GET', '/')).code, 200)
  assert.equal((await call('GET', '/api/conversations', { host: 'evil.com' })).code, 403)
  assert.equal((await call('POST', '/api/conversations', { ...JSON_TYPE, origin: 'http://evil.com' }, '{}')).code, 403)
  assert.equal((await call('POST', '/api/conversations', { 'content-type': 'text/plain' }, '{}')).code, 403)
})
test('服务器：文件夹不存在、路径越界', async () => {
  const bad = await call('POST', '/api/conversations', JSON_TYPE, '{"cwd":"/no/such/dir"}')
  assert.equal(bad.code, 400); assert.match(bad.body, /找不到这个文件夹/)
  assert.equal((await call('GET', '/files/../../package.json')).code, 404)
  assert.equal((await call('GET', '/files/x/..%2f..%2fpackage.json')).code, 404)
  assert.equal((await call('POST', '/api/conversations', JSON_TYPE, '{}')).code, 200)
})

test('服务器：上传附件，别的网站传不了', async () => {
  const bin = { 'content-type': 'application/octet-stream' }
  const ok = await call('POST', `/api/uploads?name=${encodeURIComponent('../../笔记.txt')}`, bin, '你好')
  assert.equal(ok.code, 200); const info = JSON.parse(ok.body); assert.equal(info.name, '笔记.txt'); assert.equal(info.chars, 2)
  assert.equal((await call('POST', '/api/uploads?name=a.txt', { ...bin, origin: 'http://evil.com' }, 'x')).code, 403)
  assert.equal((await call('POST', '/api/uploads?name=a.txt', { 'content-type': 'text/plain' }, 'x')).code, 403)
  assert.equal((await call('GET', `/uploads/${info.id}/0`)).code, 404)
})

test('服务器：网页文件都拿得到，别的拿不到', async () => {
  for (const f of ['app.js', 'attach.js', 'editor.js', 'drag.js', 'markdown.js', 'motion.js', 'gsap.js', 'style.css', 'icons.css', 'geist.woff2', 'hero-light.webp', 'hero-dark.webp']) assert.equal((await call('GET', `/${f}`)).code, 200, f)
  for (const f of ['/../package.json', '/package.json', '/..%2fsrc%2fserver.js']) assert.equal((await call('GET', f)).code, 404)
})

test('服务器：弹窗选文件夹、在访达里打开', { skip: process.platform !== 'darwin' }, async () => {
  const pick = data => call('POST', '/api/folder', JSON_TYPE, JSON.stringify(data))
  const [first, second] = await Promise.all([pick({ start: tmpdir() }), new Promise(r => setTimeout(r, 100)).then(() => pick({}))])
  assert.equal(JSON.parse(first.body).path, '/tmp/新 项目'); assert.match(readFileSync(log, 'utf8'), new RegExp(`folder\\.jxa\\.js\\|.*新建\\|${tmpdir()}\\|`))
  assert.equal(second.code, 400); assert.match(second.body, /已经打开了/)
  writeFileSync(join(bin, 'cancel'), '')
  assert.equal(JSON.parse((await pick({ start: '/no/such/dir', english: true })).body).path, ''); assert.match(readFileSync(log, 'utf8'), /create a new one\|$/)
  assert.equal((await call('POST', '/api/folder', { ...JSON_TYPE, origin: 'http://evil.com' }, '{}')).code, 403)
  const conv = JSON.parse((await call('POST', '/api/conversations', JSON_TYPE, JSON.stringify({ cwd: bin }))).body)
  assert.equal((await call('POST', `/api/conversations/${conv.id}/folder`, JSON_TYPE, '{}')).code, 200); assert.equal(readFileSync(log, 'utf8'), `-a|Finder|${bin}|`)
})

test('其他设备：默认关着；新设备要在这台电脑上点允许，能随时取消', async () => {
  const lan = (method, path, headers = {}, body) => call(method, path, { host, ...headers }, body, port + 1)
  let host
  await assert.rejects(call('GET', '/', {}, undefined, port + 1), /ECONNREFUSED/)
  const on = JSON.parse((await call('POST', '/api/devices/sharing', JSON_TYPE, '{"on":true}')).body)
  assert.equal(on.sharing, true); assert.ok(on.links.length)
  host = new URL(on.links[0]).host
  // 别的网站借道、没授权的设备都进不来，只能看到授权页
  assert.equal((await lan('GET', '/api/conversations', { host: `evil.com:${port + 1}` })).code, 403)
  assert.match((await lan('GET', '/')).body, /pair\.js/)
  assert.equal((await lan('GET', '/api/conversations')).code, 401)
  assert.equal((await lan('GET', '/api/conversations', { cookie: 'rt_device=guess' })).code, 401)
  const ask = JSON.parse((await lan('POST', '/api/pair', JSON_TYPE, '{"name":"我的 MacBook <b>"}')).body)
  const pending = JSON.parse((await call('GET', '/api/devices')).body).pending
  assert.deepEqual(pending.map(p => [p.name, p.code]), [['我的 MacBook b', ask.code]])
  const poll = () => lan('GET', `/api/pair/${ask.id}?secret=${ask.secret}`)
  assert.match((await poll()).body, /pending/)
  assert.match((await lan('GET', `/api/pair/${ask.id}?secret=wrong`)).body, /gone/)
  // 其他设备不能自己批准自己
  assert.equal((await lan('POST', '/api/devices/decide', JSON_TYPE, JSON.stringify({ id: ask.id, allow: true }))).code, 401)
  await call('POST', '/api/devices/decide', JSON_TYPE, JSON.stringify({ id: ask.id, allow: true }))
  const ok = await poll()
  assert.match(ok.body, /allowed/); assert.match(ok.cookie, /^rt_device=[\w-]{40,}; HttpOnly; SameSite=Strict/)
  assert.match((await poll()).body, /gone/) // 通行证只给一次
  const cookie = ok.cookie.split(';')[0]
  assert.equal((await lan('GET', '/api/conversations', { cookie })).code, 200)
  assert.match((await lan('GET', '/', { cookie })).body, /app\.js/)
  assert.equal(JSON.parse((await lan('GET', '/api/setup', { cookie })).body).remote, true)
  // 会在这台电脑上弹窗、读本机文件、管设备的，其他设备不能用
  for (const [m, path] of [['POST', '/api/folder'], ['POST', '/api/paths'], ['GET', '/api/devices'], ['POST', '/api/devices/sharing']]) {
    const r = await lan(m, path, { cookie, ...JSON_TYPE }, '{}')
    assert.equal(r.code, 403, path); assert.match(r.body, /只能在运行 Roundtable 的那台电脑上用/)
  }
  // 拒绝
  const no = JSON.parse((await lan('POST', '/api/pair', JSON_TYPE, '{"name":"陌生人"}')).body)
  await call('POST', '/api/devices/decide', JSON_TYPE, JSON.stringify({ id: no.id, allow: false }))
  assert.match((await lan('GET', `/api/pair/${no.id}?secret=${no.secret}`)).body, /denied/)
  // 取消授权，马上失效；关掉开关，端口也关
  const list = JSON.parse((await call('GET', '/api/devices')).body).devices
  assert.deepEqual(list.map(d => d.name), ['我的 MacBook b'])
  await call('POST', `/api/devices/${list[0].id}/revoke`, JSON_TYPE, '{}')
  assert.equal((await lan('GET', '/api/conversations', { cookie })).code, 401)
  await call('POST', '/api/devices/sharing', JSON_TYPE, '{"on":false}')
  await assert.rejects(lan('GET', '/'), /ECONNREFUSED/)
})

test('流程画布：新建立即分配对话和目录，不允许用旧对话跨画布发送', async () => {
  const post = (path, data = {}) => call('POST', path, JSON_TYPE, JSON.stringify(data))
  const make = async () => JSON.parse((await post('/api/flows', { name: '同名' })).body).id
  const [a, b] = await Promise.all([make(), make()])
  const chats = JSON.parse((await call('GET', '/api/conversations')).body)
  const first = chats.find(c => c.flowId === a), second = chats.find(c => c.flowId === b)
  assert.notEqual(first.id, second.id)
  assert.notEqual(first.cwd, second.cwd)
  const open = async (id, data) => JSON.parse((await post('/api/flows/' + id + '/workspace', data)).body).conversation
  assert.equal((await open(a, { conversationId: second.id })).id, first.id)
  const msg = '/api/conversations/' + first.id + '/messages'
  assert.equal((await post(msg, { mode: 'pipeline', pipeline: b })).code, 400)
  assert.equal((await post(msg, { mode: 'single', provider: 'codex', text: 'x' })).code, 400)
  const next = await open(a, { fresh: true })
  assert.notEqual(next.id, first.id)
  assert.notEqual(next.cwd, first.cwd)
  assert.equal((await open(a)).id, next.id)
  assert.equal((await open(a, { conversationId: first.id })).id, first.id)
  assert.equal((await post('/api/conversations/' + next.id + '/cwd', { cwd: second.cwd })).code, 400)
})
