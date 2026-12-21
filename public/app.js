import { tr, english, localizeFlows, statusText } from './i18n.js'
import { chips, createAttach } from './attach.js'
import { dragChip } from './drag.js'
import { createEditor } from './editor.js'
import { esc, markdown } from './markdown.js'
import * as motion from './motion.js'

const $ = s => document.querySelector(s)
document.documentElement.lang = english ? 'en' : 'zh-CN'
for (const el of document.querySelectorAll('#new, #flows, #title, #send, .modes span, #restart b, #restart p')) {
  el.textContent = tr(el.textContent)
}
for (const el of document.querySelectorAll('[aria-label]')) el.setAttribute('aria-label', tr(el.getAttribute('aria-label')))
const language = $('#language')
language.value = english ? 'en' : 'zh'
language.onchange = () => attempt(async () => {
  const next = language.value
  language.value = english ? 'en' : 'zh'
  const draft = [...document.querySelectorAll('[data-attach], [data-k][type=text], textarea[data-k], #cwd')].some(el => el.value && el.value !== el.defaultValue) || document.querySelector('[data-tray]')
  if (draft && !confirm(tr('切换语言会刷新页面，未发送的内容会丢失。继续吗？'))) return
  if (editor.flowId) await editor.close()
  localStorage.setItem('roundtable.language', next)
  location.reload()
})

const turnsEl = $('#turns'), scroll = $('#scroll'), textEl = $('#text')
const prefs = { mode: 'council', min: 2, max: 5, brief: true, mcp: {}, tune: {}, ...JSON.parse(localStorage.getItem('roundtable') || '{}') }
if (!['single', 'council'].includes(prefs.mode)) prefs.mode = 'council'
if (prefs.effort) { prefs.tune.codex ??= { effort: prefs.effort }; delete prefs.effort } // 以前只有 GPT 能选强度
const savePrefs = () => localStorage.setItem('roundtable', JSON.stringify(prefs))

let setup = { providers: [], flows: [] }, loaded = false
let ready = null // 查完本机有哪些 AI 之后才完成
let conv = null, source = null, conversations = []

async function api(path, body) {
  const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json()
  if (!res.ok) throw new Error(statusText(data.error) || tr('出错了'))
  if (path === '/api/setup') data.flows = localizeFlows(data.flows)
  if (path === '/api/flows' && !body) return localizeFlows(data)
  return data
}
const notice = msg => { for (const n of document.querySelectorAll('.notice')) n.textContent = statusText(msg) || '' }
const attempt = async fn => { try { notice(''); return await fn() } catch (err) { notice(err instanceof TypeError ? tr('连不上 Roundtable，请看看终端里它是否还在运行') : err.message) } }

const attach = createAttach({ api, notice, onChange(key) { if (key === 'main') $('#tray').innerHTML = attach.tray(key); else if (key === 'run') editor.drawTray(); else render() } })
$('#pick').innerHTML = attach.button('main')
// 小输入框：托盘、附件按钮
const withFiles = (key, row) => `<div data-drop="${key}">${attach.tray(key)}<div class="row">${row(attach.button(key))}</div></div>`

const provider = id => setup.providers.find(p => p.id === id) ?? { id, name: id }
const usable = p => p.found && p.loggedIn !== false
const chatting = t => Object.values(t?.chats ?? {}).flat().some(a => ['running', 'pending'].includes(a.status))
const busy = () => conv?.turns.at(-1)?.status === 'running' || Boolean(conv?.turns.some(chatting))

// ---------- 渲染一条消息 ----------

