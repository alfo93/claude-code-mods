export type WhereRecap = {
  obiettivo: string
  fatto: string
  ora: string
  prossimo: string
  /** Quando è stato aggiornato, in millisecondi. */
  at: number
}

declare module 'claude-code' {
  interface PluginState {
    'where-am-i': { recap: WhereRecap | null; isHidden: boolean }
  }
}
