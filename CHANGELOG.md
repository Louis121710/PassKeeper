# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/) and the project uses
[semantic versioning](https://semver.org/).

## [Unreleased]

### Changed
- Interface redesign: a dark ink sidebar, hairline structure, square controls with notched corners, a faceted health gauge, status tags instead of pills, quiet row actions, and a split lock screen. Geist Sans and Geist Mono are bundled (SIL OFL). Icons were redrawn as angular glyphs at one stroke weight.
- New angular logo: chamfered tile and a faceted, straight-edged shield (app icon, tray, installer and in-app mark).

### Added
- A demo code: typing 1111 on the lock screen (password field or 4-digit PIN) opens an isolated, self-signing-in demo with invented accounts while the real vault stays locked and hidden; the real window returns when the demo closes. 1111 is reserved and cannot be set as a PIN.
- Sample Chrome and Bitwarden export files, importable with one click in the demo, and a richer demo vault.
- `npm run test:e2e` (a smoke test that drives the real app) and `npm run screenshots`.
- Demo mode is reachable from inside the app (first-run screen and Settings), shows a persistent demo banner, pre-fills the demo password, ships a richer set of invented accounts, and removes its throwaway profile when closed.

## [1.0.0]

First complete release.

### Added
- Encrypted vault (AES-256-GCM, scrypt, a random data key wrapped by the password, PIN and recovery key).
- Logins, secure notes, cards and identities with tags, favourites, search and a 30-day trash with undo.
- Vault health report: compromised (Have I Been Pwned, k-anonymity), reused, weak and old passwords, with guided password changes.
- Built-in authenticator (TOTP) with QR, image, setup-key and Google Authenticator export import, and a "Move my accounts" checklist.
- System-wide auto-type (default Ctrl+Shift+Space) with window matching, a chooser, and username, password and 2-step-code modes.
- Quick launch (Ctrl+K), open-in-default-browser sign-in, and resume-where-you-were after an auto-lock.
- Recovery key, sign-in throttling that survives restarts, an encrypted security log, and password re-confirmation for sensitive actions.
- Automatic and manual backups with restore; a vault location setting for synced folders with a conflict guard.
- Importers for Chrome and Edge, Bitwarden, 1Password, LastPass, Dashlane, Samsung Pass and generic CSV, with automatic format detection.
- Light and dark themes, first-run guide, help and shortcuts, system tray, start with Windows, update check, Windows installer.
- Opt-in site logos, screenshot blocking and lock on minimise.
- Unit tests, ESLint, GitHub Actions (CI, CodeQL, release) and Electron fuses in packaged builds.
