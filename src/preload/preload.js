const { contextBridge, ipcRenderer } = require('electron');

// The page gets ONLY these functions, nothing else from Node or Electron.
const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('api', {
    status: call('status'),
    createProfile: call('create-profile'),
    unlockPassword: call('unlock-password'),
    unlockPin: call('unlock-pin'),
    lock: call('lock'),
    getData: call('get-data'),
    saveCredentials: call('save-credentials'),
    saveSettings: call('save-settings'),
    setPin: call('set-pin'),
    removePin: call('remove-pin'),
    changePassword: call('change-password'),
    renameProfile: call('rename-profile'),
    importChrome: call('import-chrome'),
    openLogin: call('open-login'),
    openExternal: call('open-external'),
    importSpass: call('import-spass'),
    totpList: call('totp-list'),
    totpCodes: call('totp-codes'),
    totpAdd: call('totp-add'),
    totpUpdate: call('totp-update'),
    totpRemove: call('totp-remove'),
    totpSecret: call('totp-secret'),
    totpScan: call('totp-scan'),
    exportCsv: call('export-csv'),
    backupVault: call('backup-vault'),
    vaultInfo: call('vault-info'),
    revealVault: call('reveal-vault'),
    eraseVault: call('erase-vault'),
    audit: call('audit'),
    generate: call('generate'),
    copy: call('copy'),
    autotypeStatus: call('autotype-status'),
    onNotice: (cb) => ipcRenderer.on('notice', (event, message) => cb(message)),
    onActivity: (cb) => ipcRenderer.on('activity', () => cb()),
    onLocked: (cb) => ipcRenderer.on('vault-locked', () => cb())
});
