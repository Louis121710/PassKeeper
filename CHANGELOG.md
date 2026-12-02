# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/) and the project uses
[semantic versioning](https://semver.org/).

## [1.0.0] - 2026-12-02

First complete release.

### Vault and security
- Encrypted vault: AES-256-GCM, scrypt, and a random data key wrapped separately by the password, the optional PIN (also sealed by the OS keychain) and the optional recovery key.
- Logins, secure notes, cards and identities, with tags, favourites, search and a 30-day trash with undo.
- Sign-in throttling that survives restarts, an encrypted security log, password re-confirmation for sensitive actions, clipboard auto-clear, optional screenshot blocking and lock on minimise.
- A stale-file guard that refuses to overwrite a vault changed by another computer, and atomic writes.
- Electron hardening: context isolation, sandbox, a strict CSP, denied navigation and permissions, and fuses (no run-as-node, no inspector) in packaged builds.

### Features
- Vault health report: compromised (Have I Been Pwned, k-anonymity), reused, weak and old passwords, with guided password changes.
- Built-in authenticator (TOTP, RFC 6238) with QR, image, setup-key and Google Authenticator export import, and a "Move my accounts" checklist.
- System-wide auto-type (default Ctrl+Shift+Space) with window matching, a chooser, and username, password and 2-step-code modes.
- Quick launch (Ctrl+K), open-in-default-browser sign-in, and resume-where-you-were after an auto-lock.
- Automatic and manual backups with restore, and a vault location setting for synced folders.
- Importers for Chrome and Edge, Bitwarden, 1Password, LastPass, Dashlane, Samsung Pass and generic CSV, with automatic format detection.
- System tray, start with Windows, update check, an installer and a portable build.

### Interface
- A designed interface: a dark ink sidebar, hairline structure, square controls with notched corners, a faceted health gauge, status tags, quiet row actions and a split lock screen. Light and dark themes. Geist Sans and Geist Mono are bundled (SIL OFL), and the icons are angular glyphs at one stroke weight.
- A new angular logo (chamfered tile and a faceted shield) for the app icon, tray, installer and in-app mark.

### Demo mode
- A demo with invented accounts, reachable from the first-run screen, Settings or `npm run demo`, with sample Chrome and Bitwarden files that import with one click. It never touches a real vault and deletes its profile when closed.
- A demo code: typing `1111` on the lock screen (password field or 4-digit PIN) opens the demo in a separate process while the real vault stays locked and hidden; the real window returns when the demo closes. `1111` is reserved and cannot be set as a PIN.

### Quality
- 66 unit tests, a 35-check end-to-end smoke test (source, unpacked, portable and installed builds) and 72 regression checks, with a written [test report](docs/TEST-REPORT.md).
- ESLint, `npm audit` on all dependencies (including Electron), CodeQL, Dependabot, and GitHub Actions for CI and tag-triggered releases.
- Electron 45.6, ESLint 10, `@electron/fuses` 2 and a patched `tar` for the build tooling.
