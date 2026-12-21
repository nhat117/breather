import {
  app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen, powerMonitor, powerSaveBlocker, globalShortcut
} from 'electron'
import { join } from 'node:path'
import { Scheduler, type SchedulerEvent } from './scheduler'
import { loadSettings, saveSettings, defaultSettings, type Settings } from './settings'
import { connectClaude, disconnectClaude, isClaudeConnected, readSessions, type AgentSession } from './agents'
import { readClaudeUsage, type UsageSummary } from './usage'

const isMac = process.platform === 'darwin'

if (!app.requestSingleInstanceLock()) app.quit()

let settings: Settings
let scheduler: Scheduler
let tray: Tray | null = null
let panel: BrowserWindow | null = null
let settingsWin: BrowserWindow | null = null
let headsUpWin: BrowserWindow | null = null
let breakWins: BrowserWindow[] = []
let sessions: AgentSession[] = []
let claudeConnected = false
let usage: UsageSummary | null = null
let usageError: string | null = null
let blockerId: number | null = null
let suspendedAt: number | null = null

// ---------- windows ----------

function load(win: BrowserWindow, route: string) {
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#${route}`)
  else win.loadFile(join(__dirname, '../renderer/index.html'), { hash: route })
}

const webPreferences = () => ({ preload: join(__dirname, '../preload/index.js'), sandbox: true })

function createPanel() {
  panel = new BrowserWindow({
    width: 360, height: 640, show: false, frame: false, resizable: false, movable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, transparent: isMac,
    vibrancy: isMac ? 'popover' : undefined, backgroundColor: isMac ? '#00000000' : '#1c1b19',
    webPreferences: webPreferences()
  })
  load(panel, '/panel')
  panel.on('blur', () => panel?.hide())
}

function togglePanel() {
  if (!panel || !tray) return
  if (panel.isVisible()) return panel.hide()
  const tb = tray.getBounds()
  const { width, height } = panel.getBounds()
  const area = screen.getDisplayNearestPoint({ x: tb.x, y: tb.y }).workArea
  let x = Math.round(tb.x + tb.width / 2 - width / 2)
  let y = isMac ? tb.y + tb.height + 4 : tb.y - height - 4
  // Windows taskbar may be on any edge; clamp into the work area.
  x = Math.min(Math.max(x, area.x + 4), area.x + area.width - width - 4)
  y = Math.min(Math.max(y, area.y + 4), area.y + area.height - height - 4)
  panel.setPosition(x, y, false)
  panel.show()
  panel.focus()
}

function openSettings() {
  if (settingsWin) return settingsWin.focus()
  settingsWin = new BrowserWindow({
    width: 520, height: 680, title: 'Breather Settings', backgroundColor: '#1c1b19',
    autoHideMenuBar: true, webPreferences: webPreferences()
  })
  load(settingsWin, '/settings')
  settingsWin.on('closed', () => (settingsWin = null))
  if (isMac) app.dock?.show()
  settingsWin.on('closed', () => isMac && app.dock?.hide())
}

function showHeadsUp() {
  if (headsUpWin) return
  const area = screen.getPrimaryDisplay().workArea
  const w = 360, h = 132
  headsUpWin = new BrowserWindow({
    width: w, height: h, x: area.x + area.width - w - 16, y: area.y + (isMac ? 16 : area.height - h - 16),
    frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true, show: false,
    transparent: true, backgroundColor: '#00000000', webPreferences: webPreferences()
  })
  headsUpWin.setAlwaysOnTop(true, 'floating')
  headsUpWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  load(headsUpWin, '/headsup')
  headsUpWin.once('ready-to-show', () => headsUpWin?.showInactive())
  headsUpWin.on('closed', () => (headsUpWin = null))
}

function closeHeadsUp() {
  headsUpWin?.close()
  headsUpWin = null
}

