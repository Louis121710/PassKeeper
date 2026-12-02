<div align="center">

<img src="assets/icon.png" width="112" alt="PassKeeper logo: an angular shield with a keyhole">

# PassKeeper

**A local-first, encrypted password manager for Windows, with a built-in authenticator and system-wide auto-type.**

[![CI](https://github.com/OWNER/PassKeeper/actions/workflows/ci.yml/badge.svg)](https://github.com/OWNER/PassKeeper/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Electron](https://img.shields.io/badge/Electron-44-47848f)
![Platform](https://img.shields.io/badge/platform-Windows-0078d4)

![The vault](docs/screenshots/02-vault.png)

</div>

PassKeeper keeps your logins, cards, notes and 2-step codes in one encrypted file on **your** computer. There is no account,
no server and no telemetry. The only network requests it can make are ones you switch on: the breach check
(k-anonymity, so your passwords never leave the machine), site logos, and the update check.

> **Status:** a complete, working desktop app and a portfolio project. It has **not** had an independent security audit
> (see [Security](#security)). Treat it accordingly before trusting it with the only copy of anything important.

## Features

| | |
|---|---|
| **Vault** | Logins, secure notes, cards and identities. Tags, favourites, search, a 30-day trash with undo, a password generator with strength meter. |
| **Vault health** | A Google-Password-Manager-style report: compromised (Have I Been Pwned), reused, weak and old passwords, each with a plain-language explanation and a *Change password* flow that opens the right page. |
| **Authenticator** | Built-in 2-step codes (TOTP, RFC 6238). Add by scanning a QR on screen, from an image, a setup key, or a Google Authenticator export. A "Move my accounts" checklist walks you through leaving another app. |
| **Auto-type** | Press **Ctrl+Shift+Space** over *any* window (a browser, a game launcher, a desktop app) and PassKeeper types the username, password or 2-step code for you. Works where browser extensions can't. |
| **Quick launch** | **Ctrl+K** finds any item, opens its login page in your default browser and copies the password. |
| **Recovery key** | A forgotten password is not the end of the vault: an optional one-time recovery key re-opens it. |
| **Backups** | Automatic rolling backups, one-click restore, and the option to keep the vault in a OneDrive / Google Drive / Dropbox folder to sync between computers (with a conflict guard). |
| **Import / export** | Chrome and Edge, Bitwarden, 1Password, LastPass, Dashlane, Samsung Pass, and generic CSV files (the format is detected automatically). |
| **Polish** | Light and dark themes, first-run guide, keyboard shortcuts, system tray, start with Windows, an installer. |

<details>
<summary>More screenshots</summary>

| | |
|---|---|
| ![Vault health](docs/screenshots/05-health.png) | ![Authenticator](docs/screenshots/04-authenticator.png) |
| ![Item](docs/screenshots/03-item.png) | ![Settings](docs/screenshots/07-settings.png) |
| ![Lock screen](docs/screenshots/01-lock.png) | ![Generator](docs/screenshots/06-generator.png) |
| ![Dark theme](docs/screenshots/08-dark.png) | ![Quick launch](docs/screenshots/09-quick-launch.png) |

</details>

## Design

The interface is built like an instrument, not a web form. Structure comes from hairlines and a dark ink sidebar instead of shadows and rounded cards. Shapes are square, and key surfaces carry one notched corner, the same cut as the logo. [Geist](https://vercel.com/font) Sans is used for reading and Geist Mono for anything that is data (hosts, counts, dates, codes), and the fonts ship inside the app, so nothing is fetched at runtime. There is one accent colour, and status is shown in text colour rather than coloured fills. The tokens and rules are written at the top of [src/renderer/style.css](src/renderer/style.css).

## Security

The design is documented in [docs/SECURITY-DESIGN.md](docs/SECURITY-DESIGN.md). In short:

- **AES-256-GCM** encrypts everything; the file is written atomically so a crash cannot corrupt it.
- Your password is stretched with **scrypt** (N=2^17, r=8, p=1) into a key-wrapping key. That key unlocks a random 256-bit
  data key, so changing the password never re-encrypts the vault and a PIN or recovery key can unlock the same data key.
- The optional **PIN** is also sealed by the OS keychain (Windows DPAPI) and limited to 5 tries.
- **Sign-in throttling** that survives restarts, an encrypted **security log**, and password **re-confirmation** before
  exports, showing 2-step keys and turning protections off.
- The clipboard is cleared after a delay and when the vault locks; the window can be hidden from screenshots.
- Electron is locked down: `contextIsolation`, `sandbox`, no Node in the renderer, a strict CSP with no inline script,
  denied permissions and navigation, and production **Electron fuses** (no run-as-node, no inspector).
- Dependency audit, linting, tests and CodeQL run in CI.

Not done, and said plainly: no independent audit, the installer is not code-signed, and the data key lives in process
memory while the vault is unlocked (as with every desktop password manager). See [SECURITY.md](SECURITY.md) to report a problem.

## Try it without any real data

PassKeeper has a built-in **demo mode**: a throwaway profile full of invented accounts (weak, reused, old and breached passwords, notes, a card, an identity, 2-step codes, a trash and some security history), plus sample Chrome and Bitwarden export files you can import with one click, so every feature has something to show. It never touches a real vault and deletes itself when the window closes.

- **To show someone, type `1111` on the lock screen** (as the password, or as a 4-digit PIN). A demo opens by itself and signs in; your real vault stays locked and hidden behind it. When you close the demo, your own window comes back, still locked. The code never unlocks anything (see [the security notes](docs/SECURITY-DESIGN.md#the-demo-code)).
- In the app: on the first-run screen choose **Try the demo with fake accounts**, or later **Settings, About, Try the demo**.
- From a terminal: `npm run demo` (source) or `PassKeeper.exe --demo` (installed). The password is filled in for you.

## Install

Download the installer from the [Releases](../../releases) page. Windows SmartScreen will warn about an unrecognised
publisher because the build is not code-signed; choose *More info* then *Run anyway* if you trust where you got it.

## Run from source

Requires [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm start        # run the app
npm run demo     # run with invented accounts in a throwaway profile (password: demo-password-1234)
npm test         # unit tests
npm run test:e2e # drives the real app in demo mode (opens a window for about a minute)
npm run screenshots   # regenerates docs/screenshots from the demo vault
npm run lint
npm run dist     # build the installer into dist/
```

Demo mode never touches a real vault, so it is the safest way to look around.

## How it is built

```
src/main       Electron main process: crypto vault, IPC handlers, auto-type, backups, tray
src/preload    The only bridge between the interface and the main process (contextBridge)
src/renderer   The interface: plain ES modules, no framework, no build step
src/shared     Pure logic used by both sides and by the tests (TOTP, CSV, importers, strength, breach audit)
test           node:test unit tests (crypto, throttling, backups, TOTP, importers, auto-type matching, interface logic)
```

Why no framework or bundler? The interface is small enough not to need one, and a strict `script-src 'self'`
Content-Security-Policy is simpler to reason about when the code that runs is the code in the repository.
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data flow and [docs/ROADMAP.md](docs/ROADMAP.md) for what comes next
(browser extension, phone app and encrypted sync).

## Testing

`npm test` runs 63 unit tests: key wrapping and recovery, tamper detection, the sign-in throttle, backups and restore, TOTP,
every importer, password strength, and the auto-type matching rules. The interface and auto-type were also driven end to end
in the real app during development (first run, recovery, re-confirmation dialogs, import, backup and restore, moving the vault,
tray behaviour, real keystrokes into a stand-in window).

## Contributing

Issues and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first, and report security problems
privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE). The bundled Geist fonts are under the [SIL Open Font License](src/renderer/fonts/OFL-Geist.txt).
