import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

// Screen Share: con /screenshare on oscura sullo schermo i dati sensibili dei
// messaggi, dei comandi e dei risultati degli strumenti. Cambia solo come
// vengono disegnati: il modello continua a leggere i dati veri.

const NAME = 'screen-share'
const STORE_WORDS = 'words'
const MASK = '▒▒▒▒'

const OFF = { plugin: 'switchboard', key: 'off' } as const
async function isOn($: EngineInterface): Promise<boolean> {
  try {
    const { value } = await $.state.get(OFF)
    return !(value ?? []).includes(NAME)
  } catch {
    return true
  }
}

const isActive = atom({ plugin: 'screen-share', key: 'isActive' } as const, false)
const words = atom({ plugin: 'screen-share', key: 'words' } as const, [] as string[])

// Blocchi interi da nascondere.
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g
// Chiavi e token riconoscibili dalla forma.
const TOKENS: RegExp[] = [
  /\bsk-(?:ant-)?[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/g,
]
// Valori di variabili o campi dal nome sensibile: tiene il nome, nasconde il valore.
const ASSIGN =
  /\b([A-Za-z0-9_.-]*(?:pass(?:word)?|passwd|pwd|secret|token|api[_-]?key|apikey|private[_-]?key|client[_-]?secret|auth)[A-Za-z0-9_.-]*)(["']?\s*[:=]\s*)(?=["']?[^\s,;'"]*[A-Za-z])("[^"\n]*"|'[^'\n]*'|[^\s,;'"]+)/gi
// Variabili d'ambiente in maiuscolo (APP_KEY=…, STRIPE_SECRET=…).
const ENV_ASSIGN = /\b([A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASS|PWD)[A-Z0-9_]*)(\s*=\s*)("[^"\n]*"|'[^'\n]*'|[^\s'"]+)/g
const EMAIL = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g
const CODICE_FISCALE = /\b[A-Z]{6}\d{2}[A-EHLMPR-T]\d{2}[A-Z]\d{3}[A-Z]\b/gi
const PHONE_INTL = /\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3,4}[\s.-]?\d{3,4}\b/g
const PHONE_IT = /\b3\d{2}[\s.-]?\d{3}[\s.-]?\d{3,4}\b/g
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g

function luhn(digits: string): boolean {
  let sum = 0
  let double = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i])
    if (double) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
    double = !double
  }
  return sum % 10 === 0
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function redact(text: string, custom: readonly string[]): string {
  let t = text.replace(PRIVATE_KEY, `[chiave privata ${MASK}]`)
  for (const re of TOKENS) t = t.replace(re, MASK)
  t = t.replace(ENV_ASSIGN, (_m, k: string, sep: string) => `${k}${sep}${MASK}`)
  t = t.replace(ASSIGN, (_m, k: string, sep: string) => `${k}${sep}${MASK}`)
  t = t.replace(EMAIL, MASK)
  t = t.replace(IBAN, MASK)
  t = t.replace(CODICE_FISCALE, MASK)
  t = t.replace(CARD, m => {
    const digits = m.replace(/\D/g, '')
    return digits.length >= 13 && luhn(digits) ? MASK : m
  })
  t = t.replace(PHONE_INTL, MASK)
  t = t.replace(PHONE_IT, MASK)
  for (const w of custom) {
    if (w.trim().length >= 2) t = t.replace(new RegExp(escapeRe(w.trim()), 'gi'), MASK)
  }
  return t
}

function redactDeep(v: unknown, custom: readonly string[], depth = 0): unknown {
  if (typeof v === 'string') return redact(v, custom)
  if (depth > 8 || v === null || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.map(x => redactDeep(x, custom, depth + 1))
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(v)) out[k] = redactDeep(x, custom, depth + 1)
  return out
}

async function attivo($: EngineInterface): Promise<readonly string[] | null> {
  if (!(await read($, isActive)) || !(await isOn($))) return null
  return read($, words)
}

async function setActive($: EngineInterface, value: boolean) {
  await update($, isActive, () => value)
  $.ui.status(value ? '● SCREEN SHARE: dati sensibili oscurati' : undefined)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const saved = await $.store.get(STORE_WORDS)
    if (Array.isArray(saved)) {
      await update($, words, () => saved.filter((w): w is string => typeof w === 'string'))
    }
    await $.command.register({
      name: 'screenshare',
      description: 'Screen Share: oscura i dati sensibili mentre condividi lo schermo',
      argumentHint: 'on | off | aggiungi <parola> | togli <parola> | parole',
    })
    return next(e)
  })

  on('command.run', { command: 'screenshare' }, async ($, e) => {
    const [verbo = '', ...resto] = e.args.trim().split(/\s+/)
    const parola = resto.join(' ').trim()
    switch (verbo.toLowerCase()) {
      case 'on':
        await setActive($, true)
        return { text: 'Screen Share acceso: i dati sensibili sono oscurati sullo schermo.' }
      case 'off':
        await setActive($, false)
        return { text: 'Screen Share spento.' }
      case 'aggiungi': {
        if (!parola) return { text: 'Scrivi /screenshare aggiungi <parola>.' }
        const list = await update($, words, l => [...l.filter(w => w !== parola), parola])
        await $.store.set(STORE_WORDS, list)
        return { text: `Da oscurare anche: ${list.length} parole tue.` }
      }
      case 'togli': {
        const list = await update($, words, l => l.filter(w => w !== parola))
        await $.store.set(STORE_WORDS, list)
        return { text: `Parole tue da oscurare: ${list.length}.` }
      }
      case 'parole': {
        const list = await read($, words)
        return { text: list.length ? `Parole tue da oscurare: ${list.length} (non le mostro qui).` : 'Nessuna parola tua.' }
      }
      default: {
        const now = await read($, isActive)
        await setActive($, !now)
        return { text: `Screen Share ${now ? 'spento' : 'acceso'}.` }
      }
    }
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const custom = await attivo($)
    return custom ? next({ ...e, props: { ...e.props, text: redact(e.props.text, custom) } }) : next(e)
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const custom = await attivo($)
    return custom ? next({ ...e, props: { ...e.props, text: redact(e.props.text, custom) } }) : next(e)
  })

  on('ui.render', { component: 'CommandOutput' }, async ($, e, next) => {
    const custom = await attivo($)
    return custom ? next({ ...e, props: { ...e.props, text: redact(e.props.text, custom) } }) : next(e)
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const custom = await attivo($)
    return custom ? next({ ...e, props: { ...e.props, input: redactDeep(e.props.input, custom) } }) : next(e)
  })

  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    const custom = await attivo($)
    return custom ? next({ ...e, props: { ...e.props, output: redactDeep(e.props.output, custom) } }) : next(e)
  })
}
