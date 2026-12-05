import type { EngineInterface, Register } from 'claude-code'

// Brain Dump: /brain <testo disordinato>. Haiku capisce cosa manca, ti fa fino
// a 3 domande e riscrive il prompt con la struttura delle linee guida di
// Anthropic (contesto, obiettivo, istruzioni, vincoli, formato, criteri).
// Il prompt finisce nella casella: lo rivedi e premi Invio.

const NAME = 'brain-dump'
const MODEL = 'haiku'

const OFF = { plugin: 'switchboard', key: 'off' } as const
async function isOn($: EngineInterface): Promise<boolean> {
  try {
    const { value } = await $.state.get(OFF)
    return !(value ?? []).includes(NAME)
  } catch {
    return true
  }
}

type Domanda = { domanda: string; opzioni: string[] }

const SYSTEM_DOMANDE = `Ricevi un appunto disordinato, spesso dettato a voce, che l'utente vuole trasformare in un prompt per Claude Code (un assistente di programmazione che lavora nel suo progetto).
Trova solo i dubbi che cambierebbero davvero il risultato: obiettivo, ambito, vincoli, formato atteso. Non chiedere ciò che si capisce già.
Rispondi SOLO con JSON: {"domande":[{"domanda":"…?","opzioni":["…","…"]}]}
- Da 0 a 3 domande, in italiano, brevi, che finiscono con "?".
- Ogni domanda ha da 2 a 4 opzioni concrete di massimo 6 parole (l'utente può sempre scrivere una risposta sua).
- Se è tutto chiaro: {"domande":[]}.`

const SYSTEM_RISCRITTURA = `Riscrivi l'appunto dell'utente come prompt per Claude Code seguendo le linee guida di prompt engineering di Anthropic:
- chiaro e diretto, come istruzioni a un collega brillante che non conosce il contesto;
- spiega il perché e lo scopo finale, non solo il cosa;
- separa le parti con tag XML;
- istruzioni in passi numerati quando l'ordine conta;
- dì cosa fare, non solo cosa evitare;
- formato dell'output e criteri per dire che il lavoro è finito.
Usa questa struttura, omettendo un blocco solo se non c'è nulla da dire:
<contesto>…</contesto>
<obiettivo>…</obiettivo>
<istruzioni>1. … 2. …</istruzioni>
<vincoli>…</vincoli>
<formato_output>…</formato_output>
<criteri_di_successo>…</criteri_di_successo>
Regole: scrivi nella lingua dell'appunto; non inventare fatti, nomi di file o requisiti che l'appunto e le risposte non danno; togli ripetizioni e intercalari del dettato; mantieni ogni richiesta concreta dell'utente.
Rispondi SOLO con il prompt, senza introduzioni né blocchi di codice.`

function parseDomande(text: string): Domanda[] {
  const match = text.match(/\{[\s\S]*\}/)
  if (!match) return []
  try {
    const parsed = JSON.parse(match[0]) as { domande?: unknown }
    if (!Array.isArray(parsed.domande)) return []
    return parsed.domande
      .map(d => d as Partial<Domanda>)
      .filter(d => typeof d.domanda === 'string' && Array.isArray(d.opzioni))
      .map(d => ({
        domanda: String(d.domanda).slice(0, 200),
        opzioni: (d.opzioni ?? []).map(String).filter(Boolean).slice(0, 4),
      }))
      .filter(d => d.opzioni.length >= 2)
      .slice(0, 3)
  } catch {
    return []
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'brain',
      description: 'Brain Dump: domande + riscrittura del prompt dettato',
      argumentHint: '<testo disordinato>',
    })
    return next(e)
  })

  on('command.run', { command: 'brain' }, async ($, e) => {
    if (!(await isOn($))) return { text: 'Brain Dump è spento (accendilo da /mods).' }
    const appunto = e.args.trim()
    if (appunto.length === 0) {
      return { text: 'Scrivi /brain seguito dal testo da sistemare.' }
    }
    const root = await $.session.root()
    const progetto = root.slice(root.lastIndexOf('/') + 1)

    $.ui.status('brain dump: cerco cosa non è chiaro…')
    const q = await $.model.complete({
      model: MODEL,
      system: SYSTEM_DOMANDE,
      prompt: `Progetto: ${progetto}\n<appunto>\n${appunto.slice(0, 12000)}\n</appunto>`,
      maxTokens: 600,
      timeoutMs: 30000,
    })
    const domande = q.isAnswered ? parseDomande(q.text) : []

    const risposte: string[] = []
    for (const d of domande) {
      try {
        const r = await $.ui.ask(d.domanda, { options: d.opzioni, header: 'Brain dump' })
        risposte.push(`D: ${d.domanda}\nR: ${r}`)
      } catch {
        $.ui.status(undefined)
        return { text: 'Brain Dump annullato.' }
      }
    }

    $.ui.status('brain dump: riscrivo il prompt…')
    const w = await $.model.complete({
      model: MODEL,
      system: SYSTEM_RISCRITTURA,
      prompt:
        `Progetto: ${progetto}\n<appunto>\n${appunto.slice(0, 12000)}\n</appunto>` +
        (risposte.length ? `\n<chiarimenti>\n${risposte.join('\n\n')}\n</chiarimenti>` : ''),
      maxTokens: 2000,
      timeoutMs: 60000,
    })
    $.ui.status(undefined)
    if (!w.isAnswered) {
      return { text: `Brain Dump: riscrittura non riuscita (${w.reason}).` }
    }
    const prompt = w.text.replace(/^```[a-z]*\n?|\n?```$/g, '').trim()
    await $.prompt.fill({ text: prompt, mode: 'replace' })
    return {
      text: `Prompt riscritto${risposte.length ? ` con ${risposte.length} chiarimenti` : ''}: è nella casella, rivedilo e premi Invio.`,
    }
  })
}
