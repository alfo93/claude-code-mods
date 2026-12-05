import type { EngineInterface, Register } from 'claude-code'

// Reflect: regole definite da te, globali (in tutte le sessioni) o del
// progetto (file .claude/reflect.md nella cartella del progetto). Vengono
// allegate a ogni tuo messaggio, così Claude le ha sempre davanti.

const NAME = 'reflect'
const STORE_GLOBAL = 'global'
const PROJECT_FILE = '.claude/reflect.md'

const OFF = { plugin: 'switchboard', key: 'off' } as const
async function isOn($: EngineInterface): Promise<boolean> {
  try {
    const { value } = await $.state.get(OFF)
    return !(value ?? []).includes(NAME)
  } catch {
    return true
  }
}

async function globali($: EngineInterface): Promise<string[]> {
  const v = await $.store.get(STORE_GLOBAL)
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
}

async function progettoPath($: EngineInterface): Promise<string> {
  return `${await $.session.root()}/${PROJECT_FILE}`
}

async function progetto($: EngineInterface): Promise<string[]> {
  const path = await progettoPath($)
  if (!(await $.fs.exists(path))) return []
  const text = String(await $.fs.read(path))
  return text
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.startsWith('- '))
    .map(l => l.slice(2).trim())
    .filter(Boolean)
}

async function salvaProgetto($: EngineInterface, regole: string[]) {
  const testo = [
    '# Regole Reflect di questo progetto',
    '',
    'Una regola per riga, che inizia con "- ". Claude le rilegge a ogni messaggio.',
    '',
    ...regole.map(r => `- ${r}`),
    '',
  ].join('\n')
  await $.fs.write(await progettoPath($), testo)
}

async function elenco($: EngineInterface): Promise<string> {
  const g = await globali($)
  const p = await progetto($)
  if (g.length === 0 && p.length === 0) {
    return 'Nessuna regola. Aggiungine con /regola <testo> (progetto) o /regola-globale <testo>.'
  }
  return [
    g.length ? 'Globali:' : '',
    ...g.map((r, n) => `  G${n + 1}. ${r}`),
    p.length ? `Progetto (${PROJECT_FILE}):` : '',
    ...p.map((r, n) => `  P${n + 1}. ${r}`),
    '',
    'Per togliere una regola: /regola-togli G1 oppure /regola-togli P2.',
  ]
    .filter(l => l !== '')
    .join('\n')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'regole', description: 'Reflect: elenca le regole attive' })
    await $.command.register({
      name: 'regola',
      description: 'Reflect: aggiunge una regola per questo progetto',
      argumentHint: '<testo della regola>',
    })
    await $.command.register({
      name: 'regola-globale',
      description: 'Reflect: aggiunge una regola valida in tutti i progetti',
      argumentHint: '<testo della regola>',
    })
    await $.command.register({
      name: 'regola-togli',
      description: 'Reflect: toglie una regola (G1, P2, …)',
      argumentHint: '<G1|P1|…>',
    })
    return next(e)
  })

  on('command.run', { command: 'regole' }, async $ => ({ text: await elenco($) }))

  on('command.run', { command: 'regola' }, async ($, e) => {
    const testo = e.args.trim()
    if (!testo) return { text: 'Scrivi /regola seguito dalla regola.' }
    await salvaProgetto($, [...(await progetto($)), testo])
    return { text: `Regola aggiunta al progetto.\n\n${await elenco($)}` }
  })

  on('command.run', { command: 'regola-globale' }, async ($, e) => {
    const testo = e.args.trim()
    if (!testo) return { text: 'Scrivi /regola-globale seguito dalla regola.' }
    await $.store.set(STORE_GLOBAL, [...(await globali($)), testo])
    return { text: `Regola globale aggiunta.\n\n${await elenco($)}` }
  })

  on('command.run', { command: 'regola-togli' }, async ($, e) => {
    const m = e.args.trim().toUpperCase().match(/^([GP])(\d+)$/)
    if (!m) return { text: 'Indica la regola da togliere, per esempio /regola-togli P2.' }
    const n = Number(m[2]) - 1
    if (m[1] === 'G') {
      const g = await globali($)
      if (!g[n]) return { text: `Non c'è la regola G${n + 1}.` }
      await $.store.set(STORE_GLOBAL, g.filter((_, i) => i !== n))
    } else {
      const p = await progetto($)
      if (!p[n]) return { text: `Non c'è la regola P${n + 1}.` }
      await salvaProgetto($, p.filter((_, i) => i !== n))
    }
    return { text: `Regola tolta.\n\n${await elenco($)}` }
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || !(await isOn($))) return next(e)
    const g = await globali($)
    const p = await progetto($).catch(() => [])
    if (g.length === 0 && p.length === 0) return next(e)
    const blocco = [
      "Regole fisse dell'utente (Reflect). Seguile sempre in questo lavoro; se una richiesta le contraddice, fallo notare prima di procedere.",
      ...g.map(r => `- ${r}`),
      ...p.map(r => `- ${r}`),
    ].join('\n')
    return next({ ...e, context: [...(e.context ?? []), blocco] })
  })
}
