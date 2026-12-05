import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { SwitchboardMod } from '../types'

// Switchboard: elenca le mod della cartella e le accende o spegne con un clic.
// Le altre mod leggono `off` e, se ci sono dentro, lasciano passare tutto.

const PANE = 'switchboard'
const STORE_OFF = 'off'

const off = atom({ plugin: 'switchboard', key: 'off' } as const, [] as string[])
const mods = atom({ plugin: 'switchboard', key: 'mods' } as const, [] as SwitchboardMod[])

async function scan($: EngineInterface): Promise<SwitchboardMod[]> {
  const root = $.plugin.root
  const parent = root.slice(0, root.lastIndexOf('/'))
  const found: SwitchboardMod[] = []
  for (const entry of await $.fs.list(parent)) {
    if (entry.kind !== 'dir' || entry.name === $.plugin.name) continue
    try {
      const raw = await $.fs.read(`${parent}/${entry.name}/.claude-plugin/plugin.json`)
      const manifest = JSON.parse(String(raw)) as { name?: string; description?: string }
      found.push({
        name: manifest.name ?? entry.name,
        description: manifest.description ?? '',
      })
    } catch {
      // Non è una mod: niente manifest.
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name))
}

async function setOff($: EngineInterface, name: string, isOff: boolean) {
  const next = await update($, off, list => {
    const rest = (list ?? []).filter(n => n !== name)
    return isOff ? [...rest, name] : rest
  })
  await $.store.set(STORE_OFF, next)
  $.ui.toast(`${name}: ${isOff ? 'spenta' : 'accesa'}`)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const saved = await $.store.get(STORE_OFF)
    if (Array.isArray(saved)) {
      await update($, off, () => saved.filter((n): n is string => typeof n === 'string'))
    }
    const list = await scan($)
    await update($, mods, () => list)
    await $.command.register({
      name: 'mods',
      description: 'Switchboard: mostra le mod e le accende o spegne',
      argumentHint: '[nome on|off]',
    })
    return next(e)
  })

  on('command.run', { command: 'mods' }, async ($, e) => {
    const [name, verb] = e.args.trim().split(/\s+/)
    if (name && (verb === 'on' || verb === 'off')) {
      const known = (await read($, mods)).some(m => m.name === name)
      if (!known) return { text: `Nessuna mod si chiama "${name}".` }
      await setOff($, name, verb === 'off')
      return { text: `${name} ${verb === 'off' ? 'spenta' : 'accesa'}.` }
    }
    const list = await scan($)
    await update($, mods, () => list)
    await $.ui.open({ id: PANE, title: 'Mod' })
    const spente = await read($, off)
    const righe = list.map(m => `${spente.includes(m.name) ? '○' : '●'} ${m.name}`)
    return { text: ['Mod (● accesa, ○ spenta):', ...righe].join('\n') }
  })

  // Il pannello: uno switch ON/OFF per ogni mod.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const list = await read($, mods)
    const spente = await read($, off)
    const width = e.props.bodyColumns ?? 40
    const nameWidth = Math.max(...list.map(m => m.name.length), 8) + 2

    return (
      <Box flexDirection="column">
        {list.length === 0 && <Text dimColor>Nessuna mod trovata.</Text>}
        {list.map(m => {
          const isOff = spente.includes(m.name)
          const room = Math.max(0, width - nameWidth - 12)
          return (
            <Box>
              <Button key={`switch-${m.name}`} plain onPress={() => setOff($, m.name, !isOff)}>
                {isOff ? <Text dimColor>○━━ OFF</Text> : <Text color="green">━━● ON </Text>}
              </Button>
              <Text bold dimColor={isOff}>
                {'  '}
                {m.name.padEnd(nameWidth)}
              </Text>
              {room > 10 && (
                <Text dimColor wrap="truncate-end">
                  {m.description.length > room ? `${m.description.slice(0, room - 1)}…` : m.description}
                </Text>
              )}
            </Box>
          )
        })}
      </Box>
    )
  })

  // L'icona 🧩 sopra il prompt, a destra: apre e chiude il pannello.
  // Da tastiera: ctrl+x tab porta il cursore qui, poi m.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const list = await read($, mods)
    const spente = await read($, off)
    const accese = list.filter(m => !spente.includes(m.name)).length

    return (
      <Box justifyContent="flex-end">
        <Button
          key="puzzle"
          plain
          hotkey="m"
          onPress={async () => {
            const isOpen = (await $.ui.panes()).some(p => p.id === PANE)
            if (isOpen) await $.ui.close({ id: PANE })
            else await $.ui.open({ id: PANE, title: '🧩 Mod', focus: true })
          }}
        >
          <Text>🧩 </Text>
          <Text dimColor>
            {accese}/{list.length}
          </Text>
        </Button>
      </Box>
    )
  })
}
