"use strict";
const { contextBridge, ipcRenderer } = require('electron');

// The page gets ONLY these functions, nothing else from Node or Electron.
// Every call goes to a handler in the main process that answers { ok: true, ... } or { ok: false, error }.
const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('api', {
    // sign-in and account
    status: call('status'),
    createProfile: call('create-profile'),
    unlockPassword: call('unlock-password'),
    unlockPin: call('unlock-pin'),
    recoverVault: call('recover-vault'),
    lock: call('lock'),
    getData: call('get-data'),
    saveCredentials: call('save-credentials'),
    saveAll: call('save-all'),
    saveSettings: call('save-settings'),
    setPin: call('set-pin'),
    removePin: call('remove-pin'),
    changePassword: call('change-password'),
    renameProfile: call('rename-profile'),
    createRecoveryKey: call('create-recovery-key'),
    securityLog: call('security-log'),
    eraseVault: call('erase-vault'),

    // where the vault lives, backups
    vaultInfo: call('vault-info'),
    revealVault: call('reveal-vault'),
    moveVault: call('move-vault'),
    useVaultFile: call('use-vault-file'),
    useDefaultVault: call('use-default-vault'),
    backupVault: call('backup-vault'),
    backupNow: call('backup-now'),
    listBackups: call('list-backups'),
    chooseBackupDir: call('choose-backup-dir'),
    resetBackupDir: call('reset-backup-dir'),
    revealBackups: call('reveal-backups'),
    restoreBackup: call('restore-backup'),

    // import / export
    importFile: call('import-file'),
    importDemoSample: call('import-demo-sample'),
    importSpass: call('import-spass'),
    exportCsv: call('export-csv'),

    // websites
    openLogin: call('open-login'),
    openExternal: call('open-external'),
    siteIcon: call('site-icon'),

    // 2-step codes
    totpList: call('totp-list'),
    totpCodes: call('totp-codes'),
    totpAdd: call('totp-add'),
    totpUpdate: call('totp-update'),
    totpRemove: call('totp-remove'),
    totpSecret: call('totp-secret'),
    totpScan: call('totp-scan'),

    // tools
    saveText: call('save-text'),
    audit: call('audit'),
    generate: call('generate'),
    copy: call('copy'),
    autotypeStatus: call('autotype-status'),
    appInfo: call('app-info'),
    checkUpdates: call('check-updates'),
    openDemo: call('open-demo'),

    // events from the main process
    onNotice: (cb) => ipcRenderer.on('notice', (event, message) => cb(message)),
    onActivity: (cb) => ipcRenderer.on('activity', () => cb()),
    onLocked: (cb) => ipcRenderer.on('vault-locked', () => cb())
});
