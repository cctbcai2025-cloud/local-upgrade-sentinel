// dsh-go native companion for dsh-upgrade-sentinel.
// Reads the shared plan/state from $DSH_HOME/dsh-upgrade-sentinel, and can trigger a manual watchdog run.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export const name = 'local-upgrade-sentinel'

const STATE_DIR = process.env.DSH_HOME
  ? join(process.env.DSH_HOME, 'dsh-upgrade-sentinel')
  : '/root/.dsh/dsh-upgrade-sentinel'

function readJson(file) {
  try { return JSON.parse(readFileSync(join(STATE_DIR, file), 'utf8')) } catch { return null }
}

function statusLine(state, plan) {
  if (!state && !plan) return '尚未執行'
  const src = state || plan
  const runtime = src?.runtime || src?.target || '?'
  const actions = state?.actions?.length ?? 0
  const warnings = state?.warnings?.length ?? 0
  const narration = state?.narration
  return `DSH ${runtime} · 處理 ${actions} 項 · 警告 ${warnings}${narration ? ' · 已生成摘要' : ''}`
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    ctx.dshGo.strip('sentinel-status', () => {
      const state = readJson('state.json')
      const plan = readJson('plan.json')
      return { text: statusLine(state, plan) }
    })

    ctx.dshGo.on('sentinel-run', () => ({ toast: '請在引擎端執行 watchdog-cli.mjs，或等待每週自動巡看。' }))

    ctx.dshGo.panel('sentinel-panel', {
      view: () => {
        const state = readJson('state.json') || {}
        const plan = readJson('plan.json') || {}
        const rows = Object.entries(state.plugins || {}).map(([name, version]) => {
          const p = plan.plugins?.[name]
          const cls = p?.class || p?.plan || 'ok'
          return [name, `${version ?? ''} ${cls}`]
        })
        return { type: 'stack', children: [
          { type: 'text', text: state.narration || '尚無中文摘要，請先執行一次修復。' },
          { type: 'stack', title: '概況', children: [
            { type: 'metric', label: '目前 DSH', value: state.runtime || plan.target || '未知' },
            { type: 'metric', label: '動作數', value: String(state.actions?.length ?? 0) },
            { type: 'metric', label: '警告數', value: String(state.warnings?.length ?? 0) },
          ] },
          { type: 'stack', title: '插件', children: rows.map(([n, v]) => ({ type: 'text', text: `${n}: ${v}` })) },
        ] }
      },
    })
  })
}
