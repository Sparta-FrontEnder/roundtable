// 同一个 Wi-Fi 下的其他设备：默认关着；打开后，每台设备都要在这台电脑上点「允许」才能用
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { hostname, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { BadRequest, DATA } from './store.js'

const FILE = () => join(DATA, 'devices.json')
const WAIT = 5 * 60_000 // 请求五分钟没人理就作废
const MAX_PENDING = 5
const hash = token => createHash('sha256').update(token).digest('hex')

let state = { sharing: false, devices: [] }
const pending = new Map()

export async function load() {
  try {
    const saved = JSON.parse(await readFile(FILE(), 'utf8'))
    state = { sharing: saved.sharing === true, devices: Array.isArray(saved.devices) ? saved.devices : [] }
  } catch { /* 第一次用，还没有这个文件 */ }
  return state.sharing
}
const save = () => writeFile(FILE(), JSON.stringify(state, null, 2))

// 只认家里、公司这种内网地址，挡住从外网转发进来的
export function isPrivate(ip = '') {
  const v4 = ip.replace(/^::ffff:/, '')
  return /^(10\.|192\.168\.|127\.|172\.(1[6-9]|2\d|3[01])\.)/.test(v4) || ip === '::1'
}
export const addresses = () => Object.values(networkInterfaces()).flat()
  .filter(a => a && a.family === 'IPv4' && !a.internal && isPrivate(a.address)).map(a => a.address)
// 用 .local 名字打开，换了 IP 也不用重新授权
export const localName = () => {
  const name = hostname().replace(/\.local$/i, '')
  return /^[\w-]+$/.test(name) ? `${name}.local` : null
}

export async function setSharing(on) {
  state.sharing = on === true
  if (!state.sharing) pending.clear()
  await save()
}

function sweep() {
  for (const [id, p] of pending) if (Date.now() - p.at > WAIT) pending.delete(id)
}

export function info(port) {
  sweep()
  const name = localName()
  return {
    sharing: state.sharing, port,
    links: [...(name ? [`http://${name}:${port}`] : []), ...addresses().map(a => `http://${a}:${port}`)],
    devices: state.devices.map(({ id, name, addedAt, lastSeen }) => ({ id, name, addedAt, lastSeen })),
    pending: [...pending.values()].filter(p => p.status === 'pending').map(({ id, name, code, at }) => ({ id, name, code, at })),
  }
}

// 新设备发起请求：给它一个确认码，两边对一下，免得点错
export function request(rawName) {
  sweep()
  if (!state.sharing) throw new BadRequest('这台电脑现在没有开放给其他设备')
  if ([...pending.values()].filter(p => p.status === 'pending').length >= MAX_PENDING) throw new BadRequest('等待授权的设备太多了，过几分钟再试')
  const name = String(rawName ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40) || '没起名字的设备'
  const p = { id: randomUUID(), secret: randomBytes(24).toString('base64url'), code: String(randomInt(1000, 10000)), name, at: Date.now(), status: 'pending' }
  pending.set(p.id, p)
  return { id: p.id, secret: p.secret, code: p.code }
}

// 新设备隔几秒问一次结果。允许了就把通行证交给它，只交一次
export function poll(id, secret) {
  sweep()
  const p = pending.get(id)
  if (!p || p.secret !== secret) return { status: 'gone' }
  if (p.status === 'pending') return { status: 'pending' }
  pending.delete(id)
  return p.status === 'allowed' ? { status: 'allowed', token: p.token } : { status: 'denied' }
}

export async function decide(id, allow) {
  const p = pending.get(id)
  if (!p || p.status !== 'pending') throw new BadRequest('这个请求已经过期了')
  if (!allow) { p.status = 'denied'; return }
  p.token = randomBytes(32).toString('base64url')
  p.status = 'allowed'
  state.devices.push({ id: randomUUID(), name: p.name, hash: hash(p.token), addedAt: Date.now(), lastSeen: Date.now() })
  await save()
}

export async function revoke(id) {
  state.devices = state.devices.filter(d => d.id !== id)
  await save()
}

// 看请求带的通行证是不是哪台授权过的设备
export function deviceOf(token) {
  if (!state.sharing || !token) return null
  const h = hash(token), d = state.devices.find(d => d.hash === h)
  if (d && Date.now() - d.lastSeen > 60_000) { d.lastSeen = Date.now(); save().catch(() => {}) }
  return d ?? null
}
