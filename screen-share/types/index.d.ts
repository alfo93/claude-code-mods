/** Le parole tue da oscurare, oltre a quelle riconosciute in automatico. */
export type ScreenShareWords = string[]

declare module 'claude-code' {
  interface PluginState {
    'screen-share': { isActive: boolean; words: ScreenShareWords }
  }
}
