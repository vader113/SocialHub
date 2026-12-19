import { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage } from 'electron'
import { join } from 'path'
import { accounts, openDb, media, posts, scheduler, settings } from './db'
import { probeVideo, validateForPlatforms } from './media'
import { isDryRun, runDueNow, startScheduler, stopScheduler } from './scheduler'
import {
  connectFacebook,
  getAppConfig,
  saveAppConfig
} from './platforms/facebook'
import {
  connectInstagram,
  getInstagramAppConfig,
  saveInstagramAppConfig
} from './platforms/instagram'
import {
  connectYouTube,
  getYoutubeAppConfig,
  saveYoutubeAppConfig
} from './platforms/youtube'
import { stopMediaHost } from './media-host'
import { getAutostart, setAutostart, START_HIDDEN_ARG } from './autostart'
import type { PostInput } from '../shared/types'
import { z } from 'zod'

if (process.platform === 'linux') {
  app.disableHardwareAcceleration()
  app.commandLine.appendSwitch('disable-dev-shm-usage')
  if (!process.env.WAYLAND_DISPLAY) app.commandLine.appendSwitch('ozone-platform', 'x11')
  const desktop = process.env.XDG_CURRENT_DESKTOP ?? ''
  app.commandLine.appendSwitch('password-store', /KDE/i.test(desktop) ? 'kwallet6' : 'gnome-libsecret')
}

const startedHidden = process.argv.includes(START_HIDDEN_ARG) || app.getLoginItemSettings().wasOpenedAtLogin

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

if (!app.requestSingleInstanceLock()) {
  app.quit()
}

app.on('second-instance', () => showWindow())

function showWindow(): void {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: !startedHidden,
    title: 'SocialHub',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: false
    }
  })

  mainWindow.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      mainWindow?.hide()
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function updateTrayTooltip(): void {
  if (!tray) return
  const next = scheduler.nextScheduledAt()
  const text = next
    ? `SocialHub — next post ${new Date(next).toLocaleString()}`
    : 'SocialHub — nothing scheduled'
  tray.setToolTip(text)
}

function createTray(): void {
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  )
  tray = new Tray(icon)
  updateTrayTooltip()
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open SocialHub', click: () => showWindow() },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          quitting = true
          app.quit()
        }
      }
    ])
  )
  tray.on('click', () => showWindow())
}

function registerIpc(): void {
  ipcMain.handle('media:importVideo', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Choose a vertical video',
      properties: ['openFile'],
      filters: [{ name: 'Video', extensions: ['mp4', 'mov'] }]
    })
    if (result.canceled || result.filePaths.length === 0) return null
    const info = await probeVideo(result.filePaths[0])
    return media.insert(info)
  })

  ipcMain.handle('media:list', () => media.list())

  ipcMain.handle('media:validate', (_e, mediaId: number, platforms: string[]) => {
    const item = media.get(mediaId)
    if (!item) throw new Error('Media not found')
    return validateForPlatforms(item, platforms as any)
  })

  const postInputSchema = z.object({
    id: z.number().int().positive().optional(),
    caption: z.string().max(2200),
    mediaId: z.number().int().positive().nullable(),
    platforms: z.array(z.enum(['facebook', 'instagram', 'youtube'])),
    scheduledAt: z.string().nullable()
  })

  ipcMain.handle('posts:list', () => posts.list())

  ipcMain.handle('posts:save', (_e, raw: unknown) => {
    const input: PostInput = postInputSchema.parse(raw)
    if (input.scheduledAt) {
      const when = Date.parse(input.scheduledAt)
      if (Number.isNaN(when)) throw new Error('Invalid schedule time')
      const max = Date.now() + 30 * 24 * 60 * 60 * 1000
      if (when > max) throw new Error('Posts can be scheduled up to 30 days ahead')
    }
    const saved = posts.save(input)
    updateTrayTooltip()
    return saved
  })

  ipcMain.handle('posts:remove', (_e, id: number) => {
    posts.remove(id)
    updateTrayTooltip()
  })

  ipcMain.handle('posts:runNow', (_e, id: number) => {
    posts.runNow(id)
    runDueNow()
  })

  ipcMain.handle('settings:getAutostart', () => getAutostart())
  ipcMain.handle('settings:setAutostart', (_e, enabled: boolean) => setAutostart(enabled))

  ipcMain.handle('accounts:list', () => accounts.list())
  ipcMain.handle('accounts:getFacebookConfig', () => getAppConfig())
  ipcMain.handle('accounts:saveFacebookConfig', (_e, appId: string, appSecret: string | null) =>
    saveAppConfig(appId, appSecret)
  )
  ipcMain.handle('accounts:connectFacebook', () => connectFacebook())
  ipcMain.handle('accounts:getInstagramConfig', () => getInstagramAppConfig())
  ipcMain.handle('accounts:saveInstagramConfig', (_e, appId: string, appSecret: string | null) =>
    saveInstagramAppConfig(appId, appSecret)
  )
  ipcMain.handle('accounts:connectInstagram', () => connectInstagram())
  ipcMain.handle('accounts:getYoutubeConfig', () => getYoutubeAppConfig())
  ipcMain.handle('accounts:saveYoutubeConfig', (_e, clientId: string, clientSecret: string | null) =>
    saveYoutubeAppConfig(clientId, clientSecret)
  )
  ipcMain.handle('accounts:connectYouTube', () => connectYouTube())
  ipcMain.handle('accounts:setDefault', (_e, id: number) => accounts.setDefault(id))
  ipcMain.handle('accounts:remove', (_e, id: number) => {
    accounts.remove(id)
    updateTrayTooltip()
  })

  ipcMain.handle('settings:getDryRun', () => isDryRun())
  ipcMain.handle('settings:setDryRun', (_e, enabled: boolean) => {
    settings.set('dryRun', enabled ? '1' : '0')
    return isDryRun()
  })
}

app.whenReady().then(() => {
  openDb()
  registerIpc()
  createWindow()
  createTray()
  startScheduler(updateTrayTooltip)

  app.on('activate', () => showWindow())
})

app.on('before-quit', () => {
  quitting = true
  stopScheduler()
  stopMediaHost()
})

app.on('window-all-closed', () => {
  // Keep running in the tray; the scheduler stays alive.
})
