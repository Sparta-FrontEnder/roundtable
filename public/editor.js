import { tr, english, statusText } from './i18n.js'
// 流程画布：拖 AI 到任务上，从一个任务拉线到另一个，后面的就等前面的做完。
import { drag as track, dragChip } from './drag.js'
import { esc } from './markdown.js'

const W = 310, PORT_Y = 31
const uid = () => crypto.randomUUID().slice(0, 8)
// 每个任务做完怎么确认，和 src/flows.js 的 CHECKS 对应。旧数据只有 confirm
const CHECKS = [['auto', '监工帮我确认'], ['me', '等我确认'], ['none', '不用确认']]
const checkOf = n => CHECKS.some(([v]) => v === n.check) ? n.check : n.confirm ? 'me' : 'auto'

// deps: api, attempt, notice, provider(id), usable(p), getProviders(), getTurn(flowId), start(flowId, text), renderStep(turn, step), renderSupervisor(turn), mcpPicker(provider, chosen), replace(el, html), status(step), thumbs(files), onChange(flow), onDelete(id), stop()
export function createEditor(root, deps) {
  let flow = null, view = { x: 40, y: 40, k: 1 }, undo = [], snapshot = '', selected = null
  let saveTimer = null, saving = Promise.resolve(), dirty = false
  const drafts = new Map()
  let runKey = ''

  root.innerHTML = `
    <div class="bar">
      <input data-name aria-label="${tr('流程名称')}" maxlength="60">
      <select data-flows aria-label="${tr('换一个流程')}"></select><button type="button" data-newflow>${tr('新建流程')}</button>
      <span class="hint" data-saved></span>
      <button type="button" data-do="undo">${tr('撤销')}</button>
      <button type="button" data-do="fit">${tr('看全部')}</button>
      <button type="button" data-do="delete"></button>
      <button type="button" class="primary" data-do="unhide">${tr('打开对话框')}</button>
    </div>
    <div class="stage">
      <div class="canvas"><div class="layer"><svg class="wires"><defs><marker id="arrow" viewBox="0 0 12 12" refX="11" refY="6" markerWidth="15" markerHeight="15" markerUnits="userSpaceOnUse" orient="auto"><path d="M1,1 L11,6 L1,11 Z"></path></marker></defs><g></g><path class="draft"></path></svg><div class="cuts"></div><div class="nodes"></div></div>
        <p class="blank hint">${tr('从下面拖一个 AI 上来，写好任务简介。')}<br>${tr('再从任务右边的圆点拉线到另一个任务，后面的就会等前面的做完。')}</p>
      <div class="palette"><span class="hint">${tr('拖到画布上')}</span><span data-chips></span><button type="button" class="chip" data-chip="">${tr('空白任务')}</button>
      <div class="seat" data-seat><span>${tr('监工')}</span><i class="dot"></i><select data-supervisor aria-label="${tr('监工')}"></select><span data-seat-tune></span><select data-approval aria-label="${tr('监工权限')}"><option value="ask">${tr('改流程先问我')}</option><option value="auto">${tr('自动批准')}</option><option value="step">${tr('每步等我批准')}</option></select><span class="hint" data-watch></span><button type="button" data-do="watch">${tr('看监工')}</button></div></div></div>
      <div class="grip" role="separator" aria-orientation="vertical" aria-label="${tr('拖动调整对话框宽度')}" tabindex="0"></div>
      <aside class="drawer">
        <div class="drawer-bar"><b data-title></b><button type="button" data-do="back">${tr('返回')}</button><button type="button" data-do="side"></button><button type="button" data-do="hide">${tr('收起')}</button></div>
        <div class="feed" data-result></div>
        <form class="run" data-drop="run" data-drop-main><p class="notice" role="alert"></p><div data-run-tray></div><textarea rows="3" aria-label="${tr('这次的整体需求')}" data-attach="run"></textarea><div class="foot"><span data-run-pick></span><button data-fresh hidden>${tr('重新开始一轮')}</button><button class="primary" data-run>${tr('运行')}</button></div></form>
      </aside>
    </div>`
  const q = s => root.querySelector(s)
  const canvas = q('.canvas'), layer = q('.layer'), nodesEl = q('.nodes'), cuts = q('.cuts'), drawer = q('.drawer'), result = q('[data-result]'), stage = q('.stage'), grip = q('.grip')
  const byId = id => flow.nodes.find(n => n.id === id)
  const turn = () => flow && deps.getTurn(flow.id)
  // 下面那个框这时候是做什么的：停止 | 回复监工的梳理 | 跑完了告诉监工哪里不对 | 新开一轮
  const modeOf = t => !t ? 'new' : t.status === 'running' ? 'stop' : t.phase === 'brief' ? (t.status === 'waiting' ? 'brief' : 'new') : t.supervisor ? 'follow' : 'new'

  // ---------- 对话框：左右可换，宽度可拖 ----------

  const panel = { w: 380, side: 'right', closed: false, ...JSON.parse(localStorage.getItem('roundtable-panel') || '{}') }
  const MIN = 280
  function drawPanel() {
    const max = Math.max(MIN, (stage.clientWidth || 1000) - 300), w = Math.min(max, Math.max(MIN, panel.w))
    stage.style.setProperty('--panel-w', `${w}px`)
    stage.dataset.side = panel.side
    stage.classList.toggle('closed', panel.closed)
    q('[data-do=side]').textContent = panel.side === 'right' ? tr('放到左边') : tr('放到右边')
    q('[data-do=unhide]').hidden = !panel.closed
    grip.setAttribute('aria-valuemin', MIN); grip.setAttribute('aria-valuemax', max); grip.setAttribute('aria-valuenow', w)
    return w
  }
  const keepPanel = () => { panel.w = drawPanel(); localStorage.setItem('roundtable-panel', JSON.stringify(panel)) }
  grip.addEventListener('pointerdown', e => {
    e.preventDefault()
    const w = drawPanel(), dir = panel.side === 'right' ? -1 : 1
    grip.classList.add('on')
    track(e, ev => { panel.w = w + (ev.clientX - e.clientX) * dir; drawPanel() }, () => { grip.classList.remove('on'); keepPanel() })
  })
  grip.addEventListener('keydown', e => {
    const step = { ArrowLeft: -24, ArrowRight: 24 }[e.key]
    if (!step) return
    e.preventDefault()
    panel.w = drawPanel() + step * (panel.side === 'right' ? -1 : 1); keepPanel()
  })
  addEventListener('resize', () => { if (flow) drawPanel() })
  const showPanel = () => { if (panel.closed) { panel.closed = false; keepPanel() } }

  // ---------- 保存和撤销 ----------

  const data = () => ({ name: flow.name, placeholder: flow.placeholder, supervisor: flow.supervisor ?? null, supervisorTune: flow.supervisorTune ?? null, approval: flow.approval ?? 'ask', nodes: flow.nodes, edges: flow.edges })
  function commit(redraw = true) {
    const now = JSON.stringify(data())
    if (now !== snapshot) {
      undo.push(snapshot); if (undo.length > 100) undo.shift()
      snapshot = now; dirty = true
      q('[data-saved]').textContent = tr('正在保存')
      clearTimeout(saveTimer)
      saveTimer = setTimeout(() => save().catch(err => deps.notice(err.message)), 500)
    }
    if (redraw) draw()
    q('[data-do=undo]').disabled = !undo.length
  }
  function save() {
    clearTimeout(saveTimer)
    if (!dirty) return saving
    dirty = false
    const target = flow, body = data(), text = JSON.stringify(body)
    saving = saving.catch(() => {}).then(() => deps.api(`/api/flows/${target.id}`, JSON.parse(text))).then(saved => {
      deps.onChange({ ...target, ...saved })
      if (target === flow && !dirty) { if (flow.builtin) flow.edited = true; q('[data-saved]').textContent = tr('已保存'); drawDelete() }
    }, err => { if (target === flow) { dirty = true; q('[data-saved]').textContent = tr('没有保存') } throw err })
    return saving
  }
  function drawDelete() {
    const b = q('[data-do=delete]')
    b.textContent = flow.builtin ? tr('还原') : tr('删除流程')
    b.hidden = flow.builtin && !flow.edited
  }

  // ---------- 画 ----------

  const path = (a, b) => { const d = Math.max(50, Math.abs(b.x - a.x) / 2); return `M${a.x},${a.y} C${a.x + d},${a.y} ${b.x - d},${b.y} ${b.x},${b.y}` }
  const outOf = n => ({ x: n.x + W, y: n.y + PORT_Y }), into = n => ({ x: n.x, y: n.y + PORT_Y })
  // 箭头停在圆点外面，不被盖住
  const tip = p => ({ x: p.x - 9, y: p.y })
  function drawWires() {
    q('.wires g').innerHTML = flow.edges.map(e => `<path d="${path(outOf(byId(e.from)), tip(into(byId(e.to))))}"></path>`).join('')
    cuts.innerHTML = flow.edges.map((e, i) => {
      const a = outOf(byId(e.from)), b = into(byId(e.to))
      return `<button type="button" class="cut" data-cut="${i}" style="left:${(a.x + b.x) / 2}px;top:${(a.y + b.y) / 2}px" aria-label="${tr('删除「')}${esc(byId(e.from).title)}${tr('」到「')}${esc(byId(e.to).title)}${tr('」的连线')}">×</button>`
    }).join('')
  }
  function nodeHtml(n) {
    const p = n.provider && deps.provider(n.provider), caps = p?.capabilities ?? {}
    return `<button type="button" class="port in" tabindex="-1" aria-hidden="true"></button><button type="button" class="port out" aria-label="${tr('从这里拉线到下一个任务')}"></button>
      <div class="head"><input data-f="title" value="${esc(n.title)}" placeholder="${tr('任务名称')}" aria-label="${tr('任务名称，按回车改名')}" title="${tr('双击改名，按住可以拖动')}" maxlength="60" readonly><button type="button" class="x" data-remove aria-label="${tr('删除任务')}">×</button></div>
      <div class="slot ${p ? '' : 'none'}">${p ? `<i class="dot ${esc(p.id)}"></i>` : ''}<select data-f="provider" aria-label="${tr('谁来做')}"><option value="">${tr('把 AI 拖到这里')}</option>${deps.getProviders().map(a => `<option value="${esc(a.id)}" ${a.id === n.provider ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>${p ? deps.tuner(p.id, n) : ''}</div>
      <textarea data-f="prompt" rows="4" placeholder="${tr('任务简介：要做什么，做成什么样')}" aria-label="${tr('任务简介')}">${esc(n.prompt)}</textarea>
      <div class="slot check" title="${flow.supervisor ? '' : tr('还没有监工：选「监工帮我确认」的任务做完会直接往下走')}"><span>${tr('做完')}</span><select data-f="check" aria-label="${tr('做完怎么确认')}">${CHECKS.map(([v, label]) => `<option value="${v}" ${v === checkOf(n) ? 'selected' : ''}>${tr(label)}</option>`).join('')}</select></div>
      ${caps.imageOutput || n.image ? `<label><input type="checkbox" data-f="image" ${n.image ? 'checked' : ''}>${tr('要画一张图')}</label>` : ''}
      ${p ? `${caps.browser || n.browser ? `<label><input type="checkbox" data-f="browser" ${n.browser ? 'checked' : ''}>${tr('可以用 Chrome（每次先问你）')}</label>` : ''}${deps.mcpPicker(n.provider, n.mcpServers)}` : ''}
      <div class="live"></div>`
  }
  function drawSeat() {
    const id = flow.supervisor ?? ''
    q('[data-supervisor]').innerHTML = `<option value="">${tr('把 AI 拖到这里')}</option>${deps.getProviders().map(a => `<option value="${esc(a.id)}" ${a.id === id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}`
    q('[data-seat] .dot').className = `dot ${id}`
    q('[data-seat] .dot').hidden = !id
    q('[data-seat-tune]').innerHTML = id ? deps.tuner(id, flow.supervisorTune) : ''
    q('[data-seat]').classList.toggle('none', !id)
    const approval = q('[data-approval]')
    approval.hidden = !id
    approval.value = flow.approval ?? 'ask'
    approval.title = { ask: tr('监工先把流程排到画布上，你看过点开始才开始'), auto: tr('监工改好流程就直接开始，有问题要问时才等你'), step: tr('每个任务检查完都停下来，等你点确认再做下一个') }[approval.value]
  }
  const place = (el, n) => { el.style.transform = `translate(${n.x}px,${n.y}px)` }
  function draw() {
    const focus = nodesEl.contains(document.activeElement) && [document.activeElement.closest('.node').dataset.node, document.activeElement.dataset.f]
    nodesEl.innerHTML = ''
    for (const n of flow.nodes) {
      const el = document.createElement('div')
      el.className = 'node'; el.dataset.node = n.id; el.style.width = `${W}px`
      el.innerHTML = nodeHtml(n)
      place(el, n)
      nodesEl.append(el)
    }
    if (focus?.[1]) nodesEl.querySelector(`[data-node="${focus[0]}"] [data-f="${focus[1]}"]`)?.focus()
    q('.blank').hidden = flow.nodes.length > 0
    drawSeat()
    drawWires()
    live()
  }
  const move = () => {
    layer.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.k})`
    canvas.style.backgroundPosition = `${view.x}px ${view.y}px`
    canvas.style.backgroundSize = `${24 * view.k}px ${24 * view.k}px`
  }
  function fit() {
    const box = canvas.getBoundingClientRect(), els = [...nodesEl.children]
    if (!els.length) view = { x: 40, y: 40, k: 1 }
    else {
      const xs = flow.nodes.map(n => n.x), ys = flow.nodes.map(n => n.y)
      const x0 = Math.min(...xs), y0 = Math.min(...ys)
      const w = Math.max(...xs) + W - x0, h = Math.max(...flow.nodes.map((n, i) => n.y + els[i].offsetHeight)) - y0
      const k = Math.max(.3, Math.min(1, (box.width - 80) / w, (box.height - 150) / h))
      view = { k, x: Math.max(40, (box.width - w * k) / 2) - x0 * k, y: Math.max(30, (box.height - 90 - h * k) / 2) - y0 * k }
    }
    move()
  }

  // 结果面板打开后画布变窄，把选中的任务移回看得见的地方
  function reveal(id) {
    const r = nodesEl.querySelector(`[data-node="${id}"]`).getBoundingClientRect(), c = canvas.getBoundingClientRect(), gap = 24
    if (r.right > c.right - gap) view.x -= r.right - c.right + gap
    if (r.left < c.left + gap) view.x += c.left + gap - r.left
    if (r.bottom > c.bottom - 90) view.y -= r.bottom - c.bottom + 90 // 底下有工具条
    if (r.top < c.top + gap) view.y += c.top + gap - r.top
    move()
  }

  // 运行时的状态直接显示在任务方块上；不重画方块，正在打的字不受影响
  const seenAsks = new Set()
  function live() {
    if (!flow || root.hidden) return
    const t = turn()
    // 有任务要问用户、要用网页：自动打开对话框，让用户看到
    for (const s of t?.steps ?? []) for (const a of s.asks ?? []) if (!seenAsks.has(a.id)) { seenAsks.add(a.id); selected = s.id; showPanel() }
    for (const el of nodesEl.children) {
      const s = t?.steps.find(s => s.id === el.dataset.node)
      el.dataset.status = s?.asks?.length ? 'waiting' : s?.status ?? ''
      el.classList.toggle('selected', selected === el.dataset.node)
      const box = el.querySelector('.live')
      const peek = s?.status === 'error' ? statusText(s.error) : s?.text
      const html = !s ? '' : `<div class="top"><div class="who ${s.status}">${deps.status(s)}</div>${
        s.text || s.error || s.history || s.asks?.length || s.trace?.length ? `<button type="button" data-show>${s.asks?.length ? (s.asks.some(a => a.questions) ? tr('去回答') : tr('查看请求')) : s.status === 'waiting' ? tr('查看并确认') : s.status === 'running' ? tr('看过程') : tr('看结果')}</button>` : ''}</div>${
        s.files?.length ? deps.thumbs(s.files) : peek ? `<p class="peek ${s.status === 'error' ? 'error' : ''}">${esc(peek.replace(/[*#`>|]/g, '').replace(/\s+/g, ' ').slice(0, 80))}</p>` : ''}`
      if (box._html !== html) { box._html = html; box.innerHTML = html }
    }
    // 结果正往哪个任务送，那条线就流动
    const at = id => t?.steps.find(s => s.id === id)?.status
    ;[...q('.wires g').children].forEach((p, i) => p.classList.toggle('flowing', at(flow.edges[i]?.to) === 'running'))
    const busy = t?.status === 'running', mode = modeOf(t)
    const b = q('[data-run]')
    b.textContent = busy ? tr('停止') : mode === 'brief' ? tr('回复监工') : mode === 'follow' ? tr('交给监工') : t && ['error', 'cancelled'].includes(t.status) ? tr('重新运行') : flow.supervisor ? tr('先和监工梳理') : tr('运行')
    b.classList.toggle('primary', !busy)
    q('[data-fresh]').hidden = !['brief', 'follow'].includes(mode)
    text.placeholder = mode === 'brief' ? tr('回答监工的问题，或者补充要求') : mode === 'follow' ? tr('告诉监工要跳过、增加、改派或重做哪些任务') : flow.placeholder || tr('这次的整体需求（可不填，每个任务都会看到）')
    const watching = t?.brief || t?.report || t?.supervisor
    q('[data-do=watch]').hidden = !watching
    const checking = t?.steps.filter(s => s.status === 'running' && s.progress?.startsWith('监工'))
    q('[data-watch]').textContent = !watching ? (flow.supervisor ? tr('先梳理需求，再检查每个任务') : tr('可不选'))
      : t.phase === 'brief' ? (t.status === 'waiting' ? tr('等你确认需求') : t.status === 'running' ? tr('正在梳理需求') : '')
      : checking.length ? `${tr('正在检查「')}${checking.map(s => s.title).join(english ? '”, “' : '」「')}${english ? '”' : '」'}` : t.report?.status === 'running' ? tr('正在写总结') : ''
    const s = t?.steps.find(s => s.id === selected)
    q('[data-title]').textContent = s ? s.title : flow.supervisor || watching ? tr('和监工的对话') : tr('这次要做什么')
    q('[data-do=back]').hidden = !s
    drawer.dataset.turn = t?.id ?? ''
    const html = s ? deps.renderStep(t, s)
      : watching ? `<p class="mine">${esc(t.text)}</p>${deps.chips(t.files)}${deps.renderSupervisor(t)}`
      : `<p class="hint">${flow.supervisor ? tr('在下面说说你想做什么。监工会先和你梳理清楚，你同意后才开始。') : tr('在下面写这次的整体需求，然后运行。点任务上的「看结果」，内容会显示在这里。')}</p>`
    if (result._html !== html) { result._html = html; deps.replace(result, html) }
  }

  // ---------- 拖动 ----------

  const world = e => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left - view.x) / view.k, y: (e.clientY - r.top - view.y) / view.k } }
  const nodeAt = e => document.elementFromPoint(e.clientX, e.clientY)?.closest('.node')
  const drag = (e, onMove, onEnd) => { e.preventDefault(); track(e, onMove, onEnd) }
  const mark = el => { for (const n of nodesEl.children) n.classList.toggle('target', n === el) }

  function addNode(provider, at) {
    const n = { id: uid(), title: `${tr('任务')} ${flow.nodes.length + 1}`, prompt: '', provider: provider || null, x: Math.round(at.x), y: Math.round(at.y), image: false, check: 'auto', confirm: false, browser: false, mcpServers: [] }
    flow.nodes.push(n)
    commit()
    nodesEl.querySelector(`[data-node="${n.id}"]`).classList.add('born')
    nodesEl.querySelector(`[data-node="${n.id}"] textarea`).focus({ preventScroll: true })
  }
  // 换了一家，模型和强度跟着换成那家的
  function seatTo(id) { if (id !== flow.supervisor) flow.supervisorTune = undefined; flow.supervisor = id; commit() }
  function assign(id, provider) {
    const n = byId(id), caps = provider ? deps.provider(provider).capabilities : {}
    n.provider = provider || null
    n.model = n.effort = undefined
    // 换成做不到的 AI 时，去掉它不支持的选项
    if (!caps.imageOutput) n.image = false
    if (!caps.browser) n.browser = false
    // 两家配置的 MCP 不一样，只留新的这家也有的
    const has = new Set((provider ? deps.provider(provider).mcpServers ?? [] : []).map(m => m.id))
    n.mcpServers = n.mcpServers.filter(m => has.has(m))
    commit()
  }
  function connect(from, to) {
    if (from === to || flow.edges.some(e => e.from === from && e.to === to)) return
    const todo = [to], seen = new Set()
    while (todo.length) {
      const id = todo.pop()
      if (id === from) return deps.notice(tr('这样连会绕成一个圈，后面的任务不能反过来连到前面'))
      if (!seen.has(id)) { seen.add(id); todo.push(...flow.edges.filter(e => e.from === id).map(e => e.to)) }
    }
    deps.notice('')
    flow.edges.push({ from, to })
    commit()
  }

  root.addEventListener('pointerdown', e => {
    if (e.button !== 0) return
    const chip = e.target.closest('[data-chip]')
    if (chip) {
      const id = chip.dataset.chip, seat = q('[data-seat]')
      return dragChip(e, chip, {
        hover(el) { mark(id ? el?.closest('.node') : null); seat.classList.toggle('target', Boolean(id && el?.closest('[data-seat]'))) },
        onDrop(el, ev) {
          const hit = el?.closest('.node')
          if (id && el?.closest('[data-seat]')) seatTo(id)
          else if (hit && id) assign(hit.dataset.node, id)
          else if (!hit && canvas.contains(el) && !el.closest('.palette')) { const p = world(ev); addNode(id, { x: p.x - W / 2, y: p.y - PORT_Y }) }
        },
      })
    }
    if (!canvas.contains(e.target)) return
    const el = e.target.closest('.node'), port = e.target.closest('.port')
    if (port) {
      const n = byId(el.dataset.node), back = port.classList.contains('in'), draft = q('.draft')
      return drag(e, ev => {
        draft.setAttribute('d', back ? path(world(ev), tip(into(n))) : path(outOf(n), world(ev)))
        const hit = nodeAt(ev); mark(hit !== el ? hit : null)
      }, (ev, ok) => {
        draft.removeAttribute('d'); mark(null)
        const hit = ok && nodeAt(ev)?.dataset.node
        if (hit) back ? connect(hit, n.id) : connect(n.id, hit)
      })
    }
    // 名字平时按住就是拖动，双击才改
    if (e.target.closest('.palette')) return
    if (e.target.closest('input:not([data-f=title][readonly]), textarea, select, button, label, summary, a')) return
    document.activeElement?.blur()
    if (el) {
      const n = byId(el.dataset.node), from = world(e), x = n.x, y = n.y
      el.classList.add('moving')
      return drag(e, ev => { const p = world(ev); n.x = Math.round(x + p.x - from.x); n.y = Math.round(y + p.y - from.y); place(el, n); drawWires() },
        () => { el.classList.remove('moving'); commit(false) })
    }
    const { x, y } = view
    drag(e, ev => { view.x = x + ev.clientX - e.clientX; view.y = y + ev.clientY - e.clientY; move() }, () => {})
  })
  canvas.addEventListener('wheel', e => {
    if (e.target.matches('textarea') && document.activeElement === e.target && !e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    if (e.ctrlKey || e.metaKey) {
      const p = world(e), k = Math.min(1.6, Math.max(.3, view.k * Math.exp(-e.deltaY * .01)))
      view.x += p.x * (view.k - k); view.y += p.y * (view.k - k); view.k = k
    } else { view.x -= e.deltaX; view.y -= e.deltaY }
    move()
  }, { passive: false })

  // ---------- 编辑 ----------

  const rename = el => { el.readOnly = false; el.focus(); el.select() }
  nodesEl.addEventListener('dblclick', e => { if (e.target.matches('[data-f=title][readonly]')) rename(e.target) })
  nodesEl.addEventListener('keydown', e => {
    if (!e.target.matches('[data-f=title]') || e.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter') { e.preventDefault(); e.target.readOnly ? rename(e.target) : e.target.blur() }
    if (e.key === 'Escape' && !e.target.readOnly) e.target.blur()
  })
  nodesEl.addEventListener('focusout', e => { if (e.target.matches('[data-f=title]')) e.target.readOnly = true })

  root.addEventListener('input', e => {
    if (e.target.matches('[data-name]')) { flow.name = e.target.value; return }
    const f = e.target.dataset.f, n = f && byId(e.target.closest('.node').dataset.node)
    if (f === 'title' || f === 'prompt') n[f] = e.target.value
    // 打字时先标记要保存，真正的撤销点在离开输入框时才记
    if (f === 'title' || f === 'prompt') { dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(() => save().catch(err => deps.notice(err.message)), 800) }
  })
  root.addEventListener('change', e => {
    if (e.target.matches('[data-flows]')) return e.target.value && deps.openFlow(e.target.value)
    if (e.target.matches('[data-name]')) return commit(false)
    if (e.target.matches('[data-supervisor]')) return seatTo(e.target.value || null)
    if (e.target.matches('[data-approval]')) { flow.approval = e.target.value; return commit() }
    const picker = e.target.closest('.node [data-mcp]')
    if (picker) {
      const n = byId(picker.closest('.node').dataset.node)
      n.mcpServers = [...picker.querySelectorAll('input:checked')].map(i => i.value)
      picker.querySelector('summary').textContent = deps.mcpLabel(n.provider, n.mcpServers)
      return commit(false)
    }
    const { tune } = e.target.dataset
    if (tune) {
      const el = e.target.closest('.node')
      if (el) byId(el.dataset.node)[tune] = e.target.value
      else flow.supervisorTune = { ...flow.supervisorTune, [tune]: e.target.value }
      return commit(false)
    }
    const f = e.target.dataset.f
    if (!f) return
    const n = byId(e.target.closest('.node').dataset.node)
    if (f === 'provider') return assign(n.id, e.target.value)
    if (['image', 'browser'].includes(f)) n[f] = e.target.checked
    if (f === 'check') { n.check = e.target.value; n.confirm = n.check === 'me' }
    if (f === 'image' && n.image) { n.check = 'me'; n.confirm = true }
    commit(f === 'image')
    if (f === 'title') drawWires()
  })
  root.addEventListener('click', e => {
    const b = e.target.closest('button')
    if (!b) return
    if (b.dataset.chip !== undefined) {
      const r = canvas.getBoundingClientRect(), i = flow.nodes.length % 6
      return addNode(b.dataset.chip, { x: (r.width / 2 - view.x) / view.k - W / 2 + i * 24, y: (r.height / 3 - view.y) / view.k + i * 24 })
    }
    if (b.dataset.cut) { flow.edges.splice(Number(b.dataset.cut), 1); return commit() }
    if (b.dataset.remove !== undefined) {
      const { node } = b.closest('.node').dataset
      flow.nodes = flow.nodes.filter(n => n.id !== node)
      flow.edges = flow.edges.filter(x => x.from !== node && x.to !== node)
      return commit()
    }
    if (b.dataset.show !== undefined) { selected = b.closest('.node').dataset.node; showPanel(); live(); return reveal(selected) }
    const what = b.dataset.do
    if (what === 'back') { selected = null; live() }
    if (what === 'side') { panel.side = panel.side === 'right' ? 'left' : 'right'; keepPanel() }
    if (what === 'hide') { panel.closed = true; keepPanel() }
    if (what === 'unhide') { panel.closed = false; keepPanel(); text.focus() }
    if (what === 'watch') { selected = null; showPanel(); live() }
    if (what === 'fit') fit()
    if (what === 'undo') undoLast()
    if (what === 'delete' && confirm(flow.builtin ? tr('还原成自带的样子？你在这个流程上的改动会丢掉。') : `${tr('删除「')}${flow.name}${english ? '”?' : '」？'}`)) {
      clearTimeout(saveTimer); dirty = false
      const { id } = flow
      deps.attempt(async () => { await saving.catch(() => {}); await deps.api(`/api/flows/${id}/delete`, {}); await deps.onDelete(id) })
    }
  })
  function undoLast() {
    if (!undo.length) return
    const prev = undo.pop()
    Object.assign(flow, JSON.parse(prev))
    q('[data-name]').value = flow.name
    snapshot = '' ; commit(); undo.pop()
    q('[data-do=undo]').disabled = !undo.length
  }
  root.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !e.shiftKey && !e.target.matches('input, textarea')) { e.preventDefault(); undoLast() }
  })
  const text = q('.run textarea')
  text.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); if (turn()?.status !== 'running') q('.run').requestSubmit() }
  })
  let starting = false
  q('.run').addEventListener('submit', async e => {
    e.preventDefault()
    if (starting) return
    starting = true
    await deps.attempt(async () => {
      const t = turn(), mode = e.submitter?.dataset.fresh !== undefined ? 'new' : modeOf(t)
      if (mode === 'stop') return deps.stop()
      await save()
      const key = runKey
      if (mode === 'new') await deps.start(flow.id, text.value, key)
      else await deps.reply(t, mode === 'brief' ? 'brief' : 'followup', text.value, key)
      drafts.delete(key)
      if (key !== runKey) return
      selected = null
      text.value = ''
    })
    starting = false
    live()
  })

  const drawTray = () => { q('[data-run-tray]').innerHTML = deps.attach.tray(runKey) }
  return {
    live, drawTray,
    get runKey() { return runKey },
    get busy() { return starting },
    flush: () => save(), // 开始前把还没存的改动存上，服务器按画布上的样子跑
    refresh() { if (flow) draw() }, // 外接工具变了，重画卡片
    // 监工改了流程：换成服务器上的新版本，原来的放进撤销里。用户正在改、还没存的不动
    adopt(f) {
      if (!flow || f.id !== flow.id || dirty) return
      const next = { ...flow, ...structuredClone(f) }, was = snapshot
      flow = next
      const now = JSON.stringify(data())
      if (now === was) return
      undo.push(was); snapshot = now
      q('[data-do=undo]').disabled = false
      draw()
    },
    get flowId() { return flow?.id },
    open(f, key, carry) {
      runKey = key
      q('.run').dataset.drop = key
      text.dataset.attach = key
      result.innerHTML = ''
      result._html = null
      result.scrollTop = 0
      flow = structuredClone(f); undo = []; selected = null; dirty = false
      snapshot = JSON.stringify(data())
      root.hidden = false
      q('[data-name]').value = flow.name
      q('[data-saved]').textContent = ''
      q('[data-do=undo]').disabled = true
      q('[data-run-pick]').innerHTML = deps.attach.button(key)
      drawTray()
      text.value = carry || drafts.get(key) || ''
      text.placeholder = flow.placeholder || tr('这次的整体需求（可不填，每个任务都会看到）')
      if (carry) showPanel()
      q('[data-chips]').innerHTML = deps.getProviders().map(p => `<button type="button" class="chip" data-chip="${esc(p.id)}"><i class="dot ${esc(p.id)}"></i>${esc(p.name)}</button>`).join('')
      q('[data-flows]').innerHTML = `<option value="">${tr('换一个流程')}</option>${deps.getFlows().filter(x => x.id !== flow.id).map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}`
      q('[data-flows]').hidden = deps.getFlows().length < 2
      drawDelete()
      drawPanel()
      draw()
      fit()
    },
    async close() {
      if (!flow) return
      document.activeElement?.blur() // 触发还没提交的修改
      await save()
      if (text.value) drafts.set(runKey, text.value)
      else drafts.delete(runKey)
      root.hidden = true; flow = null; runKey = ''
    },
  }
}
