/** Una mod trovata nella cartella delle mod. */
export type SwitchboardMod = { name: string; description: string }

declare module 'claude-code' {
  interface PluginState {
    switchboard: {
      /** Nomi delle mod spente: le altre mod leggono questa lista. */
      off: string[]
      /** Le mod trovate accanto a Switchboard. */
      mods: SwitchboardMod[]
    }
  }
}
