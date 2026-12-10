const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopPc', {
  isDesktopPc: true,
  appName: 'gestion antiquite PC',
  platform: process.platform,
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  openExternal: (url) => ipcRenderer.invoke('open-external-url', url),
});
