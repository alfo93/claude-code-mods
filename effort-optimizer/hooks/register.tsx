import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { EffortChoice as Choice } from '../types'

// Effort Optimizer: a ogni prompt chiede a Haiku quanto è impegnativo il lavoro
// e imposta l'effort del modello principale per quel turno.

const NAME = 'effort-optimizer'
type Level = 'low' | 'medium' | 'high' | 'xhigh'
const LEVELS: readonly Level[] = ['low', 'medium', 'high', 'xhigh']

const OFF = { plugin: 'switchboard', key: 'off' } as const
async function isOn($: EngineInterface): Promise<boolean> {
  try {
    const { value } = await $.state.get(OFF)
    return !(value ?? []).includes(NAME)
  } catch {
    return true
  }
}

const choice = atom({ plugin: 'effort-optimizer', key: 'choice' } as const, null as Choice | null)

const SYSTEM = `Classifichi quanto ragionamento serve a un assistente di programmazione (Claude Code) per svolgere la richiesta dell'utente.
Rispondi SOLO con JSON su una riga: {"effort":"low|medium|high|xhigh","motivo":"massimo 8 parole in italiano"}
- low: saluti, conferme, domande brevi di fatto, un comando semplice, rinominare, leggere qualcosa.
- medium: spiegazioni, riassunti, piccole modifiche in un file, testi brevi.
- high: funzionalità su più file, debug non ovvio, refactoring, test, analisi di un progetto.
- xhigh: architettura, problemi difficili o ambigui, sicurezza, migrazioni, ricerche approfondite, lavori lunghi in molti passi.
Nel dubbio tra due livelli scegli quello più alto.`

// Prompt brevi come "sì", "procedi", "vai" continuano il lavoro di prima:
// tengono il livello già scelto.
const CONTINUA = /^(s[iì]|ok|okay|vai|procedi|continua|fallo|go|yes|perfetto|va bene|certo)[\s.!]*$/i

async function classify($: EngineInterface, text: string): Promise<Choice | null> {
  const r = await $.model.complete({
    model: 'haiku',
    system: SYSTEM,
    prompt: `<richiesta>\n${text.slice(0, 6000)}\n</richiesta>`,
    maxTokens: 80,
    timeoutMs: 8000,
  })
  if (!r.isAnswered) return null
  const match = r.text.match(/\{[^}]*\}/)
  if (!match) return null
  try {
    const parsed = JSON.parse(match[0]) as { effort?: string; motivo?: string }
    const level = LEVELS.find(l => l === parsed.effort)
    return level ? { level, reason: (parsed.motivo ?? '').slice(0, 80) } : null
  } catch {
    return null
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'effort-auto',
      description: 'Effort Optimizer: mostra l\'effort scelto per l\'ultimo prompt',
    })
    return next(e)
  })

  on('command.run', { command: 'effort-auto' }, async $ => {
    const c = await read($, choice)
    if (!(await isOn($))) return { text: 'Effort Optimizer è spento (accendilo da /mods).' }
    return {
      text: c
        ? `Ultimo prompt: effort ${c.level}${c.reason ? ` (${c.reason})` : ''}.`
        : 'Nessun prompt analizzato ancora.',
    }
  })

  on('prompt.submit', async ($, e, next) => {
    // Solo i prompt che aprono un turno, scritti da te, non i comandi.
    if (e.command || e.isMeta || e.turnId !== undefined || !(await isOn($))) {
      return next(e)
    }
    const text = e.text.trim()
    if (text.length > 0 && !(text.length < 25 && CONTINUA.test(text))) {
      const c = await classify($, text).catch(() => null)
      if (c) {
        await update($, choice, () => c)
        $.ui.status(`effort auto: ${c.level}`)
      }
    }
    return next(e)
  })

  // Applica il livello alle richieste del turno principale (non ai subagenti).
  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined || e.effort === undefined || !(await isOn($))) {
      return yield* next(e)
    }
    const c = await read($, choice)
    return yield* next(c ? { ...e, effort: c.level } : e)
  })
}
