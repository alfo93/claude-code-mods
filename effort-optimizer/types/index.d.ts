export type EffortChoice = {
  level: 'low' | 'medium' | 'high' | 'xhigh'
  reason: string
}

declare module 'claude-code' {
  interface PluginState {
    'effort-optimizer': { choice: EffortChoice | null }
  }
}
