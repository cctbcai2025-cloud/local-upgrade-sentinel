// dsh-go native companion for dsh-upgrade-sentinel.
// Reads the shared plan/state from $DSH_HOME/dsh-upgrade-sentinel, and can trigger a manual watchdog run.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeFileSync, existsSync, readdirSync } from 'node:fs'

export const name = 'local-upgrade-sentinel'

const STATE_DIR = process.env.DSH_HOME
  ? join(process.env.DSH_HOME, 'dsh-upgrade-sentinel')
  : '/root/.dsh/dsh-upgrade-sentinel'

function readJson(file) {
  try { return JSON.parse(readFileSync(join(STATE_DIR, file), 'utf8')) } catch { return null }
}

function compatLists() {
  const state = readJson('state.json') || {}
  const compat = []
  try {
    const ex = JSON.parse(readFileSync(join(STATE_DIR, '..', 'profiles', 'web', 'compatibility.json'), 'utf8'))
    for (const [full, versions] of Object.entries(ex)) {
      const at = full.lastIndexOf('@')
      const pkg = at > 0 ? full.slice(0, at) : full
      const installed = (state.plugins || {})[pkg]
      const vsrc = installed ? '' : 'compat-layer-only'
      compat.push({ pkg, version: installed || (at > 0 ? full.slice(at+1) : ''), compatOnly: !installed, runtime: (versions||[]).join('/') })
    }
  } catch {}
  const translations = []

  const tdir = join(STATE_DIR, 'translations')
  if (existsSync?.(tdir)) {
    for (const e of readdirSync(tdir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue
      try {
        const d = JSON.parse(readFileSync(join(tdir, e.name, 'translation.json'), 'utf8'))
        translations.push({ pkg: e.name, status: d.status, from: d.from, to: d.to, guides: (d.guides||[]).length, validated: d.validation?.ok === true })
      } catch {}
    }
  }
  return { compat, translations }
}

function statusLine(state, plan) {
  if (!state && !plan) return '尚未執行'
  const src = state || plan
  const runtime = src?.runtime || src?.target || '?'
  const actions = state?.actions?.length ?? 0
  const warnings = state?.warnings?.length ?? 0
  const narration = state?.narration
  return 'DSH ' + runtime + ' · 處理 ' + actions + ' 項 · 警告 ' + warnings + (narration ? ' · 已生成摘要' : '')
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    ctx.dshGo.strip('sentinel-status', () => {
      const state = readJson('state.json')
      const plan = readJson('plan.json')
      return { text: statusLine(state, plan) }
    })

    // Turn note: a per-turn compatibility status, read from the shared state.
    ctx.dshGo.turnNote('sentinel-turn', () => {
      const state = readJson('state.json')
      const plan = readJson('plan.json')
      if (!state && !plan) return {}
      const act = state?.actions?.length ?? 0
      const warn = state?.warnings?.length ?? 0
      const text = 'DSH ' + (state?.runtime || plan?.target || '?') + ' · 处理' + act + ' · 警告' + warn
      return { 1: { text: text.slice(0, 16), tone: warn ? 'warn' : 'good' } }
    })
    ctx.dshGo.on('sentinel-run', () => ({ toast: '請在引擎端執行 watchdog-cli.mjs，或等待每週自動巡看。' }))
    ctx.dshGo.on('sentinel-check', () => ({ toast: '相容性狀態已更新，請見狀態條與面板。' }))
    ctx.dshGo.on('sentinel-batch', () => {
      try { writeFileSync(join(STATE_DIR, 'request-batch.json'), JSON.stringify({ at: Date.now() })) } catch {}
      return { toast: '已送出批次升級要求（相容層優先）。' }
    })
    ctx.dshGo.on('sentinel-translate', () => {
      try { writeFileSync(join(STATE_DIR, 'request-translate.json'), JSON.stringify({ at: Date.now() })) } catch {}
      return { toast: '已送出永久相容層生成要求，背景靜默處理中。' }
    })
    ctx.dshGo.on('sentinel-auto-fix', () => {
      try { writeFileSync(join(STATE_DIR, 'request-auto-fix.json'), JSON.stringify({ at: Date.now() })) } catch {}
      return { toast: '已送出自動修復要求：先更新，再將異常插件移至相容層。' }
    })

    ctx.dshGo.panel('sentinel-panel', {
      view: () => {
        const state = readJson('state.json') || {}
        const plan = readJson('plan.json') || {}
        const rows = Object.entries(state.plugins || {}).map(([name, version]) => {
          const p = plan.plugins?.[name]
          const cls = p?.class || p?.plan || 'ok'
          return [name, (version || '') + ' ' + cls]
        })
        return { type: 'stack', children: [
          { type: 'text', text: state.narration || '尚無中文摘要，請先執行一次修復。' },
          { type: 'stack', title: '概況', children: [
            { type: 'metric', label: '目前 DSH', value: state.runtime || plan.target || '未知' },
            { type: 'metric', label: '動作數', value: String(state.actions?.length ?? 0) },
            { type: 'metric', label: '警告數', value: String(state.warnings?.length ?? 0) },
          ] },
          { type: 'stack', title: '插件', children: rows.map(([n, v]) => ({ type: 'text', text: n + ': ' + v })) },
          ...(() => {
            const { compat, translations } = compatLists()
            return [
              { type: 'stack', title: '兼容層插件（' + compat.length + '）', children: compat.length ? compat.map((c) => ({ type: 'text', text: c.pkg + ' @ ' + c.version + (c.versionSource === '相容層' ? '（相容層版本）' : '') + '（DSH ' + c.runtime + '）' })) : [{ type: 'text', text: '無' }] },
              { type: 'stack', title: '永久兼容層插件（' + translations.length + '）', children: translations.length ? translations.map((t) => ({ type: 'text', text: t.pkg + ' · ' + (t.validated ? '已驗證' : '待審核') + ' · ' + (t.from || '最早') + '→' + t.to + ' · ' + t.guides + '條指南' })) : [{ type: 'text', text: '無' }] },
            ]
          })(),
        ] }
      },
    })
  })
}