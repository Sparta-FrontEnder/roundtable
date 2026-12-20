import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { markdown } from '../public/markdown.js'

// 要在第一个 test 之前启动：顶层 await 会让收尾提前执行
const port = 20000 + Math.floor(Math.random() * 20000)
const child = spawn(process.execPath, [join(import.meta.dirname, '../src/server.js')], {
  env: { ...process.env, PORT: port, ROUNDTABLE_DATA: mkdtempSync(join(tmpdir(), 'roundtable-web-')) }, stdio: ['ignore', 'pipe', 'inherit'],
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

const call = (method, path, headers = {}, body) => new Promise((resolve, reject) => {
  const req = request({ port, host: '127.0.0.1', method, path, headers: { host: `localhost:${port}`, ...headers } }, res => {
    let s = ''; res.on('data', d => { s += d }); res.on('end', () => resolve({ code: res.statusCode, body: s }))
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
