const { contextBridge, ipcRenderer } = require('electron');

// The auto-type picker window gets ONLY these three calls. It sees names and usernames, never a password.
contextBridge.exposeInMainWorld('chooserApi', {
    data: () => ipcRenderer.invoke('chooser-data'),
    pick: (i, mode) => ipcRenderer.invoke('chooser-pick', { i, mode }),
    cancel: () => ipcRenderer.invoke('chooser-cancel')
});
