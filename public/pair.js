// 这台设备还没授权：起个名字，发请求，等那台电脑上点「允许」
import { english, statusText, tr } from './i18n.js'

document.documentElement.lang = english ? 'en' : 'zh-CN'
const root = document.getElementById('pair')
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const ua = navigator.userAgent
const guess = /iPhone/.test(ua) ? 'iPhone' : /iPad|Macintosh.*Mobile/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
  : /Macintosh/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : ''
const KEY = 'roundtable.pairing'

function ask(error = '') {
  root.innerHTML = `<h1>Roundtable</h1>
    <p>${tr('这台设备还没有授权。发个请求，然后在运行 Roundtable 的那台电脑上点「允许」。')}</p>
    <form><label for="name">${tr('给这台设备起个名字')}</label>
    <input id="name" maxlength="40" autocomplete="off" value="${esc(localStorage.getItem('roundtable.deviceName') || guess)}" placeholder="${tr('比如：我的 MacBook Pro')}">
    <button class="primary">${tr('请求使用')}</button>
    ${error ? `<p class="error" role="alert">${esc(statusText(error))}</p>` : ''}</form>`
  const input = root.querySelector('#name')
  input.focus()
  root.querySelector('form').onsubmit = async e => {
    e.preventDefault()
    const name = input.value.trim()
    if (!name) return input.focus()
    localStorage.setItem('roundtable.deviceName', name)
    try {
      const res = await fetch('/api/pair', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })
      const data = await res.json()
      if (!res.ok) return ask(data.error)
      sessionStorage.setItem(KEY, JSON.stringify(data))
      wait(data)
    } catch { ask('连不上 Roundtable，请看看终端里它是否还在运行') }
  }
}

function wait({ id, secret, code }) {
  root.innerHTML = `<h1>Roundtable</h1>
    <p>${tr('请在运行 Roundtable 的那台电脑上点「允许」。核对一下，那边显示的确认码应该是：')}</p>
    <p class="pair-code" aria-label="${tr('确认码')}">${esc(code)}</p>
    <p class="hint" role="status">${tr('正在等待授权…')}</p>
    <button type="button" id="again">${tr('取消，重新请求')}</button>`
  let stop = false
  root.querySelector('#again').onclick = () => { stop = true; sessionStorage.removeItem(KEY); ask() }
  const tick = async () => {
    if (stop) return
    try {
      const { status } = await (await fetch(`/api/pair/${id}?secret=${encodeURIComponent(secret)}`)).json()
      if (status === 'allowed') { sessionStorage.removeItem(KEY); return location.reload() }
      if (status !== 'pending') { sessionStorage.removeItem(KEY); return ask(status === 'denied' ? '那台电脑拒绝了这次请求' : '请求已经过期，请重新发一次') }
    } catch { /* 网络抖一下，下次再问 */ }
    setTimeout(tick, 1500)
  }
  tick()
}

const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null')
if (saved) wait(saved)
else ask()