const dot = id => `<i class="dot ${esc(id)}"></i>`
const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s} ${tr('秒')}` : `${Math.floor(s / 60)} ${tr('分')} ${s % 60} ${tr('秒')}` }
function status(s) {
  if (s.status === 'running' && s.asks?.some(a => a.questions)) return `<span class="ask">${tr('等你回答')}</span>`
  if (s.status === 'running') return `<span>${esc(statusText(s.progress) || tr('正在想'))}</span><span data-since="${s.startedAt}">${clock(Date.now() - s.startedAt)}</span>`
  if (s.status === 'pending') return `<span>${tr('等待中')}</span>`
  if (s.status === 'cancelled') return `<span>${tr('已取消')}</span>`
  if (s.status === 'skipped') return `<span>${tr('没有运行')}</span>`
  if (s.status === 'waiting') return `<span class="ask">${tr('等你确认')}</span>`
  return s.endedAt && s.startedAt ? `<span>${clock(s.endedAt - s.startedAt)}</span>` : ''
}
const pics = (files, small) => files?.length ? `<div class="pics${small ? ' small' : ''}">${files.map(f => {
  const src = `/files/${conv.id}/${encodeURIComponent(f)}`
  return `<button type="button" data-view="${src}" aria-label="${tr('放大图片')}"><img src="${src}" alt="${tr('生成的图片')}"></button>`
}).join('')}</div>` : ''
const notes = s => `${s.error && s.status !== 'cancelled' ? `<p class="error">${esc(statusText(s.error))}</p>` : ''}${(s.warnings ?? []).map(w => `<p class="hint">${esc(statusText(w))}</p>`).join('')}`
// AI 做到一半缺信息，在这里直接填
const renderQuestions = (s, a) => `<div class="consent inquiry" data-k="${esc(a.id)}" data-inquiry="${esc(a.id)}" data-drop="${esc(a.id)}"><b>${esc(provider(s.provider).name)} ${tr('需要你补充')}</b>
  ${a.questions.map((q, i) => `<div class="inquiry-item"><label for="${esc(a.id)}-${i}">${esc(q.question)}</label>${q.why ? `<p class="hint">${esc(q.why)}</p>` : ''}
  ${q.options.length ? `<div class="options-row">${q.options.map(o => `<button type="button" data-option="${esc(o)}">${esc(o)}</button>`).join('')}</div>` : ''}
  <textarea rows="1" class="grow" id="${esc(a.id)}-${i}" data-k="${esc(a.id)}-${i}" data-attach="${esc(a.id)}" placeholder="${q.options.length ? tr('点上面的选项，或者自己写') : tr('写在这里')}" autocomplete="off"></textarea></div>`).join('')}
  ${attach.tray(a.id)}<div class="row"><button type="button" class="primary" data-inquire="send">${tr('填好了，继续')}</button>${attach.button(a.id)}<button type="button" data-inquire="skip">${tr('跳过，让它自己判断')}</button></div></div>`
const renderAsks = s => s.status !== 'running' ? '' : (s.asks ?? []).map(a => a.questions ? renderQuestions(s, a) : `<div class="consent"><b>${esc(provider(s.provider).name)} ${a.app ? `${tr('想在你的')} ${esc(a.app)} ${tr('里做这件事')}` : tr('想用你的 Chrome')}</b>
  ${a.page ? `<p class="hint">${tr('最近打开的网址：')}${esc(a.page)}</p>` : ''}<ol>${a.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>
  <div class="row"><button type="button" class="primary" data-answer="yes" data-ask="${esc(a.id)}">${tr('同意这一次')}</button><button type="button" data-answer="no" data-ask="${esc(a.id)}">${tr('不同意')}</button></div></div>`).join('')
// 思考和动作。进行中直接显示，做完收成一行
function renderTrace(s) {
  const live = s.status === 'running'
  // 提问用的格式不给用户看，问题会显示成填写框
  const list = (s.trace ?? []).map(x => x.kind === 'say' ? { ...x, text: x.text.replace(/<ask_user>[\s\S]*$/, '') } : x).filter(x => x.text.trim())
  if (!list.length) return ''
  const items = list.map(x => x.kind === 'do' ? `<p class="do">${esc(statusText(x.text))}</p>` : x.kind === 'note' ? `<p class="note">${esc(statusText(x.text))}</p>` : `<div class="md ${x.kind}">${markdown(x.text)}</div>`).join('')
  return live ? `<div class="trace live">${items}</div>` : `<details class="past"><summary>${tr('思考过程')}</summary><div class="trace">${items}</div></details>${list.filter(x => x.kind === 'note').map(x => `<p class="hint">${esc(statusText(x.text))}</p>`).join('')}`
}
// 占了多少窗口，到 85% 会自动压缩
const meter = s => s.usage ? `<span class="meter" title="${tr('这家 AI 的对话已用')} ${Math.round(s.usage.used / 1000)}${tr('k，共')} ${Math.round(s.usage.window / 1000)}${tr('k。到 85% 会自动压缩，然后接着做')}">${tr('对话已用')} ${Math.max(1, Math.round(s.usage.used / s.usage.window * 100))}%</span>` : ''
const bodyOf = (s, asks = true) => `${asks ? renderAsks(s) : ''}${renderTrace(s)}${pics(s.files)}${s.text && ['done', 'waiting'].includes(s.status) ? `<div class="md">${markdown(s.text)}</div>` : ''}${notes(s)}`
const who = (s, extra = '') => `<div class="who ${s.status}">${dot(s.provider)}<b>${esc(provider(s.provider).name)}</b>${s.effort ? `<span>${esc(tuneLabel(s.provider, s))}</span>` : ''}${extra}${status(s)}${meter(s)}</div>`
const retry = t => ['error', 'cancelled'].includes(t.status) ? `<div class="row"><button type="button" data-act="retry">${tr('重试')}</button></div>` : ''

// 字母换回名字
const named = (t, text) => String(text).replace(/(^|[^A-Za-z0-9])([A-J])(?![A-Za-z0-9])/g, (all, pre, l) => {
  const m = t.members.find(m => m.label === l)
  return m ? `${pre}${provider(m.provider).name}` : all
})

function renderMerge(t) {
  const r = t.merge.result
  const section = (title, items) => items.length ? `<section><h3>${title}</h3><ul>${items.join('')}</ul></section>` : ''
  const v = t.feedback?.length ?? 0
  const splits = r.disagreements.map((d, i) => {
    const chosen = t.decisions?.[i]
    const custom = chosen && !d.positions.some(p => p.view === chosen)
    return `<fieldset data-split="${i}"><legend>${esc(named(t, d.topic))}</legend>${d.positions.map((p, j) =>
      `<label class="pick"><input type="radio" name="${t.id}-${v}-${i}" value="${j}" ${p.view === chosen ? 'checked' : ''}><span>${esc(named(t, p.view))} <span class="from">${esc(named(t, p.from))}</span></span></label>`).join('')}
      <div class="row"><textarea rows="1" class="grow" data-k="${t.id}-own-${v}-${i}" placeholder="${tr('都不选，我来定')}" aria-label="${tr('自己的决定')}">${custom ? esc(chosen) : ''}</textarea><button type="button" data-own="${i}">${tr('就这么定')}</button></div></fieldset>`
  }).join('')
  const left = r.disagreements.length - Object.keys(t.decisions ?? {}).length
  // 选完或写完，可以把回应交给专家们再想一轮
  const again = isLast(t) && t.status === 'done' ? `<div class="rethink"><button type="button" class="primary" data-act="rethink">${tr('带着我的回应再讨论一轮')}</button><span class="hint">${tr('主持人会把你的选择和想法交给几位专家，他们重新想一轮，再出一份新的总结。不确定、想补充背景，也可以写在上面。')}</span></div>` : ''
  return `<div class="merge">
    <section class="advice"><h3>${tr('最终建议')}</h3><div class="md summary">${markdown(named(t, r.summary))}</div></section>
    ${r.disagreements.length ? `<section class="split"><h3>${english ? (left ? `${left} open decision${left === 1 ? '' : 's'}` : 'Decisions saved') : `分歧，${left ? `还有 ${left} 个等你拍板` : '都已拍板'}`}</h3>${splits}${again}</section>` : ''}
    ${section(tr('共识'), r.consensus.map(c => `<li>${esc(named(t, c))}</li>`))}
    ${section(tr('补充'), r.supplements.map(s => `<li>${esc(named(t, s.point))} <span class="from">${esc(named(t, s.from))}</span></li>`))}
  </div>`
}

// 主持人和监工共用：和用户梳理需求的对话
function renderBrief(t) {
  const b = t.brief, council = t.mode === 'council'
  const waiting = isLast(t) && t.phase === 'brief' && t.status === 'waiting'
  const talk = b.messages.map(m => m.from === 'user' ? `<p class="mine">${esc(m.text)}</p>${chips(m.files)}`
    : `<div class="md">${markdown(m.text)}${m.questions?.length ? `<p>${tr('想先问你：')}</p><ul>${m.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}</div>`).join('')
  // 议题很长，默认收起，只露第一行。用户点开后重画也保持打开（morph 不动 open）
  const peek = b.topic?.split('\n').map(l => l.replace(/^[#>*\-\s\d.、]+/, '').replace(/[*`]/g, '').trim()).find(Boolean) ?? ''
  const topic = b.topic ? `<details class="topic" data-k="${t.id}-topic"><summary><b>${council ? tr('准备发给大家的议题') : tr('准备交给流水线的需求')}</b><span class="peek">${esc(peek)}</span></summary><div class="md">${markdown(b.topic)}</div></details>` : ''
  const pending = (b.pending ? `<p class="mine">${esc(b.pending)}</p>${chips(b.given)}` : '') + (b.status === 'running' && b.draft ? `<div class="md drafting">${markdown(b.draft)}</div>` : '')
  const go = waiting ? withFiles(`${t.id}-brief`, pick => `<button type="button" class="primary" data-act="approve">${council ? tr('开始思考') : tr('可以，开始流程')}</button><textarea rows="1" class="grow" data-k="${t.id}-brief" data-attach="${t.id}-brief" data-brief placeholder="${tr('回答或补充')}" aria-label="${tr('回答或补充')}"></textarea>${pick}<button type="button" data-act="brief">${tr('发送')}</button>`) : ''
  return `${talk}${pending}${topic}${notes(b)}${go}`
}

// 每家一个聊天框：先是各轮发言，讨论完可以接着单独问它
function renderPane(t, m) {
  const rounds = t.rounds ?? [], done = Boolean(t.merge.result), chats = t.chats?.[m.label] ?? []
  const last = rounds.at(-1)?.answers.find(a => a.label === m.label)
  const now = (['running', 'pending'].includes(last?.status) ? last : chats.at(-1) ?? last) ?? { provider: m.provider, status: 'pending' }
  const talking = ['running', 'pending'].includes(now.status)
  const key = `${t.id}-${m.label}`
  // 追问记着是在第几轮之后问的；以前的没记，算在用户回应分歧之前
  const asked = i => chats.filter(a => (a.round ?? t.feedback?.[0]?.after ?? rounds.length) === i + 1)
  const said = a => `<p class="mine">${esc(a.question)}</p>${chips(a.given)}${bodyOf(a, false)}`
  const past = rounds.map((r, i) => {
    const a = r.answers.find(a => a.label === m.label), latest = i === rounds.length - 1 && !asked(i).length
    const title = (t.max > 1 ? `${tr('第')} ${i + 1}${english ? '' : ' 轮'}` : tr('回答')) + (r.rethink ? ` · ${tr('看了你的回应')}` : '')
    return (latest ? `${t.max > 1 ? `<p class="round">${title}</p>` : ''}${bodyOf(a, false)}` : `<details data-k="${key}-${i}"><summary>${title}</summary>${bodyOf(a)}</details>`) + asked(i).map(said).join('')
  }).join('')
  // 总结出来之后换一个 key，于是自动收起；用户自己打开的会保持打开
  return `<details class="pane" data-k="${key}-pane-${done ? 'done' : 'live'}" ${done ? '' : 'open'}>
    <summary>${who({ ...now, provider: m.provider })}</summary>
    <div class="pane-body" data-stick>${past}</div>${renderAsks(now)}
    ${done ? `<div class="pane-ask">${withFiles(`${key}-ask`, pick => `<textarea rows="1" class="grow" data-k="${key}-ask" data-attach="${key}-ask" data-chat placeholder="${tr('接着问')} ${esc(provider(m.provider).name)}" aria-label="${tr('接着问')} ${esc(provider(m.provider).name)}"></textarea>${pick}<button type="button" data-act="chat" data-member="${m.label}" ${talking ? 'disabled' : ''}>${tr('发送')}</button>`)}</div>` : ''}
  </details>`
}

function renderCouncil(t) {
  const briefing = t.phase === 'brief', rounds = t.rounds ?? [], last = rounds.at(-1), done = t.merge.result
  const err = t.error && t.status !== 'cancelled' && !(briefing && t.brief.error) ? `<p class="error">${esc(statusText(t.error))}</p>` : ''
  const again = isLast(t) ? retry(t) : ''
  const role = `<span class="role">${tr('主持人')}</span>`
  if (briefing) return `<section class="host">${who({ ...t.brief, provider: t.chair, status: t.status }, role)}${renderTrace(t.brief)}${renderBrief(t)}${err}${again}</section>`

  const host = t.merge.status !== 'pending' ? { ...t.merge, progress: tr('正在总结') }
    : { provider: t.chair, status: t.status === 'running' ? 'running' : 'cancelled', startedAt: last?.check.startedAt ?? last?.answers[0].startedAt, progress: last?.check.status === 'running' ? `${tr('第')} ${rounds.length} ${tr('轮说完了，正在交换意见')}` : `${tr('正在听第')} ${rounds.length || 1} ${tr('轮（最少')} ${t.min} ${tr('轮，最多')} ${t.max} ${tr('轮）')}` }
  const wait = last?.answers.filter(a => a.asks?.length)
  if (wait?.length) host.progress = `${wait.map(a => provider(a.provider).name).join(english ? ', ' : '、')} ${tr('在等你回答')}`
  const log = rounds.filter(r => r.check.result).map((r, i) => `<li><b>${tr('第')} ${i + 1}${english ? '' : ' 轮'}</b>　${esc(named(t, r.check.result.note))}${r.check.result.focus.length && rounds[i + 1] ? `<br><span class="hint">${tr('请大家回应：')}${esc(named(t, r.check.result.focus.join(english ? ' · ' : '；')))}</span>` : ''}</li>`).join('')
  const progress = log && (done ? `<details data-k="${t.id}-log"><summary>${english ? `Discussion log (${rounds.length})` : `每轮进展（共 ${rounds.length} 轮）`}</summary><ol class="log">${log}</ol></details>` : `<ol class="log">${log}</ol>`)
  const brief = t.brief ? `<details data-k="${t.id}-brief"><summary>${tr('和主持人的梳理')}</summary>${renderBrief(t)}</details>` : ''
  // 用户回应分歧前的总结，留着对照
  const earlier = (t.feedback ?? []).map((f, i) => `<details data-k="${t.id}-was-${i}" class="earlier"><summary>${english ? `Summary v${i + 1} and your reply` : `第 ${i + 1} 版总结和你的回应`}</summary><div class="md summary">${markdown(named(t, f.summary))}</div><h4>${tr('你的回应')}</h4><ul>${f.items.map(x => `<li><b>${esc(named(t, x.topic))}</b><br>${esc(x.choice)}</li>`).join('')}</ul></details>`).join('')
  // 主持人边写总结边显示，不用干等
  const drafting = !done && t.merge.status === 'running' && t.merge.draft
  const draft = drafting ? `<div class="merge drafting"><section class="advice"><h3>${tr('最终建议')}</h3><div class="md summary">${markdown(named(t, t.merge.draft))}</div></section></div>` : ''
  return `<section class="host ${done || drafting ? '' : 'small'}">${who(host, role)}${done ? renderMerge(t) : draft}${progress}${earlier}${brief}${err}${again}</section>
    ${done ? `<p class="hint panes-tip">${tr('点开一家，可以看它的全过程，也可以接着单独问它。')}</p>` : ''}<div class="panes">${t.members.map(m => renderPane(t, m)).join('')}</div>`
}

const reviewNote = r => r ? `<p class="review ${r.pass ? 'pass' : ''}">${tr('监工：')}${esc(r.comment)}</p>` : ''
function renderSupervisor(t) {
  const briefing = t.phase === 'brief'
  const slot = briefing ? t.brief : t.report ?? { status: t.status === 'running' ? 'running' : 'done', startedAt: t.steps.find(s => s.startedAt)?.startedAt, progress: tr('正在监工') }
  const log = t.steps.flatMap(s => [...(s.history ?? []), s].filter(h => h.review).map(h => `<li><b>${esc(s.title)}</b>　${h.review.pass ? tr('合格') : tr('没通过')}${english ? ' · ' : '：'}${esc(h.review.comment)}</li>`)).join('')
  return `<section class="host">${who({ ...slot, provider: t.supervisor }, `<span class="role">${tr('监工')}</span>`)}${briefing ? renderBrief(t) + (isLast(t) ? retry(t) : '')
    : `${t.report ? bodyOf(t.report) : ''}${log ? `<ul class="log">${log}</ul>` : `<p class="hint">${tr('任务做完一个，就检查一个。')}</p>`}${t.brief ? `<details data-k="${t.id}-brief"><summary>${tr('梳理后的需求')}</summary>${renderBrief(t)}</details>` : ''}`}</section>`
}

const isLast = t => t === conv.turns.at(-1)
function renderStep(t, s) {
  const next = t.edges.filter(e => e.from === s.id).map(e => t.steps.find(x => x.id === e.to))
  const waits = s.status === 'pending' && t.edges.filter(e => e.to === s.id).map(e => t.steps.find(x => x.id === e.from)).filter(p => p.status !== 'done')
  const key = `${t.id}-${s.id}`
  const history = s.history?.length ? `<details data-k="${key}-hist"><summary>${english ? `Previous versions (${s.history.length})` : `之前的 ${s.history.length} 版`}</summary>${s.history.map(h => `${pics(h.files, true)}${h.files?.length ? '' : `<div class="md">${markdown(h.text)}</div>`}${reviewNote(h.review)}`).join('<hr>')}</details>` : ''
  const form = first => withFiles(`${key}-fb`, pick => `${first}<textarea rows="1" class="grow" data-k="${key}-fb" data-attach="${key}-fb" data-feedback placeholder="${tr('哪里要改？')}" aria-label="${tr('修改意见')}"></textarea>${pick}<button type="button" data-act="revise">${tr('按意见重做')}</button>`)
  let controls = ''
  if (isLast(t) && s.status === 'waiting') controls = form(`<button type="button" class="primary" data-act="approve">${next.length ? `${tr('可以，交给')} ${esc([...new Set(next.map(n => provider(n.provider).name))].join(english ? ' and ' : ' 和 '))}` : tr('可以，完成')}</button>`)
  if (isLast(t) && s.status === 'done') controls = `<details data-k="${key}-redo"><summary>${next.length ? tr('回头改这个任务（后面的会跟着重做）') : tr('再改一下')}</summary>${form('')}</details>`
  return `<div class="step ${s.status}" data-step="${esc(s.id)}"><div class="who ${s.status}">${dot(s.provider)}<b>${esc(s.title)}</b><span>${esc(provider(s.provider).name)}</span>${waits?.length ? `<span>${tr('等「')}${esc(waits.map(w => w.title).join(english ? '”, “' : '」「'))}${tr('」完成')}</span>` : status(s)}</div>${bodyOf(s)}${reviewNote(s.review)}${history}${controls}</div>`
}
function renderPipeline(t) {
  const link = setup.flows.some(f => f.id === t.flowId) ? `<p class="hint"><button type="button" data-flow="${esc(t.flowId)}">${tr('在画布上看「')}${esc(t.name)}${english ? '”' : '」'}</button></p>` : ''
  return link + (t.supervisor ? renderSupervisor(t) : '') + (t.phase === 'brief' ? '' : t.steps.map(s => renderStep(t, s)).join('') + (isLast(t) ? retry(t) : ''))
}

function renderTurn(t, last) {
  const inner = t.mode === 'single' ? `${who(t.answers[0])}${bodyOf(t.answers[0])}${last ? retry(t) : ''}`
    : t.mode === 'council' ? renderCouncil(t) : renderPipeline(t)
  return `<p class="question">${esc(t.text)}</p>${chips(t.files)}${inner}`
}

// ---------- 更新页面：只重画变了的消息，保留输入到一半的字和展开状态 ----------

// 把 to 的内容搬到 from 上，没变的节点原样留着：正在点的按钮、滚动位置、选中的文字都不受影响
function morph(from, to) {
  const same = (a, b) => a && a.nodeName === b.nodeName && a.dataset?.k === b.dataset?.k && a.dataset?.step === b.dataset?.step
  let a = from.firstChild
  for (const b of [...to.childNodes]) {
    if (!same(a, b)) {
      // 后面有对得上的，说明中间这几个被删了；没有就是新加的
      let later = a
      if (b.dataset?.k) while (later && !same(later, b)) later = later.nextSibling
      else later = null
      if (!later) { from.insertBefore(b, a); continue }
      while (a !== later) { const next = a.nextSibling; a.remove(); a = next }
    }
    if (b.nodeType !== 1) { if (a.data !== b.data) a.data = b.data }
    else if (!a.isEqualNode(b)) {
      for (const { name } of [...a.attributes]) if (name !== 'open' && name !== 'style' && !b.hasAttribute(name)) a.removeAttribute(name)
      for (const { name, value } of b.attributes) if (name !== 'open' && a.getAttribute(name) !== value) { a.setAttribute(name, value); if (name === 'checked') a.checked = true }
      morph(a, b)
    }
    a = a.nextSibling
  }
  while (a) { const next = a.nextSibling; a.remove(); a = next }
}

function replace(el, html) {
  const inputs = {}
  for (const n of el.querySelectorAll('input[data-k], textarea[data-k]')) inputs[n.dataset.k] = n.value
  const focus = el.contains(document.activeElement) && document.activeElement.dataset.k
  const caret = focus && document.activeElement.selectionStart
  // 已经在看最新内容的聊天框，继续跟着往下走
  const stuck = new Set([...el.querySelectorAll('[data-stick]')].filter(atEnd))
  const next = document.createElement('div')
  next.innerHTML = html
  morph(el, next)
  for (const n of el.querySelectorAll('input[data-k], textarea[data-k]')) {
    if (inputs[n.dataset.k] && !n.value) n.value = inputs[n.dataset.k]
    fit(n)
    if (n.dataset.k === focus && document.activeElement !== n) { n.focus(); n.setSelectionRange(caret, caret) }
  }
  for (const n of el.querySelectorAll('[data-stick]')) if (stuck.has(n)) n.scrollTop = n.scrollHeight
}
// 输入框跟着字数长高。浏览器支持 field-sizing 的交给 CSS，不支持的（旧版 Safari）这里量高度
function fit(n) {
  if (!n.matches?.('textarea.grow') || CSS.supports('field-sizing', 'content')) return
  n.style.height = 'auto'
  n.style.height = `${n.scrollHeight + n.offsetHeight - n.clientHeight}px`
}
document.addEventListener('input', e => fit(e.target))
const atEnd = n => n.scrollHeight - n.scrollTop - n.clientHeight < 40

const slotsOf = t => [...(t.answers ?? []), ...(t.rounds ?? []).flatMap(r => r.answers), ...(t.steps ?? []), ...Object.values(t.chats ?? {}).flat()]
const asksOf = t => slotsOf(t).filter(s => s.status === 'running').flatMap(s => s.asks ?? [])
const renderKeys = t => [...asksOf(t).map(a => a.id), `${t.id}-brief`, ...(t.members ?? []).map(m => `${t.id}-${m.label}-ask`), ...(t.steps ?? []).map(s => `${t.id}-${s.id}-fb`)]
function render() {
  const turns = conv?.turns ?? []
  const bottom = atEnd(scroll), lastTurn = turns.at(-1)
  // 还没开始：输入框放在中间靠上；开始后挪到底部
  $('main').classList.toggle('fresh', !turns.length)
  $('#new').toggleAttribute('aria-current', !editor.flowId && !conv)
  // 和主持人梳理时，直接在主持人那里回答，免得在这里打字变成新问题
  $('#composer').hidden = Boolean(editor.flowId) || (lastTurn?.mode === 'council' && lastTurn.phase === 'brief' && lastTurn.status === 'waiting')
  $('#title').textContent = editor.flowId ? tr('流程画布') : conv?.title ?? tr('会议室')
  const asking = turns.flatMap(asksOf)
  document.title = asking.length ? `${asking.some(a => a.questions) ? tr('等你回答') : tr('等你同意')} · Roundtable` : conv?.title ? `${conv.title} · Roundtable` : 'Roundtable'
  if (!turns.length) {
    if (!turnsEl.querySelector('.empty')) { turnsEl.innerHTML = '<div class="empty"></div>'; renderOptions() }
  } else {
    turnsEl.querySelector('.empty')?.remove()
    const ids = new Set(turns.map(t => t.id))
    for (const el of [...turnsEl.children]) if (!ids.has(el.dataset.turn)) el.remove()
    turns.forEach((t, i) => {
      let el = turnsEl.querySelector(`[data-turn="${t.id}"]`), fresh = false
      if (!el) { el = document.createElement('article'); el.dataset.turn = t.id; turnsEl.append(el); fresh = true }
      const last = i === turns.length - 1
      const key = JSON.stringify([t, last, setup.flows.length, last || t.chats || t.merge ? renderKeys(t).map(attach.state) : 0])
      if (el._key !== key) {
        const played = motion.watch(el)
        el._key = key; replace(el, renderTurn(t, last))
        // 刚发出去的才浮现，翻看旧对话时直接显示
        if (!fresh) played(); else if (Date.now() - t.createdAt < 3000) motion.arrived(el)
      }
    })
  }
  renderFolder()
  renderSend()
  editor.live()
  if (bottom) scroll.scrollTop = scroll.scrollHeight
  // 新来的问题要让用户看见：展开所在的聊天框，滚过去
  if (!scroll.hidden) for (const a of asking) if (a.questions && !shown.has(a.id)) {
    const el = turnsEl.querySelector(`[data-inquiry="${a.id}"]`)
    if (!el) continue
    shown.add(a.id)
    for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true
    el.scrollIntoView({ block: 'nearest' })
  }
}
const shown = new Set()

function renderFolder() {
  const el = $('#folder')
  if (!conv) {
    if (!el.querySelector('input')) el.innerHTML = `<button type="button" data-folder="pick" title="${tr('选一个文件夹，也可以新建')}">${tr('选择文件夹')}</button><input id="cwd" aria-label="${tr('项目文件夹')}" placeholder="${tr('项目文件夹的完整路径（可选）')}" value="${esc(prefs.cwd ?? '')}">`
    return
  }
  const label = conv.cwd.includes('/data/workspace') ? tr('没有指定项目文件夹') : `${tr('项目：')}${conv.cwd}`
  if (el.firstChild?.dataset?.folder !== 'open') el.innerHTML = `<button type="button" data-folder="open" title="${tr('在访达中打开')}"></button>`
  if (el.firstChild.textContent !== label) el.firstChild.textContent = label
}
$('#folder').addEventListener('click', e => {
  const b = e.target.closest('[data-folder]')
  if (!b) return
  if (b.dataset.folder === 'open') return attempt(() => api(`/api/conversations/${conv.id}/folder`, {}))
  attempt(async () => {
    b.disabled = true; b.textContent = tr('请在弹出的窗口里选')
    try {
      const { path } = await api('/api/folder', { start: $('#cwd').value.trim(), english })
      if (path && $('#cwd')) { $('#cwd').value = prefs.cwd = path; savePrefs(); textEl.focus() }
    } finally { b.disabled = false; b.textContent = tr('选择文件夹') }
  })
})
function renderSend() {
  const b = $('#send')
  b.textContent = busy() ? tr('停止') : tr('发送')
  b.classList.toggle('primary', !busy())
  $('#composer').classList.toggle('busy', busy())
}

function renderList() {
  $('#list').innerHTML = conversations.map(c => `<div class="chat-row"><button type="button" data-open="${c.id}" title="${esc(c.title)}" ${c.id === conv?.id ? 'aria-current="true"' : ''}>${esc(c.title)}</button><button type="button" class="del" data-del="${c.id}" aria-label="${tr('删除「')}${esc(c.title)}${english ? '”' : '」'}" title="${tr('删除')}">×</button></div>`).join('')
}

const mcpOf = id => provider(id).mcpServers ?? []
function mcpLabel(id, chosen) {
  const names = chosen.map(c => mcpOf(id).find(m => m.id === c)?.name ?? c)
  return `${tr('外接工具：')}${names.length ? names.join(english ? ', ' : '、') : tr('不用')}`
}
const mcpPicker = (id, chosen) => {
  const all = [...mcpOf(id), ...chosen.filter(c => !mcpOf(id).some(m => m.id === c)).map(c => ({ id: c, name: `${c}${tr('（没有配置）')}` }))]
  return `<details class="mcp" data-mcp><summary>${esc(mcpLabel(id, chosen))}</summary><div>${all.map(m => `<label><input type="checkbox" value="${esc(m.id)}" ${chosen.includes(m.id) ? 'checked' : ''}><span>${esc(m.name)}${m.note ? `<small>${esc(statusText(m.note))}</small>` : ''}</span></label>`).join('')}<button type="button" data-tools="${esc(id)}">${tr('添加 Gmail 等服务')}</button></div></details>`
}

// 这家 AI 现在用的模型和强度：own 是任务自己选的，没选就用会议室里选的
function tuneOf(id, own) {
  const r = provider(id).capabilities?.reasoning, mine = prefs.tune[id]
  if (!r) return {}
  const pick = (all, key, fallback) => [own?.[key], mine?.[key]].find(v => v && Object.hasOwn(all ?? {}, v)) ?? fallback
  return { model: pick(r.models, 'model', r.defaultModel), effort: pick(r.efforts, 'effort', r.defaultEffort) }
}
const tunes = () => Object.fromEntries(setup.providers.filter(p => usable(p) && p.capabilities?.reasoning?.models).map(p => [p.id, tuneOf(p.id)]))
// 紧跟在 AI 名字后面的两个选择框。只有一个模型时不用选
function tuner(id, own) {
  const r = provider(id).capabilities?.reasoning
  if (!r?.models) return ''
  const { name } = provider(id), now = tuneOf(id, own)
  const box = (key, label, all) => `<select data-tune="${key}" aria-label="${esc(name)} ${english ? '' : '的'}${label}" title="${esc(name)} ${english ? '' : '的'}${label}">${Object.entries(all).map(([v, text]) => `<option value="${esc(v)}" ${v === now[key] ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`
  return (Object.keys(r.models).length > 1 ? box('model', tr('模型'), r.models) : '') + box('effort', tr('思考强度'), r.efforts)
}
const tuneLabel = (id, t) => { const r = provider(id).capabilities?.reasoning; return [r?.models?.[t.model], r?.efforts?.[t.effort] ?? t.effort].filter(Boolean).join(' ') }

function renderOptions() {
  const el = $('#options'), ready = setup.providers.filter(usable), meeting = prefs.mode === 'council'
  for (const r of document.querySelectorAll('[name=mode]')) r.checked = r.value === prefs.mode
  textEl.placeholder = meeting ? tr('写下问题、背景，还有你最在意什么') : tr('写下你的问题')
  const h = turnsEl.querySelector('.empty')
  if (h) h.innerHTML = meeting ? `<h2>${tr('今天想讨论什么？')}</h2><p>${tr('主持人先帮你理清问题，几家 AI 讨论后给出一份建议。')}</p>` : `<h2>${tr('想问什么？')}</h2><p>${tr('只问一家，直接回答。')}</p>`
  if (!loaded) { el.innerHTML = `<div class="ghost-field"></div><div class="ghost-field"></div><div class="ghost-field"></div><p class="cost">${tr('正在检查本机的 AI')}</p>`; return }
  const field = (name, body, cls = '') => `<div class="field ${cls}" ${cls === 'seat-field' ? 'data-seat' : ''}><span class="name">${name}</span><div class="set">${body}</div></div>`
  const pick = (name, label, value, items) => `<span class="pickone"><i class="dot ${esc(value ?? '')}"></i><select name="${name}" aria-label="${label}">${items.map(p => `<option value="${esc(p.id)}" ${p.id === value ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></span>`
  const toggle = (name, text) => `<label class="switch"><input type="checkbox" role="switch" name="${name}" ${prefs[name] ? 'checked' : ''}>${text}</label>`
  const wasOpen = el.querySelector('[data-mcp]')?.open
  if (!meeting) {
    const p = ready.find(p => p.id === prefs.provider) ?? ready[0]
    el.innerHTML = p ? field(tr('问谁'), `<span class="tuned" data-tuned="${esc(p.id)}">${pick('provider', tr('问谁'), p.id, ready)}${tuner(p.id)}</span>`)
      + field(tr('允许它做的事'), toggle('write', tr('改项目文件')) + (p.capabilities.browser ? toggle('browser', tr('用 Chrome，每次先问你')) : ''))
      + field(tr('外接工具'), mcpPicker(p.id, prefs.mcp[p.id] ?? [])) : `<p class="cost">${tr('没有找到能用的 AI')}</p>`
    if (wasOpen && p) el.querySelector('[data-mcp]').open = true
    $('#settings').textContent = p ? `${tr('问')} ${p.name} ${tuneLabel(p.id, tuneOf(p.id))}` : tr('设置')
    return
  }
  const on = new Set(prefs.participants ?? ready.map(p => p.id)), n = ready.filter(p => on.has(p.id)).length
  const chair = ready.find(p => p.id === prefs.chair) ?? ready[0]
  // 每轮每家一次；轮与轮之间主持人一次；最后总结一次；可能先梳理一次
  const calls = (r, checks) => r * n + checks + 1 + (prefs.brief ? 1 : 0)
  const lo = calls(prefs.min, prefs.min < prefs.max ? prefs.min : prefs.max - 1), hi = calls(prefs.max, prefs.max - 1)
  const num = (name, label) => `<select name="${name}" aria-label="${label}">${Array.from({ length: 10 }, (_, i) => `<option ${i + 1 === prefs[name] ? 'selected' : ''}>${i + 1}</option>`).join('')}</select>`
  el.innerHTML = field(tr('主持人'), pick('chair', tr('主持人'), chair?.id, ready), 'seat-field')
    + field(tr('参加讨论'), ready.map(p => `<span class="tuned" data-tuned="${esc(p.id)}"><label class="chip" data-ai="${esc(p.id)}" title="${tr('点一下参加或不参加，拖到左边可以当主持人')}"><input type="checkbox" name="participants" value="${esc(p.id)}" ${on.has(p.id) ? 'checked' : ''}><i class="dot ${esc(p.id)}"></i>${esc(p.name)}</label>${on.has(p.id) || p.id === chair?.id ? tuner(p.id) : ''}</span>`).join(''))
    + field(tr('讨论几轮'), `${num('min', tr('最少几轮'))}<span>${tr('到')}</span>${num('max', tr('最多几轮'))}<span>${english && prefs.max === 1 ? 'round' : tr('轮')}</span>`)
    + field(tr('开始之前'), toggle('brief', tr('先帮我理清问题')))
    + `<p class="cost ${n < 2 ? 'bad' : ''}">${n < 2 ? tr('至少选两家来讨论') : `${tr('这场会议会调用 AI')} ${lo === hi ? lo : `${lo} ${tr('到')} ${hi}`} ${tr('次，用的是你自己的订阅额度')}`}</p>`
  $('#settings').textContent = `${chair?.name ?? ''} ${english ? 'as host · ' : '主持，'}${prefs.min === prefs.max ? prefs.min : `${prefs.min} ${tr('到')} ${prefs.max}`} ${english && prefs.max === 1 ? 'round' : tr('轮')}`
}

// ---------- 数据 ----------

async function refreshList() { conversations = await api('/api/conversations'); renderList() }

function open(c) {
  source?.close()
  source = null
  conv = c
  $('#folder').textContent = ''
  turnsEl.innerHTML = ''
  render()
  renderList()
  setHash()
  if (!c) return
  const mine = source = new EventSource(`/api/conversations/${c.id}/events`)
  mine.onmessage = e => {
    if (mine !== source) return
    const was = conv.turns.at(-1)?.status
    conv = JSON.parse(e.data)
    render()
    if (was !== conv.turns.at(-1)?.status) refreshList().catch(() => {})
  }
}

async function ensureConv() {
  if (conv) return
  const cwd = $('#cwd')?.value.trim() ?? ''
  const c = await api('/api/conversations', { cwd })
  prefs.cwd = cwd; savePrefs()
  open(c)
}

async function submit() {
  await ready
  if (busy()) return api(`/api/conversations/${conv.id}/cancel`, {})
  const form = $('#composer')
  const pick = n => form.elements[n]?.value
  const body = { mode: prefs.mode, tune: tunes(), text: textEl.value }
  await attach.settle('main', body.text)
  if (!body.text.trim() && !attach.has('main')) return textEl.focus()
  if (prefs.mode === 'single') Object.assign(body, { provider: pick('provider'), write: form.elements.write.checked, browser: form.elements.browser?.checked, mcpServers: prefs.mcp[pick('provider')] ?? [] })
  if (prefs.mode === 'council') {
    body.participants = [...form.querySelectorAll('[name=participants]:checked')].map(n => n.value)
    body.chair = pick('chair')
    Object.assign(body, { min: prefs.min, max: prefs.max, brief: prefs.brief })
    if (body.participants.length < 2) throw new Error(tr('会议至少要选两家来讨论'))
  }
  const files = attach.take('main')
  try {
    await ensureConv()
    await api(`/api/conversations/${conv.id}/messages`, { ...body, files: files.ids })
  } catch (err) { files.put(); throw err }
  textEl.value = ''
  scroll.scrollTop = scroll.scrollHeight
}

// ---------- 事件 ----------

let sending = false
$('#composer').addEventListener('submit', async e => {
  e.preventDefault()
  if (sending) return
  sending = true
  await attempt(submit)
  sending = false
})
textEl.addEventListener('keydown', e => {
  // isComposing：输入法选字时的回车不能当成发送
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    if (!busy()) $('#composer').requestSubmit()
  }
})
// 在下拉框上按回车是打开菜单，不是发送
$('#composer').addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('select')) { e.preventDefault(); e.target.showPicker?.() }
})
$('#composer').addEventListener('change', e => {
  const { name, value, checked, type } = e.target
  const picker = e.target.closest('[data-mcp]'), tuned = e.target.dataset.tune
  if (tuned) {
    const id = e.target.closest('[data-tuned]').dataset.tuned
    prefs.tune[id] = { ...prefs.tune[id], [tuned]: value } // 只记用户改过的，没改的跟着默认走
    savePrefs(); renderOptions()
    return document.querySelector(`#options [data-tuned="${id}"] [data-tune="${tuned}"]`)?.focus()
  }
  if (picker) {
    const id = $('#composer').elements.provider.value
    prefs.mcp[id] = [...picker.querySelectorAll('input:checked')].map(n => n.value)
    savePrefs()
    picker.querySelector('summary').textContent = mcpLabel(id, prefs.mcp[id])
    return
  }
  if (!name) return
  if (name === 'participants') prefs.participants = [...document.querySelectorAll('[name=participants]:checked')].map(n => n.value)
  else if (name === 'min' || name === 'max') {
    prefs[name] = Math.min(10, Math.max(1, Math.round(Number(value)) || 1))
    // 最少不能超过最多，另一个跟着动
    if (name === 'min') prefs.max = Math.max(prefs.max, prefs.min); else prefs.min = Math.min(prefs.min, prefs.max)
  } else prefs[name] = type === 'checkbox' ? checked : value
  savePrefs()
  renderOptions()
  if (name === 'mode') motion.modeChanged()
  document.querySelector(`#composer [name="${name}"]${['mode', 'participants'].includes(name) ? `[value="${value}"]` : ''}`)?.focus()
})
$('#composer').addEventListener('pointerdown', e => {
  const chip = e.target.closest('[data-ai]')
  if (!chip || e.button !== 0) return
  const seat = () => $('#options [data-seat]')
  dragChip(e, chip, {
    hover: el => seat()?.classList.toggle('target', Boolean(el?.closest('[data-seat]'))),
    onDrop(el) { if (el?.closest('#options [data-seat]')) { prefs.chair = chip.dataset.ai; savePrefs(); renderOptions() } },
  })
})
$('#settings').addEventListener('click', () => $('#settings').setAttribute('aria-expanded', $('#composer').classList.toggle('open')))
$('#new').addEventListener('click', () => attempt(async () => { await leaveEditor(); open(null); textEl.focus() }))
$('#list').addEventListener('click', e => {
  const del = e.target.closest('[data-del]')?.dataset.del
  if (del) {
    const c = conversations.find(c => c.id === del)
    if (confirm(`${tr('删除「')}${c?.title}${english ? '”? ' : '」？'}${['running', 'pending'].includes(c?.status) ? tr('它还在进行，会先停下来。') : ''}${tr('聊天记录和里面生成的图片都会删掉，不能恢复。')}`)) attempt(async () => {
      await api(`/api/conversations/${del}/delete`, {})
      if (conv?.id === del) open(null)
      await refreshList()
    })
    return
  }
  const id = e.target.closest('[data-open]')?.dataset.open
  if (id) attempt(async () => { await leaveEditor(); openById(id) })
})
const openById = id => open({ id, title: conversations.find(c => c.id === id)?.title ?? '', cwd: conversations.find(c => c.id === id)?.cwd ?? '', turns: [] })

// ---------- 流程画布 ----------

const setHash = () => history.replaceState(null, '', editor.flowId ? `#flow/${editor.flowId}/${conv?.id ?? ''}` : `#${conv?.id ?? ''}`)
const editor = createEditor($('#editor'), {
  api, attempt, notice, provider, status, renderStep, renderSupervisor, tuner, mcpPicker, mcpLabel, replace,
  getProviders: () => setup.providers.filter(usable),
  getFlows: () => setup.flows, openFlow: id => openFlow(id),
  thumbs: files => pics(files, true),
  getTurn: id => { const t = conv?.turns.at(-1); return t?.flowId === id ? t : null },
  stop: () => api(`/api/conversations/${conv.id}/cancel`, {}),
  attach, chips,
  async start(id, text) {
    await attach.settle('run', text)
    const files = attach.take('run')
    try {
      await ensureConv()
      await api(`/api/conversations/${conv.id}/messages`, { mode: 'pipeline', pipeline: id, tune: tunes(), text, files: files.ids })
    } catch (err) { files.put(); throw err }
    setHash()
  },
  onChange(flow) {
    const i = setup.flows.findIndex(f => f.id === flow.id)
    if (i < 0) setup.flows.push(flow); else setup.flows[i] = flow
    if (flow.builtin) flow.edited = true
    renderOptions()
  },
  async onDelete(id) {
    setup.flows = await api('/api/flows')
    const back = setup.flows.find(f => f.id === id)
    renderOptions()
    if (back) editor.open(back)
    else { await leaveEditor(); render() }
  },
})
function showEditor(flow) {
  if (!flow) return
  prefs.pipeline = flow.id; savePrefs(); renderOptions(); notice('')
  scroll.hidden = true
  $('#editor').hidden = false
  $('#composer').hidden = true // 先腾出地方，画布才能按真实大小摆卡片
  editor.open(flow)
  $('#flows').setAttribute('aria-current', 'true')
  motion.editorShown($('#editor'))
  render(); setHash()
}
async function leaveEditor() {
  if (!editor.flowId) return
  await editor.close()
  notice('')
  scroll.hidden = false
  $('#flows').removeAttribute('aria-current')
  render(); setHash()
}
const openFlow = id => attempt(async () => { await ready; if (editor.flowId) await editor.close(); showEditor(setup.flows.find(f => f.id === id)) })
const newFlow = () => attempt(async () => {
  await ready
  const flow = await api('/api/flows', { name: `${tr('流程')} ${setup.flows.length + 1}` })
  setup.flows.push(flow)
  if (editor.flowId) await editor.close()
  showEditor(flow)
})
$('#flows').addEventListener('click', async () => {
  if (editor.flowId || !await ready.then(() => true, () => false)) return
  const id = (setup.flows.find(f => f.id === prefs.pipeline) ?? setup.flows[0])?.id
  id ? openFlow(id) : newFlow()
})
document.addEventListener('click', e => {
  const b = e.target.closest('[data-flow], [data-newflow]')
  if (b) b.dataset.flow ? openFlow(b.dataset.flow) : newFlow()
})

const stepOf = el => el.closest('[data-step]')?.dataset.step
// 带附件的小输入框：取出文字和附件发出去，没发成功就放回去
async function sendRow(b, body, field) {
  const input = b.closest('.row').querySelector('[data-attach]'), key = input.dataset.attach, text = input.value
  const path = `/api/conversations/${conv.id}/turns/${b.closest('[data-turn]').dataset.turn}`
  await attempt(async () => {
    await attach.settle(key, text)
    if (!text.trim() && !attach.has(key)) return input.focus()
    const files = attach.take(key)
    const put = v => { for (const n of document.querySelectorAll(`[data-k="${CSS.escape(key)}"]:is(input, textarea)`)) if (!v || !n.value) { n.value = v; fit(n) } }
    put('')
    try { await api(path, { ...body, [field]: text, files: files.ids }) } catch (err) { put(text); files.put(); throw err }
  })
}
async function sendAnswers(form, skip) {
  const key = form.dataset.inquiry, inputs = [...form.querySelectorAll('.grow')], answers = inputs.map(n => n.value)
  const path = `/api/conversations/${conv.id}/turns/${form.closest('[data-turn]').dataset.turn}`, body = { type: 'answer', ask: key }
  await attempt(async () => {
    if (skip) return api(path, { ...body, skip })
    await attach.settle(key, answers.join('\n'))
    if (!answers.some(a => a.trim()) && !attach.has(key)) return inputs[0].focus()
    const files = attach.take(key)
    try { await api(path, { ...body, answers, files: files.ids }) } catch (err) { files.put(); throw err }
  })
}
const act = (el, body) => attempt(() => api(`/api/conversations/${conv.id}/turns/${el.closest('[data-turn]').dataset.turn}`, body))
$('main').addEventListener('click', e => {
  const b = e.target.closest('button')
  if (!b) return
  if (b.dataset.answer) { b.closest('.consent').querySelectorAll('button').forEach(x => { x.disabled = true }); return act(b, { type: 'answer', ask: b.dataset.ask, yes: b.dataset.answer === 'yes' }) }
  if (b.dataset.option) { const input = b.closest('.inquiry-item').querySelector('.grow'); input.value = b.dataset.option; fit(input); return input.focus() }
  if (b.dataset.inquire) return sendAnswers(b.closest('[data-inquiry]'), b.dataset.inquire === 'skip')
  if (b.dataset.view) { $('#viewer img').src = b.dataset.view; $('#viewer').showModal() }
  if (b.dataset.own) {
    // 自己写了就不算选上面的方案，把勾去掉
    if (b.previousElementSibling.value.trim()) for (const r of b.closest('fieldset').querySelectorAll('input[type=radio]')) r.checked = false
    act(b, { type: 'decide', index: Number(b.dataset.own), choice: b.previousElementSibling.value })
  }
  if (b.dataset.act === 'revise') sendRow(b, { type: 'revise', step: stepOf(b) }, 'feedback')
  else if (b.dataset.act === 'brief') sendRow(b, { type: 'brief' }, 'text')
  else if (b.dataset.act === 'chat') {
    b.closest('.pane').querySelector('.pane-body').scrollTop = 1e9
    sendRow(b, { type: 'chat', member: b.dataset.member, tune: tunes() }, 'text')
  } else if (b.dataset.act === 'rethink') {
    // 写了还没点「就这么定」的也一起带上
    const drafts = Object.fromEntries([...b.closest('.split').querySelectorAll('[data-split]')].map(f => [f.dataset.split, f.querySelector('.grow').value.trim()]).filter(([, v]) => v))
    act(b, { type: 'rethink', drafts })
  } else if (b.dataset.act) act(b, { type: b.dataset.act, step: stepOf(b) })
})
turnsEl.addEventListener('change', e => {
  if (e.target.type !== 'radio') return
  const index = Number(e.target.closest('[data-split]').dataset.split)
  const turn = conv.turns.find(t => t.id === e.target.closest('[data-turn]').dataset.turn)
  const own = e.target.closest('fieldset').querySelector('.grow')
  own.value = ''
  fit(own)
  act(e.target, { type: 'decide', index, choice: turn.merge.result.disagreements[index].positions[e.target.value].view })
})
$('main').addEventListener('keydown', e => {
  // 回车发送，Shift+回车换行
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229 || !e.target.matches('.grow')) return
  e.preventDefault()
  const form = e.target.closest('[data-inquiry]')
  if (form) { // 还有下一个问题就跳过去，最后一个才提交
    const inputs = [...form.querySelectorAll('.grow')], next = inputs[inputs.indexOf(e.target) + 1]
    return next ? next.focus() : sendAnswers(form)
  }
  e.target.closest('.row').querySelector('[data-own], [data-act=revise], [data-act=brief], [data-act=chat]')?.click()
})
$('#viewer').addEventListener('click', () => $('#viewer').close())

// ---------- 外接工具：说明是什么、哪来的，去哪里添加 ----------

const toolsEl = $('#tools')
function drawTools(id, state = '') {
  const p = provider(id), list = mcpOf(id), site = { claude: 'Claude', codex: 'ChatGPT' }[id] ?? p.name
  const rows = items => `<ul>${items.map(m => `<li><b>${esc(m.name)}</b><span>${esc(m.note ?? '')}</span></li>`).join('')}</ul>`
  const account = list.filter(m => m.account), local = list.filter(m => !m.account)
  toolsEl.innerHTML = `<form method="dialog"><h2 id="tools-title">${esc(p.name)} ${tr('的外接工具')}</h2>
    <p>${tr('外接工具（也叫 MCP）让 AI 能用别的软件和服务。默认都不用，勾选了才能用。')}</p>
    <h3>${tr('账号里的服务')}</h3>${account.length ? rows(account) : `<p class="hint">${tr('还没有连接')}</p>`}
    ${p.needLogin?.length ? `<p class="hint">${tr('登录过期，要重新连接：')}${esc(p.needLogin.join(english ? ', ' : '、'))}</p>` : ''}
    <p class="hint">${id === 'claude' ? tr('查看内容可以直接做。发送、修改、删除会先给你看，你同意才执行。') : tr('GPT 在后台没法先问你，所以只能查看，不能发送或修改。要发邮件、改日程，请交给 Claude。')}</p>
    ${p.connect ? `<ol><li><a href="${esc(p.connect)}" target="_blank" rel="noopener">${tr('打开')} ${esc(site)} ${tr('的添加页面')}</a>${tr('，找到 Gmail 或别的服务，按提示登录')}</li><li>${tr('回到这里，点「重新检查」')}</li></ol>` : ''}
    ${local.length ? `<h3>${tr('电脑上和自己配置的')}</h3>${rows(local)}` : ''}
    <div class="row"><button type="button" class="primary" data-recheck="${esc(id)}" ${state === 'busy' ? 'disabled' : ''}>${state === 'busy' ? tr('正在检查') : tr('重新检查')}</button><button>${tr('关闭')}</button><span class="hint" role="status">${state === 'busy' ? tr('大约半分钟') : esc(state)}</span></div></form>`
}
document.addEventListener('click', async e => {
  const open = e.target.closest('[data-tools]'), again = e.target.closest('[data-recheck]')
  if (open) { drawTools(open.dataset.tools); toolsEl.showModal() }
  if (!again) return
  const id = again.dataset.recheck, before = new Set(mcpOf(id).map(m => m.id))
  drawTools(id, 'busy')
  try {
    setup.providers = (await api('/api/detect', {})).providers
    const added = mcpOf(id).filter(m => !before.has(m.id)).map(m => m.name)
    drawTools(id, added.length ? `${tr('新连上了：')}${added.join(english ? ', ' : '、')}` : tr('没有发现新的'))
    renderOptions(); editor.refresh()
  } catch (err) { drawTools(id, err.message) }
})
// 后台重启过（一般是更新了），这个网页还是旧的：提示刷新一下
let serverStart
async function checkVersion() {
  try {
    const { startedAt } = await (await fetch('/api/version')).json()
    serverStart ??= startedAt
    if (startedAt === serverStart || !$('#reload').hidden) return
    $('#reload').innerHTML = `<span>${tr('Roundtable 更新了，刷新一下网页就能用上新功能')}</span><button type="button" class="primary" data-reload>${tr('刷新')}</button>`
    $('#reload').hidden = false
  } catch { /* 后台没开，下次再看 */ }
}
checkVersion()
setInterval(() => { if (!document.hidden) checkVersion() }, 30_000)
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion() })
document.addEventListener('click', e => { if (e.target.closest('[data-reload]')) location.reload() })

