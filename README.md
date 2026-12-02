<div align="center">

<img src="assets/icon.png" width="112" alt="PassKeeper logo: an angular shield with a keyhole">

# PassKeeper

**A local-first, encrypted password manager for Windows, with a built-in authenticator and system-wide auto-type.**

[![CI](https://github.com/Louis121710/PassKeeper/actions/workflows/ci.yml/badge.svg)](https://github.com/Louis121710/PassKeeper/actions/workflows/ci.yml)
[![CodeQL](https://github.com/Louis121710/PassKeeper/actions/workflows/codeql.yml/badge.svg)](https://github.com/Louis121710/PassKeeper/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/Louis121710/PassKeeper?include_prereleases&label=release)](https://github.com/Louis121710/PassKeeper/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Electron](https://img.shields.io/badge/Electron-45-47848f?logo=electron&logoColor=white)
![Node](https://img.shields.io/badge/Node-20%2B-339933?logo=node.js&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows-0078d4)

![The vault](docs/screenshots/02-vault.png)

[Features](#features) ·
[Try the demo](#try-it-with-no-real-data) ·
[Install and run](#install-and-run) ·
[Tech stack](#tech-stack) ·
[How it works](#how-it-works) ·
[Security](#security) ·
[Testing](#testing) ·
[Development](#development) ·
[FAQ](#faq)

</div>

PassKeeper keeps your logins, cards, notes and 2-step codes in **one encrypted file on your own computer**. There is no
account, no server and no telemetry. The only network requests it can ever make are ones you switch on: the breach check
(your passwords never leave the machine), site logos, and the update check.

It started as a small personal tool and grew into a complete desktop app: a designed interface, an authenticator, auto-type that
works in any window, backups, importers, an installer, a test suite and CI. It is also a portfolio project, so everything here is
written to be read: the code is small and framework-free, and the design decisions are written down in [docs/](docs).
It was built **with AI assistance** (Claude Code); see [How this was built](#how-this-was-built).

> **Status.** Complete and working, but **not independently audited**. Read [Security](#security) and its honest limits before
> trusting it with the only copy of anything important.

---

## Contents

- [Features](#features)
- [Try it with no real data](#try-it-with-no-real-data)
- [Install and run](#install-and-run) · [Is there a server?](#is-there-a-server) · [Where your data lives](#where-your-data-lives)
- [Using PassKeeper](#using-passkeeper)
- [Tech stack](#tech-stack)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Security](#security)
- [Testing](#testing) (test report)
- [Development](#development) (scripts, tests, building, CI, releasing)
- [Roadmap](#roadmap) · [FAQ](#faq) · [Troubleshooting](#troubleshooting)
- [How this was built](#how-this-was-built)
- [Contributing](#contributing) · [License and credits](#license-and-credits)

---

## Features

| | |
|---|---|
| **Vault** | Logins, secure notes, cards and identities. Tags, favourites, search, a 30-day trash with undo, a password generator with a strength meter. |
| **Vault health** | A Google-Password-Manager-style report: **compromised** (Have I Been Pwned), **reused**, **weak** and **old** passwords, each with a plain-language explanation and a *Change password* flow that opens the right page. |
| **Authenticator** | Built-in 2-step codes (TOTP, RFC 6238; SHA-1, SHA-256, SHA-512). Add by scanning a QR on screen, from an image, a setup key, or a Google Authenticator export. A **Move my accounts** checklist walks you through leaving another app. |
| **Auto-type** | Press **Ctrl+Shift+Space** over *any* window (a browser, a game launcher, a desktop app) and PassKeeper types the username, password or 2-step code for you. It works where browser extensions can't. |
| **Quick launch** | **Ctrl+K** finds any item, opens its login page in your default browser and copies the password. |
| **Recovery key** | A forgotten password is not the end of the vault: an optional one-time recovery key re-opens it. |
| **Backups** | Automatic rolling backups, one-click restore, and the option to keep the vault in a OneDrive / Google Drive / Dropbox folder to sync between computers, with a conflict guard. |
| **Import / export** | Chrome and Edge, Bitwarden, 1Password, LastPass, Dashlane, Samsung Pass and generic CSV. The format is detected automatically. |
| **Security extras** | Sign-in throttling that survives restarts, an encrypted security log, password re-confirmation for sensitive actions, clipboard auto-clear, screenshot blocking, lock on minimise, optional PIN. |
| **Polish** | Light and dark themes, first-run guide, keyboard shortcuts, system tray, start with Windows, update check, an installer and a portable build. |

<details>
<summary><b>Screenshots</b></summary>

| | |
|---|---|
| ![Vault health](docs/screenshots/05-health.png) | ![Authenticator](docs/screenshots/04-authenticator.png) |
| ![Item](docs/screenshots/03-item.png) | ![Settings](docs/screenshots/07-settings.png) |
| ![Lock screen](docs/screenshots/01-lock.png) | ![Generator](docs/screenshots/06-generator.png) |
| ![Dark theme](docs/screenshots/08-dark.png) | ![Quick launch](docs/screenshots/09-quick-launch.png) |

</details>

### The design

The interface is built like an instrument, not a web form. Structure comes from hairlines and a dark ink sidebar instead of
shadows and rounded cards. Shapes are square, and key surfaces carry one notched corner, the same cut as the logo.
[Geist](https://vercel.com/font) Sans is used for reading and Geist Mono for anything that is data (hosts, counts, dates,
codes); both ship inside the app, so nothing is fetched at runtime. There is one accent colour, and status is shown in text
colour rather than coloured fills. The design tokens and rules are written at the top of
[`src/renderer/style.css`](src/renderer/style.css).

---

## Try it with no real data

PassKeeper has a built-in **demo mode**: a throwaway profile full of invented accounts (weak, reused, old and breached
passwords, notes, a card, an identity, 2-step codes, a trash and some security history), plus sample Chrome and Bitwarden export
files you can import with one click. Every feature has something to show, and it **never touches a real vault**.

| How | What to do |
|---|---|
| **Show it to someone** | Type **`1111`** on the lock screen (as the password, or as a 4-digit PIN). The demo opens by itself and signs in. Your real vault stays locked and hidden behind it, and when you close the demo your own window comes back, still locked. |
| **From the app** | On the first-run screen choose *Try the demo with fake accounts*, or later *Settings → About → Try the demo*. |
| **From a terminal** | `npm run demo` (from source) or `PassKeeper.exe --demo` (installed). The demo password, `demo-password-1234`, is pre-filled. |

The demo code is not a back door: it only starts a separate process with its own temporary data, it unlocks nothing, and `1111`
cannot be set as a real PIN. The details are in [docs/SECURITY-DESIGN.md](docs/SECURITY-DESIGN.md#the-demo-code).

---

## Install and run

### Option 1: download the app

Go to the [**Releases**](../../releases) page and download one of:

| File | What it is |
|---|---|
| `PassKeeper-Setup-<version>.exe` | A normal installer (per-user, no administrator rights needed) with shortcuts. |
| `PassKeeper-<version>-portable.exe` | Runs without installing. Good for a USB stick or a quick look. |

Windows SmartScreen will say the publisher is unknown, because the build is **not code-signed** (a certificate costs money,
and this is a personal project). Choose *More info → Run anyway* if you trust where you got the file. Each release lists a
`SHA256SUMS.txt` so you can verify your download:

```powershell
Get-FileHash .\PassKeeper-Setup-1.0.0.exe -Algorithm SHA256
```

### Option 2: run it from source

You need **Windows 10 or 11** and [**Node.js 20 or newer**](https://nodejs.org) (which includes `npm`). That is all: there is no
database, no compiler and no other service to set up.

```bash
git clone https://github.com/Louis121710/PassKeeper.git
cd PassKeeper
npm install          # installs Electron and the dev tools (about a minute)
npm start            # opens PassKeeper
```

First run: PassKeeper asks you to name a profile, choose a password (10 characters or more), optionally set a PIN, and then shows
your **recovery key once**. Save it somewhere safe, away from this computer. See [Using PassKeeper](#using-passkeeper).

To look around without making a real vault, use the demo instead:

```bash
npm run demo         # invented accounts, throwaway profile, deleted when you close it
```

### Is there a server?

**No, and that is deliberate.** PassKeeper is a desktop app. There is nothing to host, deploy or keep running: no backend, no
database, no account system, no API keys. `npm start` opens the app, and that is the whole "stack".

What the app can talk to over the network, and only when you ask it to:

| Request | When | What leaves your computer |
|---|---|---|
| `api.pwnedpasswords.com` (Have I Been Pwned) | You press **Check for breaches** | The first 5 characters of each password's SHA-1 hash (k-anonymity). Never the password or the full hash. |
| `icons.duckduckgo.com` | You turn on **Show site logos** (off by default) | The website's domain name. |
| `api.github.com` | You press **Check for updates** | Nothing about you; it reads the public releases list. |
| Your browser | You press **Open login** | The site's URL is handed to your default browser. |

A sync server and a mobile app are on the [roadmap](docs/ROADMAP.md) but are **not built**. Until then, you can sync between
your own computers by keeping the vault in a OneDrive, Google Drive or Dropbox folder (Settings → Your data).

### Where your data lives

Everything is under `%APPDATA%\PassKeeper` (usually `C:\Users\<you>\AppData\Roaming\PassKeeper`):

| File | Contents |
|---|---|
| `vault.enc` | Your whole vault, encrypted (logins, notes, cards, 2-step secrets, trash, settings, security log). The only file that matters. |
| `backups\` | Rolling encrypted copies of the vault (the newest 10). |
| `config.json` | Where the vault and backups are, so you can move them. No secrets. |
| `security.json` | The sign-in attempt counter, so a restart does not reset the delay. No secrets. |

To uninstall completely, uninstall the app and delete that folder. **Back up `vault.enc` and your recovery key first** if you
might want your data again.

---

## Using PassKeeper

1. **Create your profile.** Pick a password (10+ characters), optionally a PIN for quick unlocking, and **save the recovery key**
   shown at the end. It is displayed once and is the only way back in if you forget the password.
2. **Add your accounts.** Type them in, or press **Import** and choose an export from Chrome, Edge, Bitwarden, 1Password,
   LastPass, Dashlane, Samsung Pass or any CSV. Duplicates are skipped, so importing twice is safe. Delete the export file
   afterwards: it holds your passwords in readable text.
3. **Sign in to sites.** Press **Open login** on a row (or **Ctrl+K**, type a name, press Enter). Your browser opens at the site and
   the password is copied, ready to paste. It is wiped from the clipboard after 30 seconds, or when the vault locks.
4. **Check your health.** Open **Vault health** and press *Check for breaches*. Items are flagged compromised, reused, weak or old,
   and **Change password** takes you to the right page to fix each one.
5. **Add 2-step codes.** Open **Authenticator → Add account** and scan a site's QR code on screen, choose an image, paste the
   setup key, or import a Google Authenticator export. The **Move my accounts** tab tracks which sites you have moved over.
6. **Auto-type anywhere.** Click into a login box in *any* program, press **Ctrl+Shift+Space**, choose the account and press
   Enter. PassKeeper must be running (it can sit in the tray). `Shift+Enter` types the password only, `Ctrl+Enter` the username
   only, `Alt+Enter` the 2-step code.
7. **Keep it safe.** Automatic backups run daily; restore from *Settings → Your data*. The vault auto-locks after 5 minutes of
   inactivity (configurable), and PassKeeper puts you back where you were when you unlock.

| Shortcut | Action |
|---|---|
| `Ctrl+K` | Quick launch: find a site and open its login |
| `/` | Search the vault |
| `?` | Help and shortcuts |
| `Esc` | Close a dialog or the item panel |
| `Ctrl+Shift+Space` | Auto-type into any window (system-wide) |

---

## Tech stack

PassKeeper deliberately uses **very few dependencies**: one runtime library, and everything else is the platform. Fewer packages
means less supply-chain risk, which matters for a password manager.

### What the app is made of

| Technology | Version | Used for | Why this and not something else |
|---|---|---|---|
| [**Electron**](https://www.electronjs.org) | 45 | The desktop shell: windows, tray, global shortcuts, screen capture, OS keychain (`safeStorage`) | It gives a real desktop app from web skills, with system-wide shortcuts and a tray. The cost (size, memory) is accepted and mitigated by hardening (below). |
| **Node.js `crypto`** (built in) | bundled with Electron | AES-256-GCM, scrypt, HMAC, SHA-1, secure random | A vetted OpenSSL-backed implementation. No third-party crypto package is used. |
| **Plain JavaScript, HTML and CSS** | ES2022 modules | The whole interface | No React, no bundler, no build step. The code that runs is the code in the repository, which makes a strict `script-src 'self'` Content-Security-Policy simple and the app easy to audit. |
| [**jsQR**](https://github.com/cozmo/jsQR) | 1.4 | Reading QR codes from a screenshot or image | A small, dependency-free decoder. It is the **only** runtime dependency. |
| **PowerShell + `SendInput`** (Windows) | built in | Auto-type: pressing keys inside other programs | The Win32 `SendInput` API with Unicode input types any character exactly. A persistent helper process keeps the shortcut instant. |
| [**Geist**](https://vercel.com/font) Sans and Mono | 1.9 | Typography | A clean, legible pair with a real monospace for data. Bundled, so no web font request is made. |
| **Have I Been Pwned** range API | | Breach check | Its k-anonymity design means passwords are never sent. |

### What builds, checks and ships it

| Tool | Used for |
|---|---|
| [**electron-builder**](https://www.electron.build) | The NSIS installer and the portable exe |
| [**@electron/fuses**](https://github.com/electron/fuses) | Turns off run-as-node, the Node inspector and loading code from outside the app archive in packaged builds |
| [**ESLint**](https://eslint.org) 10 (flat config) | Linting |
| **`node:test`** (built in) | The unit tests: no Jest or Mocha |
| **Chrome DevTools Protocol** | The end-to-end smoke test and the screenshot script drive the real app over a debug port, with no Selenium or Playwright |
| [**GitHub Actions**](https://github.com/features/actions) | CI (lint, tests, audit, build), CodeQL security scanning, tag-triggered releases |
| **Dependabot** | Weekly dependency update pull requests |

The whole source is about **6,400 lines** of JavaScript, CSS and HTML, with **66 unit tests**, a **35-check end-to-end smoke test** and **72 regression checks**.

---

## How it works

### The big picture

PassKeeper follows the standard Electron security split: a privileged **main process** that owns the keys, files and system
features, a **sandboxed renderer** with no Node access that only draws the interface, and a thin **preload bridge** that exposes
a fixed list of named functions between them.

```mermaid
flowchart LR
    subgraph Main["Main process (Node)"]
        V["vault-store<br/>crypto + file format"]
        S["security-state<br/>sign-in throttle"]
        B["backup<br/>rolling backups"]
        A["autotype-service<br/>shortcut + helper"]
        I["ipc handlers<br/>vault / data / authenticator"]
    end
    P["preload (contextBridge)<br/>window.api: named functions only"]
    subgraph R["Renderer (sandboxed Chromium)"]
        UI["interface: plain ES modules<br/>strict CSP, no Node"]
    end
    F[("vault.enc<br/>AES-256-GCM")]
    PS["PowerShell helper<br/>SendInput"]
    UI <-->|"invoke / reply<br/>{ok} or {ok:false,error}"| P
    P <--> I
    I --> V --> F
    I --> S
    I --> B --> F
    A --> PS
```

Key decisions (the full reasoning is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)):

- **The renderer never sees the key or the file.** It asks for decrypted data while unlocked and sends changes back.
- **One IPC contract.** Every handler answers `{ ok: true, … }` or `{ ok: false, error }`, so the interface can show a clear
  message and no stack trace or file path leaks into it.
- **Settings live inside the encrypted vault** and are validated against a schema on every read and write.
- **Pure logic is separated and tested.** TOTP, importers, strength, health analysis, URL resolution and auto-type matching are
  plain functions with no Electron or DOM dependency.

### The vault: encryption and key hierarchy

Your data is encrypted with a random 256-bit **data key** (DEK). The DEK is never derived from anything; instead, each way of
unlocking holds its own *wrapped copy* of it. That is why changing your password does not re-encrypt the vault, and why a PIN or
a recovery key can open the same data.

```mermaid
flowchart TD
    PW["Account password"] -->|"scrypt N=2^17, r=8, p=1<br/>random salt"| K1["Key-wrapping key"]
    PIN["PIN (optional)"] -->|"scrypt N=2^15<br/>+ OS keychain (DPAPI)"| K2["Key-wrapping key"]
    RK["Recovery key (optional)<br/>160 bits, shown once"] -->|"scrypt N=2^15"| K3["Key-wrapping key"]
    K1 -->|"unwrap (AES-256-GCM)"| DEK(["Data key (DEK)<br/>random 256 bits"])
    K2 -->|unwrap| DEK
    K3 -->|unwrap| DEK
    DEK -->|"AES-256-GCM<br/>fresh 96-bit nonce + AAD"| FILE[("vault.enc")]
```

- Every encryption uses a fresh random nonce and **additional authenticated data** naming its purpose and version (for example
  `passkeeper|v2|data`), so a blob cannot be replayed in the wrong role, and the wrapping record is bound to its KDF parameters so
  they cannot be silently downgraded.
- The file is written to a temporary file and **renamed into place**, so a crash cannot leave a half-written vault.
- Before saving, PassKeeper checks the file's modification time. If another computer or program changed it (for example a sync
  service), saving is **refused** rather than overwriting those changes.
- Older vault versions are upgraded in place on the next successful unlock.

### Signing in

```mermaid
sequenceDiagram
    actor U as You
    participant R as Renderer
    participant M as Main process
    participant T as security.json
    U->>R: type password
    R->>M: unlockPassword(password)
    M->>T: allowed? (delay after 4 wrong tries)
    alt too many tries
        M-->>R: wait N seconds
    else allowed
        M->>M: scrypt, unwrap data key, decrypt vault
        alt correct
            M->>T: clear counter
            M-->>R: ok (+ "2 wrong attempts before this sign-in")
        else wrong
            M->>T: record failure (30s, 1m, 5m, 15m)
            M-->>R: wrong password
        end
    end
```

The throttle is stored on disk, so closing and reopening the app does not reset it. A successful sign-in reports how many wrong
attempts happened since the last one. Locking zeroes the data key in memory, drops decrypted data and clears the clipboard if it
holds a PassKeeper secret.

### Vault health and the breach check

Weak, reused and old passwords are found **locally**. "Weak" uses PassKeeper's own estimator (`src/shared/strength.js`): it knows
common passwords including `Password123!`-style variations, keyboard walks, sequences and repeats, and does not just count
character types. Breaches use [Have I Been Pwned](https://haveibeenpwned.com/API/v3#PwnedPasswords) with **k-anonymity**:

1. The password is hashed with SHA-1 on your computer.
2. Only the first **5 characters** of the hash are sent (with response padding, so the reply size reveals nothing).
3. The service returns every hash with that prefix; the match is checked on your computer.

The full password and full hash never leave the machine.

### The authenticator (TOTP)

Codes are computed with HMAC (SHA-1, SHA-256 or SHA-512 as the account specifies) over a 30-second counter, following
[RFC 6238](https://datatracker.ietf.org/doc/html/rfc6238). Accounts come in four ways: a **QR code on screen** (the app captures
the screen and decodes it with jsQR), a **QR image file**, a typed **setup key**, or a **Google Authenticator export** (an
`otpauth-migration://` link, decoded from its protobuf encoding). The secrets live inside the encrypted vault, and showing a setup
key requires your password again.

### Auto-type

Auto-type has to press keys inside programs PassKeeper does not control, so it is deliberately narrow:

```mermaid
sequenceDiagram
    actor U as You
    participant G as Global shortcut
    participant M as Main process
    participant H as PowerShell helper
    participant W as Target window
    U->>W: click into a login box
    U->>G: Ctrl+Shift+Space
    G->>M: shortcut fired
    M->>H: which window is in front?
    H-->>M: title + program
    M->>M: rank saved items against the window
    M->>U: chooser (best match first)
    U->>M: pick an account and Enter
    M->>H: type these steps into that window
    H->>W: SendInput (Unicode, exact characters)
```

- Matching scores each login against the window's **title and program name** (a web address in the title counts most; a generic
  word like "Login" never matches by accident).
- It **asks first** by default, shows which window will receive the text, and cancels if you click away or press Esc.
- It never types into PassKeeper's own windows and does nothing while the vault is locked.
- Secrets travel to the helper over **stdin**, never on a command line where other programs could read them, and are never
  written anywhere. Nothing is placed on the clipboard.
- The default shortcut can be taken by other apps, so PassKeeper falls back to the first free one of `Ctrl+Shift+Space`,
  `Ctrl+Alt+A`, `Ctrl+Shift+L`, `Ctrl+Alt+Space`, `Ctrl+Alt+Z`.

### Importers, backups and moving the vault

- **Importers** detect the format from the column headers (Bitwarden, LastPass, Dashlane, 1Password, Chrome/Edge/Google, generic
  CSV) and tolerate messy files. Items are de-duplicated on what makes them "the same", so importing twice adds nothing.
  Samsung Pass exports (`.spass`) are decrypted with the password you set when you exported.
- **Backups** copy the encrypted vault (never a decrypted one) into a `backups` folder, keeping the newest 10, at most one per day
  unless you press *Back up now*. Restoring keeps the previous file as `vault.enc.before-restore`, so a restore can be undone.
- **Moving the vault** (for example into a synced folder) copies it, switches over and removes the old copy; the modification-time
  guard above protects against two computers overwriting each other.

### Demo mode

`--demo` starts the app with a throwaway profile in a temporary folder, seeded with invented data
(`src/main/demo.js`). The **demo code** `1111` on the lock screen launches this as a *separate process* from the real one, so
nothing the demo does can reach the real vault; see [the security design](docs/SECURITY-DESIGN.md#the-demo-code).

---

## Project structure

```
PassKeeper/
├── src/
│   ├── main/                 Electron main process
│   │   ├── main.js           entry point: builds the shared context, timers, single-instance lock
│   │   ├── vault-store.js    ALL cryptography, the file format, settings, trash, log, migrations
│   │   ├── security-state.js sign-in throttle, persisted
│   │   ├── backup.js         rolling backups and restore
│   │   ├── config.js         where the vault and backups live
│   │   ├── windows.js        main window, tray, Electron hardening
│   │   ├── autotype*.js/.ps1 global shortcut, window matching, chooser, the SendInput helper
│   │   ├── demo.js           demo vault seed and the demo code
│   │   ├── demo-files/       sample Chrome and Bitwarden exports for the demo
│   │   └── ipc/              the named handlers: vault, data, authenticator, login-window
│   ├── preload/              contextBridge: the only door between interface and main
│   ├── renderer/             the interface (no framework, no build step)
│   │   ├── index.html, style.css, chooser.html
│   │   ├── js/               ES modules: lock, vault, auth, health, settings, analysis, ui, core, app
│   │   └── fonts/            Geist Sans and Mono (SIL OFL)
│   └── shared/               pure logic used by both sides and the tests:
│                             totp, csv, importers, spass, strength, audit (breach check), generator
├── test/                     node:test unit tests
├── scripts/
│   ├── e2e/                  end-to-end smoke test and its tiny harness (drives the real app)
│   ├── screenshots.js        regenerates docs/screenshots from the demo vault
│   ├── make-icons.js         renders assets/icon.svg into the PNG, ICO and tray icons
│   └── after-pack.js         flips the Electron fuses in packaged builds
├── assets/                   logo (SVG source, PNG, ICO, tray icon)
├── docs/                     ARCHITECTURE, SECURITY-DESIGN, ROADMAP, screenshots
└── .github/                  CI, CodeQL, release workflows, issue and PR templates, Dependabot
```

---

## Security

Full write-up: [**docs/SECURITY-DESIGN.md**](docs/SECURITY-DESIGN.md) (threat model, key hierarchy, what is stored where, network
behaviour, known limits). In short:

- **AES-256-GCM** for everything; **scrypt** (N=2^17) for passwords; a random data key wrapped separately for each unlock method.
- **PIN** is also sealed by the Windows keychain (DPAPI) and limited to 5 tries. A recovery key is optional and shown once.
- **Throttled sign-in** that survives restarts, an **encrypted security log**, and **password re-confirmation** before exports,
  showing 2-step keys and turning protections off.
- **Clipboard auto-clear** (and on lock), optional **screenshot blocking**, optional **lock on minimise**.
- **Hardened Electron:** `contextIsolation`, `sandbox`, no Node in the renderer, a strict CSP (`default-src 'none'`,
  `script-src 'self'`, `connect-src 'none'`, no inline script), navigation and `webview` denied, every permission refused,
  developer tools off in packaged builds, and **Electron fuses** (no run-as-node, no inspector, only load code from the app archive).
- **Supply chain:** one runtime dependency; CI and releases fail on any high-severity advisory in **any** dependency (including Electron); CodeQL; Dependabot.

### Honest limits

These are real, and stated so nobody assumes otherwise:

1. **No independent security audit.** The design follows well-known patterns, but nobody outside this project has reviewed it.
2. **Malware running as your Windows user can win.** While the vault is unlocked the data key is in memory; anything that can read
   this process, log keystrokes or capture the screen can get at secrets. Every desktop password manager has this limit.
3. **JavaScript cannot reliably wipe memory.** The key buffer is zeroed on lock, but strings holding decrypted secrets are managed
   by the garbage collector.
4. **The installer is not code-signed**, so you must trust where you download it. Releases are built by CI from the tagged source
   and come with checksums.
5. **The Samsung Pass importer** follows the documented format but has not been tested against a real export.

To report a vulnerability, use GitHub's private reporting as described in [SECURITY.md](SECURITY.md). Please do not open a public issue.

---

## Testing

PassKeeper was tested the way a QA engineer would approach it: a plan, several levels of testing, a defect log and an honest list of
gaps. The full write-up is the [**test report**](docs/TEST-REPORT.md); this is the short version.

| Level | What | Result |
|---|---|---|
| **Static analysis** | ESLint; `npm audit` | 0 lint problems · 0 high or critical advisories (6 moderate, build-tool only) |
| **Unit tests** | 66 tests, real encrypted files, no mocked crypto | **66 / 66 pass** · 95.9% line and 85.5% branch coverage of the modules they load |
| **End-to-end smoke** | 35 checks driving the real app over DevTools | **35 / 35 pass** on the source, unpacked, portable and *installed* builds, with **zero** console errors under the strict CSP |
| **Regression** | 72 checks in two suites: first run, recovery key, trash and undo, import, backup and restore, moving the vault, the tray, the throttle | **72 / 72 pass** |
| **Live auto-type** | 11 scenarios typing real keystrokes into a stand-in login window | 10 / 11 pass; the one failure was another program's window stealing focus |
| **Exploratory and visual** | First run, every screen in light and dark, packaged-app checks | Complete |
| **Owner acceptance** | Used with real accounts by the project owner | 2 defects reported, both addressed |
| **Performance** | A 5,000-item vault | Unlock about 0.5 s (scrypt, on purpose) · save 15 ms · health analysis 0.4 s |
| **Security** | Tamper detection, throttling that survives restarts, stale-file guard, Electron fuses, the demo code's isolation | Pass; no penetration test or external audit |

**What the testing found.** 18 defects were logged: 17 fixed and 1 mitigated. Some of the more instructive ones:

- A vault moved to another folder could not be moved *back* (the "normal location" button never copied it home).
- The release build would have shipped only one file: the portable build **overwrote the installer** because both had the same name.
- The default auto-type shortcut was already taken by another program, so the default changed and a fallback list was added.
- Logins saved from a phone app had no usable website link.
- A full `npm audit` flagged **Electron itself** (the version shipped inside the app), and the CI audit step would never have caught it because it skipped dev dependencies. Electron was upgraded, and CI and releases now audit everything.

**What was not tested**, stated plainly: only Windows 11 on one machine; the installer was install-tested on the development machine but not on a clean one;
the Samsung Pass importer was never run against a real export; accessibility was reviewed but not measured; and the live auto-type
tests are not part of the repository. Details and the exit criteria are in the
[test report](docs/TEST-REPORT.md).

```bash
npm run lint && npm test            # static analysis and the 66 unit tests
npm run test:e2e                    # the 35 end-to-end smoke checks (opens windows)
npm run test:e2e:regression         # the 72 regression checks (opens windows)
```

---

## Development

### Scripts

| Command | What it does |
|---|---|
| `npm start` | Run the app |
| `npm run demo` | Run with invented data in a throwaway profile |
| `npm test` | Run the 66 unit tests (`node --test`); add `-- --experimental-test-coverage` for coverage |
| `npm run test:e2e` | Drive the real app and check 35 things; opens windows for a few minutes (Windows) |
| `npm run test:e2e:regression` | 72 regression checks on a real profile: recovery, import, backup and restore, the tray, the throttle (source build) |
| `npm run lint` | ESLint |
| `npm run screenshots` | Regenerate `docs/screenshots` from the demo vault |
| `npm run social-preview` | Regenerate `docs/social-preview.png`, the image GitHub shows when the repo is shared |
| `npm run icons` | Rebuild the PNG, ICO and tray icons from `assets/icon.svg` |
| `npm run pack` | Build an unpacked app into `dist/win-unpacked` (fast; good for testing packaging) |
| `npm run dist` | Build the installer **and** the portable exe into `dist/` |

### Testing

See [Testing](#testing) above and the full [test report](docs/TEST-REPORT.md). To run everything yourself: `npm run lint`, `npm test`, `npm run test:e2e`, and `PK_EXE=dist/win-unpacked/PassKeeper.exe npm run test:e2e` against a packaged build.

### Building the installer

```bash
npm run dist
```

Produces, in `dist/`, `PassKeeper-Setup-<version>.exe` (installer) and `PassKeeper-<version>-portable.exe`. The build packs the
app into an `app.asar`, leaves the one file that must stay on disk (`autotype.ps1`) unpacked, and flips the Electron fuses
(`scripts/after-pack.js`). The first build downloads Electron and the NSIS tooling, so it needs internet.

### Continuous integration and releases

| Workflow | Trigger | Does |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | push, pull request | Lint, unit tests, `npm audit` on **all** dependencies (including Electron), a packaging build (Windows) |
| [`codeql.yml`](.github/workflows/codeql.yml) | push, pull request, weekly | CodeQL JavaScript security analysis |
| [`release.yml`](.github/workflows/release.yml) | a tag like `v1.0.0` | Lint, test, build the installer and portable exe, write `SHA256SUMS.txt`, attach them to a GitHub Release |
| [`dependabot.yml`](.github/dependabot.yml) | weekly | Pull requests for npm and Actions updates |

To cut a release, bump `version` in `package.json`, update [CHANGELOG.md](CHANGELOG.md), then:

```bash
git tag v1.0.1
git push origin v1.0.1
```

---

## Roadmap

Not built yet, in rough priority order (designs and reasoning in [docs/ROADMAP.md](docs/ROADMAP.md)):

1. **Browser extension** that fills forms automatically, talking to the desktop app over native messaging.
2. **Phone app and encrypted sync** through an untrusted blob server that never sees keys.
3. **Passkeys (WebAuthn)**, once the extension exists.
4. **Windows Hello** unlock.
5. **Code signing**, reproducible builds, auto-update and an independent security review.

---

## FAQ

**Is it safe to use for real passwords?** It is carefully built, but it has had no independent audit and it was made by one person working with an AI assistant.
Use it for real data only if you accept that, keep your recovery key and backups safe, and keep another copy of anything critical.

**What happens if I forget my password?** If you saved the recovery key, use *Forgot your password?* on the lock screen. If you did
not, nobody can open the vault, not even the author: that is what encryption means. Restoring an older backup works if you remember
the password it had.

**Does it work on macOS or Linux?** Not as released. Almost everything is cross-platform Electron and Node, but auto-type uses a
Windows-only helper, and only Windows builds are produced and tested.

**Why Electron and not a native app?** To ship a polished, testable desktop app quickly, with system-wide shortcuts and a tray.
The costs are size and memory; the security trade-offs are handled with the hardening listed above.

**Why no React or a bundler?** The interface is small, and a strict CSP is easiest to trust when the code that runs is exactly the
code in the repository, with nothing generated in between.

**Can it sync between my computers?** Yes, by keeping the vault in a OneDrive / Google Drive / Dropbox folder (Settings → Your data).
Because the file is end-to-end encrypted, the sync provider only ever sees ciphertext. A guard stops two computers overwriting each other.

**Where is the server?** There isn't one. See [Is there a server?](#is-there-a-server).

**The demo code is `1111`. Can someone use it to get into my vault?** No. It opens a separate demo with invented data and unlocks
nothing. See [the demo section](#try-it-with-no-real-data).

---

## Troubleshooting

| Problem | What to do |
|---|---|
| SmartScreen: "Windows protected your PC" | The build is unsigned. Choose *More info → Run anyway*, or verify the download against `SHA256SUMS.txt` first. |
| `npm start` says Electron failed to install | Run `npm install` again, and check you are on Node 20 or newer (`node --version`). |
| The auto-type shortcut does nothing | Another program may own it. PassKeeper falls back to the next free shortcut, and the one in use is shown in Settings → Auto-type. Also check PassKeeper is running (look in the tray). |
| "The vault file was changed by another computer or program" | A sync service changed the file while PassKeeper had it open. Lock and unlock to load the latest version. |
| I closed the window and the app is still running | That is the tray behaviour (so auto-type keeps working). Right-click the tray icon to quit, or turn off *Keep PassKeeper in the tray when I close the window* in Settings. |
| The breach check says it failed | It needs an internet connection to `api.pwnedpasswords.com`. Everything else works offline. |
| I want to start over | *Settings → Danger zone → Erase this vault*, or delete `%APPDATA%\PassKeeper`. This cannot be undone. |

---

## How this was built

PassKeeper was built by Louis Venter **with AI assistance, using [Claude Code](https://claude.com/claude-code)**. Roughly, the split was:

- **The owner** decided what to build and why: the features, the look, the security trade-offs and what was left out (a server, a browser
  extension, a phone app). They used the app with their own real accounts, reported defects (for example the blank login window and the
  Facebook link), and reviewed and approved the design.
- **The AI assistant** wrote the implementation, the unit and end-to-end tests, the test report and the documentation, ran the tests,
  and found and fixed many of the defects listed in the [test report](docs/TEST-REPORT.md). Every commit carries a `Co-Authored-By` line to say so.

Nothing was audited by a third party, and the testing was done by the builders, not by independent QA. The code is deliberately
small and commented so that anyone, including the owner, can read it and check it.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first (ground rules, how to run the tests), and
report security problems privately as described in [SECURITY.md](SECURITY.md). Everyone taking part is expected to follow the
[code of conduct](CODE_OF_CONDUCT.md). Changes are tracked in [CHANGELOG.md](CHANGELOG.md).

## License and credits

[MIT](LICENSE) © 2026 Louis Venter.

Built with [Electron](https://www.electronjs.org), [jsQR](https://github.com/cozmo/jsQR) (Apache-2.0),
[electron-builder](https://www.electron.build) and [ESLint](https://eslint.org). The bundled
[Geist](https://vercel.com/font) fonts are by Vercel and basement.studio under the
[SIL Open Font License](src/renderer/fonts/OFL-Geist.txt). Breach data comes from
[Have I Been Pwned](https://haveibeenpwned.com) by Troy Hunt.
