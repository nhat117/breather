# Breather

A menu-bar / system-tray break reminder for macOS and Windows that also shows what your AI coding agents are doing
and how much Claude Code you've used. Electron + React + TypeScript + Vite. MIT licensed.

![Break screen](docs/break.png)

<p>
  <img src="docs/headsup.png" width="360" alt="Heads-up card before a break" />
  <img src="docs/settings.png" width="360" alt="Settings window" />
</p>

## Features

- **Break rhythm:** a 20-second eye break every 20 minutes of active work. Every 3rd break is a 5-minute long break. All of this is configurable.
  Idle time doesn't count as work, and being away for a long break's length (including sleep or lock) restarts the cycle.
- **Heads-up:** a small card 10 seconds before each break, with Start now, Snooze and Skip.
- **Break screen** on every display, with an animated cup that drains as the break runs. Snooze, Skip (Esc), generated rain
  sound and a chime at the end.
- **Keep awake:** set it manually, or it turns on automatically while an agent is working. It uses the system sleep blocker, so no admin rights are needed.
- **Agent sessions:** after you connect Claude Code, each session shows as Working, Needs you or Waiting.
- **Claude Code usage:** today, last 5 hours and 7 days, read from local logs (`~/.claude/projects`), with cost estimates
  from the public LiteLLM price list.
- Global shortcut `Ctrl/Cmd+Alt+B` to take a break now, launch at login, and pause for 30 min, 1 h, 2 h or until resumed.

## Develop

```bash
npm install
npm run dev          # hot-reload
npm test             # scheduler, hook-merge and bridge tests
npm run typecheck
```

Dev flags (after `npm run build`, run with `npx electron . <flag>`):

- `--demo-break` opens a break straight away
- `--demo-panel` opens the tray panel
- `--snap=<dir>` saves the panel, break, heads-up and settings windows as PNGs, then quits

## Package

```bash
npm run dist:mac     # dist/Breather-<v>.dmg
npm run dist:win     # dist/Breather Setup <v>.exe (best built on Windows or in CI)
```

Builds are unsigned. Sign them before sharing: macOS needs Developer ID and notarization, and Windows needs Authenticode.

## How agent tracking works

**Connect Claude Code** adds one hook per event to `~/.claude/settings.json`. It keeps all your existing settings and hooks,
and saves a backup as `settings.json.breather-backup`. Each hook runs `breather-hook.sh` (or `.cmd` on Windows), which runs a tiny
bridge script with Electron in Node mode. The bridge writes a small state file per session to
`<userData>/agents/`. It never stores prompts or replies, and it never prints to stdout. **Disconnect** removes only
Breather's hooks.

| Hook event | State |
|---|---|
| `UserPromptSubmit`, `PreToolUse`, `PostToolUse` | Working |
| `Notification`, `PreToolUse` for `AskUserQuestion` / `ExitPlanMode` | Needs you |
| `SessionStart`, `Stop` | Waiting |
| `SessionEnd` | removed |

A session stuck on Working for more than 15 minutes is shown as Waiting, so a crashed agent can't keep the computer awake.

## Project layout

```
src/main/scheduler.ts   break rhythm engine (pure, tested)
src/main/hooks.ts       Claude settings merge (pure, tested)
src/main/agents.ts      bridge install, connect/disconnect, session reader
src/main/usage.ts       Claude Code log parser and cost estimates
src/main/index.ts       tray, windows, tick loop, IPC
src/preload/index.ts    window.breather API
src/renderer/src/       React views: Panel, Break, HeadsUp, Settings
```

## Contributing

Issues and pull requests are welcome. Please run `npm test` and `npm run typecheck` before opening a PR.

## Roadmap

- Cursor, Gemini CLI and Codex session hooks
- Pause media and mute other audio during breaks
- Locked break that needs Touch ID or Windows Hello to skip
- Optional camera check that pauses the countdown while you're facing the screen
- App icon and auto-update (electron-updater)

## License

[MIT](LICENSE)
