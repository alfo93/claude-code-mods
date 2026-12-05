import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { InventoryItem } from '../types'

// Chat Inventory: raccoglie le attività che Claude crea e aggiorna (TodoWrite,
// TaskCreate, TaskUpdate) e le mostra in un pannello: in corso, da fare, fatte.

const NAME = 'chat-inventory'
const PANE = 'inventario'

const OFF = { plugin: 'switchboard', key: 'off' } as const
async function isOn($: EngineInterface): Promise<boolean> {
  try {
    const { value } = await $.state.get(OFF)
    return !(value ?? []).includes(NAME)
  } catch {
    return true
  }
}

const items = atom({ plugin: 'chat-inventory', key: 'items' } as const, [] as InventoryItem[], {
  shape: 'items-1',
})

const REMINDER =
  "Se la richiesta richiede più passaggi, tieni aggiornato l'elenco delle attività con lo strumento delle attività (TaskCreate e TaskUpdate, oppure TodoWrite): una voce per passaggio, segnata in corso quando inizi e completata appena finita. L'utente lo segue nel pannello Inventario."

async function openPane($: EngineInterface) {
  await $.ui.open({ id: PANE, title: 'Inventario' })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'inventario',
      description: 'Chat Inventory: apre il pannello delle attività',
      argumentHint: '[svuota]',
    })
    return next(e)
  })

  on('command.run', { command: 'inventario' }, async ($, e) => {
    if (e.args.trim() === 'svuota') {
      await update($, items, () => [])
      return { text: 'Inventario svuotato.' }
    }
    await openPane($)
    const list = await read($, items)
    const fatti = list.filter(i => i.status === 'completed').length
    return { text: `Inventario: ${fatti} fatte su ${list.length}.` }
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || e.turnId !== undefined || !(await isOn($))) {
      return next(e)
    }
    return next({ ...e, context: [...(e.context ?? []), REMINDER] })
  })

  on('tool.call', { tool: 'TodoWrite' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && !ran.isError && (await isOn($))) {
      const todos = e.todos
      await update($, items, list => [
        ...list.filter(i => i.source !== 'todo'),
        ...todos.map((t, n) => ({
          id: `todo-${n}`,
          text: t.content,
          status: t.status,
          source: 'todo' as const,
        })),
      ])
    }
    return ran
  })

  on('tool.call', { tool: 'TaskCreate' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && !ran.isError && (await isOn($))) {
      const task = ran.result?.task
      if (task) {
        const nuovo: InventoryItem = {
          id: task.id,
          text: task.subject,
          status: 'pending',
          source: 'task',
        }
        await update($, items, (list): InventoryItem[] => [
          ...list.filter(i => !(i.source === 'task' && i.id === task.id)),
          nuovo,
        ])
      }
    }
    return ran
  })

  on('tool.call', { tool: 'TaskUpdate' }, async ($, e, next) => {
    const ran = await next(e)
    if (ran.deny === undefined && !ran.isError && (await isOn($))) {
      const status = e.status
      const subject = e.subject
      const isThis = (i: InventoryItem) => i.source === 'task' && i.id === e.taskId
      await update($, items, (list): InventoryItem[] => {
        if (status === 'deleted') return list.filter(i => !isThis(i))
        return list.map(i =>
          isThis(i) ? { ...i, text: subject ?? i.text, status: status ?? i.status } : i,
        )
      })
    }
    return ran
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const list = await read($, items)
    const width = Math.max(16, (e.props.bodyColumns ?? 40) - 3)
    const cut = (t: string) => (t.length > width ? `${t.slice(0, width - 1)}…` : t)
    const inCorso = list.filter(i => i.status === 'in_progress')
    const daFare = list.filter(i => i.status === 'pending')
    const fatti = list.filter(i => i.status === 'completed')

    return (
      <Box flexDirection="column">
        <Text bold>
          {fatti.length}/{list.length} fatte
        </Text>
        {list.length === 0 && <Text dimColor>Ancora nessuna attività in questa sessione.</Text>}
        {inCorso.map(i => (
          <Text color="yellow">◐ {cut(i.text)}</Text>
        ))}
        {daFare.map(i => (
          <Text>○ {cut(i.text)}</Text>
        ))}
        {fatti.length > 0 && <Text dimColor>— fatte —</Text>}
        {fatti.map(i => (
          <Text dimColor color="green">
            ● {cut(i.text)}
          </Text>
        ))}
      </Box>
    )
  })
}
