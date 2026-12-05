import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { WhereRecap } from '../types'

// Where am I: dopo ogni turno Haiku rilegge la conversazione e aggiorna una
// riga fissa sopra il prompt con obiettivo, fatto, ora e prossimo passo.

const NAME = 'where-am-i'

const OFF = { plugin: 'switchboard', key: 'off' } as const
async function isOn($: EngineInterface): Promise<boolean> {
  try {
    const { value } = await $.state.get(OFF)
    return !(value ?? []).includes(NAME)
  } catch {
    return true
  }
}

const recap = atom({ plugin: 'where-am-i', key: 'recap' } as const, null as WhereRecap | null)
const isHidden = atom({ plugin: 'where-am-i', key: 'isHidden' } as const, false)

const SYSTEM = `Leggi l'estratto di una sessione tra un utente e Claude Code (assistente di programmazione) e scrivi dove si trova il lavoro.
Rispondi SOLO con JSON: {"obiettivo":"…","fatto":"…","ora":"…","prossimo":"…"}
- obiettivo: lo scopo generale dell'utente in questa sessione (massimo 12 parole).
- fatto: le cose già concluse più importanti (massimo 14 parole).
- ora: cosa si sta facendo o cosa aspetta una risposta (massimo 12 parole).
- prossimo: il passo successivo concreto, e chi lo deve fare (massimo 12 parole).
Italiano semplice, niente gergo tecnico superfluo. Se un campo non si capisce scrivi "—".`

let isRunning = false

function riga(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max)}…` : t
}

async function refresh($: EngineInterface): Promise<void> {
  if (isRunning) return
  isRunning = true
  try {
    const rows = await $.session.messages()
    if (rows.length === 0) return
    const primi = rows.filter(r => r.role === 'user').slice(0, 2)
    const ultimi = rows.slice(-18)
    const fmt = (r: (typeof rows)[number]) => {
      const tools = r.toolUses.map(t => t.tool).join(', ')
      return `${r.role === 'user' ? 'UTENTE' : 'CLAUDE'}: ${riga(r.text, 700)}${tools ? ` [strumenti: ${tools}]` : ''}`
    }
    const prima = await read($, recap)
    const prompt = [
      '<inizio_sessione>',
      ...primi.map(fmt),
      '</inizio_sessione>',
      '<ultimi_messaggi>',
      ...ultimi.map(fmt),
      '</ultimi_messaggi>',
      prima ? `<riepilogo_precedente>${JSON.stringify(prima)}</riepilogo_precedente>` : '',
    ].join('\n')
    const r = await $.model.complete({
      model: 'haiku',
      system: SYSTEM,
      prompt: prompt.slice(-24000),
      maxTokens: 300,
      timeoutMs: 30000,
    })
    if (!r.isAnswered) return
    const match = r.text.match(/\{[\s\S]*\}/)
    if (!match) return
    const p = JSON.parse(match[0]) as Partial<Record<'obiettivo' | 'fatto' | 'ora' | 'prossimo', string>>
    const at = await $.clock.now()
    await update($, recap, () => ({
      obiettivo: riga(p.obiettivo ?? '—', 120),
      fatto: riga(p.fatto ?? '—', 140),
      ora: riga(p.ora ?? '—', 120),
      prossimo: riga(p.prossimo ?? '—', 120),
      at,
    }))
  } catch {
    // Un riepilogo mancato non deve disturbare: riprova al prossimo turno.
  } finally {
    isRunning = false
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'dove',
      description: 'Where am I: riepilogo di obiettivo, fatto, ora e prossimo passo',
      argumentHint: '[mostra|nascondi]',
    })
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && (await isOn($))) {
      // Dopo la fine del turno, senza rallentarlo.
      $.clock.after(100, () => {
        void refresh($)
      })
    }
    return result
  })

  on('command.run', { command: 'dove' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'nascondi') {
      await update($, isHidden, () => true)
      return { text: 'Riga "dove sono" nascosta. /dove mostra per riaverla.' }
    }
    if (arg === 'mostra') await update($, isHidden, () => false)
    if (!(await isOn($))) return { text: 'Where am I è spento (accendilo da /mods).' }
    await refresh($)
    const r = await read($, recap)
    if (!r) return { text: 'Ancora nessun riepilogo: arriva dopo il primo turno.' }
    return {
      text: [
        `🎯 Obiettivo: ${r.obiettivo}`,
        `✓ Fatto: ${r.fatto}`,
        `▶ Ora: ${r.ora}`,
        `⏭ Prossimo: ${r.prossimo}`,
      ].join('\n'),
    }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const r = await read($, recap)
    if (e.props.hasSurvey || r === null || (await read($, isHidden)) || !(await isOn($))) {
      return next(e)
    }
    const { Box, Text, Button } = $.ui.resolve(e)
    const w = Math.max(20, (e.props.bodyColumns ?? 100) - 14)

    return (
      <Box flexDirection="column">
        <Box>
          <Text color="cyan">🎯 </Text>
          <Text bold wrap="truncate-end">{riga(r.obiettivo, w)}</Text>
          <Text> </Text>
          <Button key="hide" label="Nascondi" onPress={() => update($, isHidden, () => true)} />
        </Box>
        <Text dimColor wrap="truncate-end">
          ▶ {riga(r.ora, Math.floor(w / 2))} · ⏭ {riga(r.prossimo, Math.floor(w / 2))}
        </Text>
      </Box>
    )
  })
}