setInterval(() => { for (const n of document.querySelectorAll('[data-since]')) n.textContent = clock(Date.now() - n.dataset.since) }, 1000)

attempt(async () => {
  render()
  for (const r of document.querySelectorAll('[name=mode]')) r.checked = r.value === prefs.mode
  renderOptions()
  if (!location.hash.slice(1)) motion.intro()
  ready = Promise.all([api('/api/setup'), refreshList()]).then(([s]) => { setup = s; loaded = true; $('#restart').hidden = !s.stale })
  await ready
  $('#providers').innerHTML = setup.providers.map(p => `<div title="${esc(p.version ?? '')}">${dot(`${p.id}${usable(p) ? '' : ' off'}`)} ${esc(p.name)}${usable(p) ? (p.subscription ? ` ${tr('· Codex 订阅')}` : '') : `${english ? ' · ' : '：'}${esc(statusText(p.hint) ?? tr('不可用'))}`}</div>`).join('')
  renderOptions(); motion.optionsReady()
  const [, flowId, convId] = location.hash.match(/^#flow\/([^/]+)\/(.*)$/) ?? [null, null, location.hash.slice(1)]
  if (conversations.some(c => c.id === convId)) openById(convId)
  if (flowId) openFlow(decodeURIComponent(flowId))
})
