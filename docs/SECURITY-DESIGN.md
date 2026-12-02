# Security design

This document says what PassKeeper protects, how, and where the limits are. It is written for reviewers; if something here
disagrees with the code, the code is the truth and this is a bug.

## What is protected, and against whom

| Threat | Defence |
|---|---|
| Someone gets a copy of the vault file (stolen laptop, cloud-sync leak, backup) | The file is AES-256-GCM ciphertext. The key comes from a password stretched with scrypt (N=2^17, r=8, p=1, per-vault random salt). Guessing is limited by the strength of the password. |
| Someone with the file tampers with it | GCM authentication fails on any change; the key-wrapping record is bound to its KDF parameters with additional authenticated data (AAD), so parameters cannot be silently downgraded. |
| Someone at your unlocked computer for a few minutes | Auto-lock on idle (default 5 min), lock on minimise (optional), lock when the window is closed to the tray, clipboard cleared on lock. Sensitive actions (export, reveal a 2-step key, change protections) ask for the password again. |
| Someone guessing the password through the app | Sign-in is throttled after four wrong tries (30 s, 1 min, 5 min, 15 min) and the throttle is stored on disk, so restarting the app does not reset it. The next successful sign-in reports how many wrong attempts happened. |
| Someone guessing the PIN | The PIN is also sealed by the OS keychain (Electron `safeStorage`, Windows DPAPI), so the file alone is useless without the same Windows user; five wrong tries remove the PIN. |
| A malicious page or injected script in the app | The renderer has no Node access (`nodeIntegration: false`), `contextIsolation` and `sandbox` are on, the CSP is `default-src 'none'; script-src 'self'; connect-src 'none'`, navigation and new windows are denied, `webview` is denied, and all permission requests are refused. The renderer reaches the system only through a small named API in the preload script. |
| Tampering with the packaged app | Production builds flip Electron fuses: `RunAsNode` off, Node CLI inspector arguments off, `NODE_OPTIONS` off, `OnlyLoadAppFromAsar` on. Developer tools are disabled in packaged builds. |
| Shoulder-surfing and screen capture | Optional "hide from screenshots" (content protection). Passwords are masked until revealed. |
| Clipboard sniffing | Copied secrets are cleared after a configurable delay (default 30 s) and on lock, and only if the clipboard still holds that secret. |
| Password breaches | The vault-health check uses Have I Been Pwned *k-anonymity*: only the first five characters of each password's SHA-1 hash are sent, with response padding. The password and full hash never leave the machine. |
| A forgotten password | An optional recovery key (160 bits of randomness) wraps the same data key. It is shown once, can be printed or saved, and is never stored in readable form. |

## The demo code

Typing `1111` on the lock screen (as the password, or as a 4-digit PIN) opens the demo. This is deliberate and public, and it is not a way into the vault:

- It only **starts a separate PassKeeper process** in demo mode. That process has its own throwaway profile in a temporary folder, with invented data, and never reads the real vault, config, backups or security state. Everything the demo does (backups, moving the vault, erasing it, importing) happens inside that folder, which is deleted when the demo closes.
- The real process does not decrypt anything for it and does not count it as a wrong password. While the demo is open the real window is hidden and its auto-type shortcut is released; both return when the demo closes, and the real vault is still locked.
- `1111` can never be a real PIN: setting it is refused, so the code cannot shadow a real unlock. Real passwords must be at least 10 characters, so it cannot collide with one either.
- The demo has no tray icon, cannot change the Windows start-up setting, and ends when its window closes.
- Anyone who reaches your locked screen can open the demo. That is the intended use (showing the app to people) and gives them invented data only.

## Key hierarchy

```
password  --scrypt(N=2^17)-->  KEK(password) --unwrap-->
PIN       --scrypt(N=2^15)--> + OS keychain -->  DEK  (random 256-bit key)  --AES-256-GCM--> vault data
recovery key --scrypt(N=2^15)--> KEK(recovery) --unwrap-->
```

- The **data key (DEK)** is random and never derived from anything. Each unlock method holds its own *wrapped copy*.
- Changing the password creates a new salt and re-wraps the DEK. The data is not re-encrypted.
- Each wrap and the data are sealed with a fresh 96-bit random nonce and an AAD string that names the purpose and version
  (for example `passkeeper|v2|data`), so a blob cannot be replayed in the wrong role.
- Files are written to a temporary file and renamed into place, so a crash cannot leave a half-written vault. If the file
  changed on disk since it was opened (for example by a sync service from another computer), saving is refused rather than
  overwriting those changes.
- Older (version 1) vaults are upgraded in place on the next successful unlock.

## What is stored where

| Data | Where | Protection |
|---|---|---|
| Logins, notes, cards, identities, 2-step secrets, tags, trash, security log, settings | `vault.enc` | AES-256-GCM under the DEK |
| Key-wrapping records, KDF parameters | `vault.enc` (plain header) | Authenticated by AAD; no secrets in the clear |
| Failed-attempt counter and wait | `security.json` | Not secret. A local attacker can reset it, but that only helps against the in-app prompt, not against the encrypted file |
| Location of the vault and backups | `config.json` | Not secret |
| Backups | `backups/` | Same encrypted format as the vault |

Nothing sensitive is logged. The security log is itself encrypted inside the vault and capped at 300 entries.

## Network behaviour

PassKeeper makes no request unless a feature needs it, and each is user-initiated or an explicit setting:

- Have I Been Pwned range API (vault health). Hash prefix only.
- Site logos (off by default). Only the site's domain is requested, results are cached in memory only.
- Update check (reads GitHub's public releases API).
- Opening a login page hands the URL to the default browser.

## Auto-type

Auto-type needs to send keystrokes into other programs, so it is deliberately narrow:

- A persistent PowerShell helper uses `SendInput` with Unicode input, so special characters arrive exactly.
- By default it **asks first**: a small chooser shows which window will receive the text and which saved item matches it
  best (by web address, program name and window title). Typing starts only after you choose.
- It never types into PassKeeper's own windows, does nothing while the vault is locked (it brings PassKeeper forward instead),
  and cancels if you click away or press Esc.
- The text is typed from memory; it is not placed on the clipboard.

## Known limits

These are real, and they are stated so nobody assumes otherwise:

1. **No independent security audit.** The design follows well-known patterns, but nobody outside this project has reviewed it.
2. **Malware running as your Windows user can win.** While the vault is unlocked the data key is in memory, and anything
   that can read this process's memory, log keystrokes or read the screen can get at secrets. Every desktop password
   manager has this limit. Content protection and the clipboard timer reduce, not remove, exposure.
3. **Auto-type keystrokes can be observed** by a keylogger, as with any typing tool.
4. **JavaScript cannot reliably wipe memory.** The DEK buffer is zeroed on lock, but strings holding decrypted secrets are
   managed by the garbage collector.
5. **The installer is not code-signed**, so users must trust where they download it. Releases are built by CI from the tagged
   source to make that auditable.
6. **Recovery key and password are independent paths in.** Whoever has either can open the vault. Store the recovery key offline.
7. **The Samsung Pass importer** has been written against the documented export layout but has not been tested against a real file.

## Reviewing the code

Good places to start: `src/main/vault-store.js` (all cryptography), `src/main/security-state.js` (throttling),
`src/main/windows.js` (Electron hardening), `src/preload/preload.js` (the whole attack surface exposed to the renderer),
and `src/main/autotype.js` plus `src/main/autotype.ps1` (keystroke injection). `test/vault-store.test.js` shows the
guarantees the crypto is expected to keep.
