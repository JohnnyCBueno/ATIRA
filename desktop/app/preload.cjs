const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('atiraDesktop', {
  deviceSync: {
    status: () => ipcRenderer.invoke('device-sync:status'),
    createOffer: () => ipcRenderer.invoke('device-sync:create-offer'),
    acceptCode: (code) => ipcRenderer.invoke('device-sync:accept-code', code),
    exportFile: (pairId) => ipcRenderer.invoke('device-sync:export', pairId),
    importFile: () => ipcRenderer.invoke('device-sync:import'),
    revoke: (pairId) => ipcRenderer.invoke('device-sync:revoke', pairId),
  },
  repository: {
    read: () => ipcRenderer.invoke('repository:read'),
    write: (state) => ipcRenderer.invoke('repository:write', state),
  },
  collector: {
    request: (path) => ipcRenderer.invoke('collector:read', path),
    status: () => ipcRenderer.invoke('collector:status'),
    setPaused: (paused) => ipcRenderer.invoke('collector:set-paused', Boolean(paused)),
    setLaunchAtLogin: (enabled) => ipcRenderer.invoke('collector:set-launch-at-login', Boolean(enabled)),
    delete: (range) => ipcRenderer.invoke('collector:delete', range),
    createBrowserPairingCode: () => ipcRenderer.invoke('collector:browser-pairing-code'),
    unpairBrowser: () => ipcRenderer.invoke('collector:browser-unpair'),
    disconnectHuaweiHealth: () => ipcRenderer.invoke('collector:huawei-disconnect'),
  },
});
