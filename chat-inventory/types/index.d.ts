export type InventoryItem = {
  id: string
  text: string
  status: 'pending' | 'in_progress' | 'completed'
  /** Da dove arriva: l'elenco di TodoWrite o un'attività di TaskCreate. */
  source: 'todo' | 'task'
}

declare module 'claude-code' {
  interface PluginState {
    'chat-inventory': { items: Shaped<InventoryItem[]> }
  }
}
