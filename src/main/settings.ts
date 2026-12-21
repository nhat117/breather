import { app } from 'electron'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { defaultRhythm, type RhythmSettings } from './scheduler'

export type DrinkTheme = 'tea' | 'coffee' | 'matcha'

export interface Settings {
  rhythm: RhythmSettings
  theme: DrinkTheme
  rain: boolean
  rainVolume: number
  endChime: boolean
  keepAwake: boolean
  keepAwakeWhileAgentsWork: boolean
  launchAtLogin: boolean
  shortcut: string
  showTimerInMenuBar: boolean
}

export const defaultSettings: Settings = {
  rhythm: defaultRhythm,
  theme: 'tea',
  rain: true,
  rainVolume: 0.35,
  endChime: true,
  keepAwake: false,
  keepAwakeWhileAgentsWork: true,
  launchAtLogin: false,
  shortcut: 'CommandOrControl+Alt+B',
  showTimerInMenuBar: true
}

const file = () => join(app.getPath('userData'), 'settings.json')

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(readFileSync(file(), 'utf8'))
    return { ...defaultSettings, ...raw, rhythm: { ...defaultRhythm, ...(raw.rhythm ?? {}) } }
  } catch {
    return structuredClone(defaultSettings)
  }
}

export function saveSettings(s: Settings) {
  mkdirSync(dirname(file()), { recursive: true })
  writeFileSync(file(), JSON.stringify(s, null, 2))
}
