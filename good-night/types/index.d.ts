export type GoodNight = {
  /** Token concessi per la notte. */
  limit: number
  /** Token usati finora (input, output e cache, subagenti compresi). */
  used: number
  /** Fine della notte, in millisecondi. */
  until: number
  /** True quando il limite è stato raggiunto. */
  isStopped: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'good-night': { night: GoodNight | null }
  }
}
