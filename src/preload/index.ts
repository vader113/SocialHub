import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi } from '../shared/types'

const api: AppApi = {
  accounts: {
    list: () => ipcRenderer.invoke('accounts:list'),
    getFacebookConfig: () => ipcRenderer.invoke('accounts:getFacebookConfig'),
    saveFacebookConfig: (appId, appSecret) =>
      ipcRenderer.invoke('accounts:saveFacebookConfig', appId, appSecret),
    connectFacebook: () => ipcRenderer.invoke('accounts:connectFacebook'),
    getInstagramConfig: () => ipcRenderer.invoke('accounts:getInstagramConfig'),
    saveInstagramConfig: (appId, appSecret) =>
      ipcRenderer.invoke('accounts:saveInstagramConfig', appId, appSecret),
    connectInstagram: () => ipcRenderer.invoke('accounts:connectInstagram'),
    getYoutubeConfig: () => ipcRenderer.invoke('accounts:getYoutubeConfig'),
    saveYoutubeConfig: (clientId, clientSecret) =>
      ipcRenderer.invoke('accounts:saveYoutubeConfig', clientId, clientSecret),
    connectYouTube: () => ipcRenderer.invoke('accounts:connectYouTube'),
    setDefault: (id) => ipcRenderer.invoke('accounts:setDefault', id),
    remove: (id) => ipcRenderer.invoke('accounts:remove', id)
  },
  media: {
    importVideo: () => ipcRenderer.invoke('media:importVideo'),
    list: () => ipcRenderer.invoke('media:list'),
    validate: (mediaId, platforms) => ipcRenderer.invoke('media:validate', mediaId, platforms)
  },
  posts: {
    list: () => ipcRenderer.invoke('posts:list'),
    save: (input) => ipcRenderer.invoke('posts:save', input),
    remove: (id) => ipcRenderer.invoke('posts:remove', id),
    runNow: (id) => ipcRenderer.invoke('posts:runNow', id)
  },
  settings: {
    getAutostart: () => ipcRenderer.invoke('settings:getAutostart'),
    setAutostart: (enabled) => ipcRenderer.invoke('settings:setAutostart', enabled),
    getDryRun: () => ipcRenderer.invoke('settings:getDryRun'),
    setDryRun: (enabled) => ipcRenderer.invoke('settings:setDryRun', enabled)
  }
}

contextBridge.exposeInMainWorld('api', api)
