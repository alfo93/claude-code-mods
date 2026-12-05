import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { GoodNight } from '../types'

// Good Night Have Fun: /goodnight 2M 07:30 fissa quanti token Claude può
// usare fino a quell'ora. Conta ogni richiesta al modello (subagenti
// compresi); al limite ferma il turno e rifiuta nuovi prompt fino al mattino.

const NAME = 'good-night'
const STORE = 'night'

const OFF = { plugin: 'switchboard', key: 'off' } as const
async function isOn($: EngineInterface): Promise<boolean> {
  try {
    const { value } = await $.state.get(OFF)
    return !(value ?? []).includes(NAME)
  } catch {
    return true
  }
}

const night = atom({ plugin: 'good-night', key: 'night' } as const, null as GoodNight | null)

let mainTurn: string | undefined

function parseTokens(s: string): number | null {
  const m = s.trim().toLowerCase().replace(',', '.').match(/^(\d+(?:\.\d+)?)\s*([km]?)$/)
  if (!m) return null
  const n = Number(m[1]) * (m[2] === 'm' ? 1_000_000 : m[2] === 'k' ? 1_000 : 1)
  return n >= 1000 ? Math.round(n) : null
}

function parseUntil(s: string | undefined, now: number): number {
  const d = new Date(now)
  const m = s?.match(/^(\d{1,2})[:.](\d{2})$/)
  const h = m ? Math.min(23, Number(m[1])) : 8
  const min = m ? Math.min(59, Number(m[2])) : 0
  d.setHours(h, min, 0, 0)
  if (d.getTime() <= now) d.setDate(d.getDate() + 1)
  return d.getTime()
}

function fmt(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : `${Math.round(n / 1000)}k`
}

function ora(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// La notte in corso, o null se non c'è o è finita (allora la cancella).
async function attiva($: EngineInterface): Promise<GoodNight | null> {
  const n = await read($, night)
  if (!n) return null
  if ((await $.clock.now()) >= n.until) {
    await update($, night, () => null)
    await $.store.delete(STORE)
    $.ui.status(undefined)
    return null
  }
  return n
}

async function salva($: EngineInterface, n: GoodNight | null) {
  await update($, night, () => n)
  if (n) await $.store.set(STORE, n)
  else await $.store.delete(STORE)
}

function status($: EngineInterface, n: GoodNight) {
  $.ui.status(
    n.isStopped
      ? `🌙 fermo: limite di ${fmt(n.limit)} token raggiunto (fino alle ${ora(n.until)})`
      : `🌙 ${fmt(n.used)}/${fmt(n.limit)} token fino alle ${ora(n.until)}`,
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const saved = (await $.store.get(STORE)) as GoodNight | undefined
    if (saved && typeof saved.limit === 'number' && saved.until > (await $.clock.now())) {
      await update($, night, () => saved)
      status($, saved)
    }
    await $.command.register({
      name: 'goodnight',
      description: 'Good Night: limite di token per la notte (es. /goodnight 2M 07:30)',
      argumentHint: '<token es. 2M|500k> [HH:MM] | off',
    })
    return next(e)
  })

  on('command.run', { command: 'goodnight' }, async ($, e) => {
    const [a = '', b] = e.args.trim().split(/\s+/)
    if (a.toLowerCase() === 'off') {
      await salva($, null)
      $.ui.status(undefined)
      return { text: 'Good Night spento: nessun limite.' }
    }
    if (a === '') {
      const n = await attiva($)
      return {
        text: n
          ? `Notte fino alle ${ora(n.until)}: usati ${fmt(n.used)} di ${fmt(n.limit)} token${n.isStopped ? ' (fermo)' : ''}.`
          : 'Nessun limite attivo. Esempio: /goodnight 2M 07:30',
      }
    }
    const limit = parseTokens(a)
    if (limit === null) return { text: 'Limite non valido. Esempi: /goodnight 2M, /goodnight 500k 07:30' }
    const now = await $.clock.now()
    const n: GoodNight = { limit, used: 0, until: parseUntil(b, now), isStopped: false }
    await salva($, n)
    status($, n)
    return {
      text: `Buonanotte: fino alle ${ora(n.until)} Claude può usare ${fmt(limit)} token (letture dalla cache comprese). Poi si ferma.`,
    }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) mainTurn = e.turnId
    return next(e)
  })

  // Conta i token di ogni richiesta al modello e ferma il turno al limite.
  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    if (!(await isOn($))) return result
    const n = await attiva($)
    if (!n || n.isStopped || !result.usage) return result
    const u = result.usage
    const used =
      n.used + u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
    const stop = used >= n.limit
    const nuovo: GoodNight = { ...n, used, isStopped: stop }
    await salva($, nuovo)
    status($, nuovo)
    if (stop) {
      $.ui.toast(`Good Night: limite di ${fmt(n.limit)} token raggiunto, mi fermo.`)
      void $.ui.notify(`Claude si è fermato: limite notturno di ${fmt(n.limit)} token raggiunto.`)
      if (mainTurn) {
        const id = mainTurn
        $.clock.after(0, () => {
          void $.turn.abort({ turnId: id }).catch(() => undefined)
        })
      }
    }
    return result
  })

  // A limite raggiunto non parte nessun nuovo lavoro (nemmeno /loop o cron).
  on('prompt.submit', async ($, e, next) => {
    if (e.command?.name === 'goodnight' || !(await isOn($))) return next(e)
    const n = await attiva($)
    if (n?.isStopped) {
      return {
        drop: `Good Night: limite di ${fmt(n.limit)} token raggiunto. Riprendo dopo le ${ora(n.until)}, oppure /goodnight off.`,
      }
    }
    return next(e)
  }).catch(($, e, next) => (next.called ? next(e) : next(e)))
}
