export type TurnMeterLabel = string | null

declare module 'claude-code' {
  interface PluginState {
    'turn-meter': { label: TurnMeterLabel }
  }
}
