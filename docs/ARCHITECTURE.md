# Architecture

PassKeeper is an Electron app split along the usual security boundary: a privileged **main process**, a sandboxed
**renderer** with no system access, and a thin **preload** bridge between them.

```
┌──────────────────────────── main process (Node) ────────────────────────────┐
│ main.js          builds the shared context (ctx), single-instance lock, timers │
│ vault-store.js   crypto + file format + settings, trash, log, authenticators   │
│ security-state.js sign-in throttle           backup.js  rolling backups        │
│ config.js        vault / backup locations     windows.js window, tray, hardening│
│ ipc/*.js         named handlers (vault, data, authenticator, login-window)      │
│ autotype*.js     global shortcut, window matching, chooser, SendInput helper    │
└───────────────▲──────────────────────────────────────────────────────────────┘
                │ ipcMain.handle / ipcRenderer.invoke   (every reply: {ok,…} | {ok:false,error})
┌───────────────┴───────────┐
│ preload.js (contextBridge)│  exposes window.api: a fixed list of functions, nothing generic
└───────────────▲───────────┘
┌───────────────┴──────────────────── renderer (sandboxed Chromium) ─────────────┐
│ index.html + css   ES modules in js/: core, ui, lock, vault, auth, health,       │
│ settings, app      pure helpers: sites.js, analysis.js (unit-tested)             │
└─────────────────────────────────────────────────────────────────────────────────┘
        shared/  (pure functions used by main, renderer and tests): totp, csv, importers,
                 spass, strength, audit (breach check), generator
```

## Design decisions

- **The renderer never sees the key or the file.** It asks for decrypted data through `api.getData()` while unlocked and
  sends changes back; the main process owns encryption, files and timers.
- **One IPC contract.** Handlers are registered through a helper that catches exceptions and answers `{ ok: false, error }`,
  so the interface can show a message instead of failing silently, and no stack trace or path leaks into the UI.
- **No framework, no bundler.** The interface is ES modules loaded straight from disk under `script-src 'self'`. There is
  no build step to compromise and no transpiled code to review. The cost is hand-written DOM code, kept manageable by a
  single `actions` registry (`data-act` attributes) instead of scattered listeners.
- **Pure logic is separated and tested.** Anything that decides something (TOTP, importers, strength, health analysis, URL
  resolution, auto-type matching) lives in a function with no DOM or Electron dependency and has unit tests.
- **Settings live inside the encrypted vault** and are validated against a schema on every read and write, so a tampered
  or older file cannot inject unexpected values.
- **Failure is explicit.** A corrupted vault, a vault changed by another computer, a missing vault folder, and a wrong
  password each produce a distinct, human-readable message and a recovery path (restore from backup, use another file).

## Lifecycle of an unlock

1. Renderer calls `api.unlockPassword(password)`.
2. The handler checks the persisted throttle, derives the KEK with scrypt, unwraps the DEK and decrypts the data.
3. On success it clears the throttle, writes a security-log entry, reports earlier failed attempts, starts the idle timer
   and registers the auto-type shortcut. On failure it records the failure and returns the wait time.
4. Locking zeroes the DEK, drops decrypted data, clears the clipboard if it holds a PassKeeper secret, and hides secret UI.
   The interface keeps a *resume point* (view, search, open item) so unlocking returns you to where you were.

## Testing strategy

| Layer | How |
|---|---|
| Crypto, file format, migration, recovery | `test/vault-store.test.js` (real files in temp folders) |
| Throttle, backups | `test/security-state.test.js`, `test/backup.test.js` |
| TOTP, importers, CSV, strength | `test/totp.test.js`, `test/importers.test.js`, `test/shared.test.js`, `test/strength.test.js` |
| Interface logic | `test/renderer-logic.test.js` loads the browser modules with dynamic `import()` |
| Auto-type matching | `test/autotype.test.js` |
| Whole app | During development the real app was launched with a throwaway profile and driven over the Chrome DevTools Protocol (first run, recovery, re-confirmation, import, restore, tray, auto-type into a stand-in window). `scripts/e2e/smoke.js` (run with `npm run test:e2e`, and against a packaged build with `PK_EXE=dist/win-unpacked/PassKeeper.exe`) does this for the demo vault: boot under the CSP, fonts, every page, drawer, quick launch, dialogs, both themes at a narrow width, locking, and no console errors. `scripts/e2e/regression-vault.js` and `regression-account.js` (`npm run test:e2e:regression`) cover a real profile: the first-run wizard, recovery, import, backup and restore, moving the vault, the tray and the sign-in throttle. Live auto-type depends on a machine's windows and focus, so it was run by hand and is not in the repository. |
