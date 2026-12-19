import { app } from 'electron'
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'

export const START_HIDDEN_ARG = '--hidden'

const LINUX_AUTOSTART_DIR = join(homedir(), '.config', 'autostart')
const LINUX_DESKTOP_FILE = join(LINUX_AUTOSTART_DIR, 'socialhub.desktop')

function quoteIfNeeded(value: string): string {
  return /\s/.test(value) ? `"${value}"` : value
}

function linuxLaunchCommand(): string {
  const parts = [process.execPath]
  if (!app.isPackaged) parts.push(app.getAppPath())
  parts.push(START_HIDDEN_ARG)
  return parts.map(quoteIfNeeded).join(' ')
}

export function getAutostart(): boolean {
  if (process.platform === 'linux') return existsSync(LINUX_DESKTOP_FILE)
  return app.getLoginItemSettings().openAtLogin
}

export function setAutostart(enabled: boolean): boolean {
  if (process.platform === 'linux') {
    if (enabled) {
      mkdirSync(LINUX_AUTOSTART_DIR, { recursive: true })
      writeFileSync(
        LINUX_DESKTOP_FILE,
        [
          '[Desktop Entry]',
          'Type=Application',
          'Name=SocialHub',
          'Comment=Schedule and publish short videos',
          `Exec=${linuxLaunchCommand()}`,
          'Terminal=false',
          'X-GNOME-Autostart-enabled=true',
          ''
        ].join('\n')
      )
    } else if (existsSync(LINUX_DESKTOP_FILE)) {
      unlinkSync(LINUX_DESKTOP_FILE)
    }
    return getAutostart()
  }

  app.setLoginItemSettings({ openAtLogin: enabled, args: [START_HIDDEN_ARG] })
  return getAutostart()
}