function showBreak() {
  closeHeadsUp()
  panel?.hide()
  if (breakWins.length) return
  const primaryId = screen.getPrimaryDisplay().id
  for (const d of screen.getAllDisplays()) {
    const primary = d.id === primaryId
    const win = new BrowserWindow({
      ...d.bounds, frame: false, show: false, resizable: false, movable: false, minimizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, enableLargerThanScreen: true,
      backgroundColor: '#14120f', hasShadow: false, webPreferences: webPreferences()
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    load(win, primary ? '/break' : '/break-secondary')
    win.once('ready-to-show', () => {
      win.setBounds(d.bounds)
      win.show()
      if (primary) win.focus()
    })
    breakWins.push(win)
  }
}

function closeBreak() {
  for (const w of breakWins) if (!w.isDestroyed()) w.close()
  breakWins = []
}

// ---------- state ----------

function effectiveKeepAwake() {
  return settings.keepAwake || (settings.keepAwakeWhileAgentsWork && sessions.some((s) => s.state === 'working'))
}

function applyKeepAwake() {
  const want = effectiveKeepAwake()
  if (want && blockerId === null) blockerId = powerSaveBlocker.start('prevent-display-sleep')
  if (!want && blockerId !== null) {
    powerSaveBlocker.stop(blockerId)
    blockerId = null
  }
}

function snapshot() {
  const s = scheduler.state
  return {
    phase: s.phase,
    remainingSec: s.remainingSec,
    breakSec: s.breakSec,
    breakKind: s.breakKind,
    secondsUntilBreak: scheduler.secondsUntilBreak,
    pausedUntil: s.pausedUntil,
    breaksTaken: s.breaksTaken,
    breaksSkipped: s.breaksSkipped,
    keepAwake: effectiveKeepAwake(),
    sessions,
    claudeConnected,
    usage,
    usageError,
    settings,
    platform: process.platform
  }
}
export type Snapshot = ReturnType<typeof snapshot>

function broadcast() {
  const snap = snapshot()
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('state', snap)
  updateTray()
}

const fmt = (sec: number) => {
  if (sec >= 3600) return `${Math.floor(sec / 3600)}h${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}`
  if (sec >= 60) return `${Math.ceil(sec / 60)}m`
  return `${sec}s`
}

function updateTray() {
  if (!tray) return
  const s = scheduler.state
  const label =
    s.phase === 'paused' ? 'paused'
      : s.phase === 'onBreak' ? `break ${fmt(s.remainingSec)}`
        : s.phase === 'headsUp' ? `break in ${s.remainingSec}s`
          : fmt(scheduler.secondsUntilBreak)
  const attention = sessions.some((x) => x.state === 'needsAttention') ? ' •' : ''
  if (isMac) tray.setTitle(settings.showTimerInMenuBar ? ` ${label}${attention}` : attention, { fontType: 'monospacedDigit' })
  tray.setToolTip(`Breather: ${s.phase === 'working' ? `next break in ${label}` : label}`)
}

function handle(events: SchedulerEvent[]) {
  for (const e of events) {
    if (e.type === 'headsUp') showHeadsUp()
    if (e.type === 'breakStarted') showBreak()
    if (e.type === 'breakEnded') closeBreak()
  }
  if (scheduler.state.phase !== 'headsUp') closeHeadsUp()
}

function tick() {
  handle(scheduler.tick(powerMonitor.getSystemIdleTime(), Date.now()))
  broadcast()
}

async function refreshUsage() {
  try {
    usage = await readClaudeUsage()
    usageError = null
  } catch (e) {
    usageError = String((e as Error).message ?? e)
  }
  broadcast()
}

function refreshAgents() {
  sessions = readSessions()
  claudeConnected = isClaudeConnected()
  applyKeepAwake()
}

// ---------- actions ----------

type Action =
  | { type: 'startBreak'; kind?: 'short' | 'long' }
  | { type: 'skip' } | { type: 'snooze' } | { type: 'resume' }
  | { type: 'pause'; minutes: number | null }
  | { type: 'toggleKeepAwake' } | { type: 'openSettings' } | { type: 'quit' }
  | { type: 'refreshUsage' } | { type: 'connectClaude' } | { type: 'disconnectClaude' }
  | { type: 'resetSettings' }

async function act(a: Action): Promise<{ ok: boolean; error?: string }> {
  try {
    switch (a.type) {
      case 'startBreak': handle(scheduler.startBreakNow(a.kind)); break
      case 'skip': handle(scheduler.skip()); break
      case 'snooze': handle(scheduler.snooze()); break
      case 'pause': scheduler.pause(a.minutes, Date.now()); closeBreak(); closeHeadsUp(); break
      case 'resume': handle(scheduler.resume()); break
      case 'toggleKeepAwake': updateSettings({ keepAwake: !settings.keepAwake }); break
      case 'openSettings': panel?.hide(); openSettings(); break
      case 'quit': app.quit(); break
      case 'refreshUsage': await refreshUsage(); break
      case 'connectClaude': connectClaude(); refreshAgents(); break
      case 'disconnectClaude': disconnectClaude(); refreshAgents(); break
      case 'resetSettings': updateSettings(loadDefaults()); break
    }
    broadcast()
    return { ok: true }
  } catch (e) {
    return { ok: false, error: String((e as Error).message ?? e) }
  }
}

function loadDefaults(): Settings {
  return structuredClone(defaultSettings)
}

function registerShortcut() {
  globalShortcut.unregisterAll()
  try {
    globalShortcut.register(settings.shortcut, () => act({ type: 'startBreak' }))
  } catch { /* invalid accelerator */ }
}

function updateSettings(patch: Partial<Settings>) {
  const prevShortcut = settings.shortcut
  settings = { ...settings, ...patch, rhythm: { ...settings.rhythm, ...(patch.rhythm ?? {}) } }
  saveSettings(settings)
  scheduler.setRhythm(settings.rhythm)
  app.setLoginItemSettings({ openAtLogin: settings.launchAtLogin })
  if (settings.shortcut !== prevShortcut) registerShortcut()
  applyKeepAwake()
  broadcast()
}

// ---------- boot ----------

function trayImage() {
  const dir = app.isPackaged ? join(process.resourcesPath, 'icons') : join(app.getAppPath(), 'resources')
  const img = nativeImage.createFromPath(join(dir, isMac ? 'trayTemplate.png' : 'tray.png'))
  if (isMac) img.setTemplateImage(true)
  return img
}

app.whenReady().then(() => {
  if (isMac) app.dock?.hide()
  settings = loadSettings()
  scheduler = new Scheduler(settings.rhythm)

  ipcMain.handle('state:get', () => snapshot())
  ipcMain.handle('action', (_e, a: Action) => act(a))
  ipcMain.handle('settings:set', (_e, patch: Partial<Settings>) => updateSettings(patch))

  tray = new Tray(trayImage())
  tray.on('click', togglePanel)
  tray.on('right-click', () =>
    tray?.popUpContextMenu(Menu.buildFromTemplate([
      { label: 'Take a break now', click: () => act({ type: 'startBreak' }) },
      { label: 'Settings…', click: openSettings },
      { type: 'separator' },
      { label: 'Quit Breather', click: () => app.quit() }
    ]))
  )
  createPanel()
  registerShortcut()

  powerMonitor.on('suspend', () => (suspendedAt = Date.now()))
  powerMonitor.on('lock-screen', () => (suspendedAt ??= Date.now()))
  const wake = () => {
    if (suspendedAt === null) return
    const away = Math.round((Date.now() - suspendedAt) / 1000)
    suspendedAt = null
    handle(scheduler.tick(away, Date.now())) // time away counts as rest
  }
  powerMonitor.on('resume', wake)
  powerMonitor.on('unlock-screen', wake)
  screen.on('display-added', () => breakWins.length && (closeBreak(), showBreak()))
  screen.on('display-removed', () => breakWins.length && (closeBreak(), showBreak()))

  refreshAgents()
  setInterval(tick, 1000)
  setInterval(refreshAgents, 2000)
  refreshUsage()
  setInterval(refreshUsage, 5 * 60_000)

  // Developer aid: `electron . --snap=<dir>` saves the panel and break screen as PNGs, then quits.
  const snapArg = process.argv.find((a) => a.startsWith('--snap='))
  if (snapArg) snapWindows(snapArg.slice('--snap='.length))

  // Developer aid: `npm run dev -- --demo-break` opens a break straight away.
  if (process.argv.includes('--demo-break')) act({ type: 'startBreak' })
  if (process.argv.includes('--demo-panel')) setTimeout(togglePanel, 800)
})

async function snapWindows(dir: string) {
  const { writeFileSync, mkdirSync } = await import('node:fs')
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
  mkdirSync(dir, { recursive: true })
  await wait(2500)
  togglePanel()
  await wait(1200)
  if (panel) writeFileSync(join(dir, 'panel.png'), (await panel.webContents.capturePage()).toPNG())
  panel?.hide()
  await act({ type: 'startBreak', kind: 'long' })
  await wait(2500)
  if (breakWins[0]) writeFileSync(join(dir, 'break.png'), (await breakWins[0].webContents.capturePage()).resize({ width: 1200 }).toPNG())
  await act({ type: 'skip' })
  scheduler.state.phase = 'headsUp'
  scheduler.state.remainingSec = 8
  showHeadsUp()
  await wait(1500)
  if (headsUpWin) writeFileSync(join(dir, 'headsup.png'), (await headsUpWin.webContents.capturePage()).toPNG())
  openSettings()
  await wait(1500)
  if (settingsWin) writeFileSync(join(dir, 'settings.png'), (await settingsWin.webContents.capturePage()).toPNG())
  app.quit()
}

app.on('second-instance', togglePanel)
app.on('window-all-closed', () => { /* tray app: keep running */ })
app.on('will-quit', () => globalShortcut.unregisterAll())
