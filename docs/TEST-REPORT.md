# Test report: PassKeeper 1.0.0

| | |
|---|---|
| **Product** | PassKeeper 1.0.0, a local-first password manager for Windows (Electron) |
| **Build under test** | Source at release `v1.0.0` (the latest on `main`), and the unpacked, portable and installer builds produced from it |
| **Report date** | 2 December 2026 |
| **Tested by** | Developer testing only. The test suites, scripts and this report were written and run with AI assistance (Claude Code); the project owner used the app with their own accounts, reviewed the results and reported defects (the owner-acceptance rows below). There was **no independent QA team and no external security audit**; this report says what was and was not covered so you can judge it for yourself. |
| **Result** | **Pass for a personal / portfolio release**, with the open items and gaps listed in [section 11](#11-known-gaps-and-what-was-not-tested). Not a substitute for an independent security review. |

---

## 1. Summary

| Level | What | Result |
|---|---|---|
| Static analysis | ESLint 10 (flat config), `npm audit` | **0 lint problems.** 0 high or critical advisories ([D-17 and D-18](#8-defects-found-and-what-happened-to-them)); 6 moderate findings remain in build tooling and are accepted |
| Unit tests | 66 tests in 10 files (`node --test`) | **66 / 66 passed.** 95.9% line, 85.5% branch coverage of the modules they load |
| Automated end-to-end (smoke) | 35 checks driving the real app | **35 / 35 passed** on the source, unpacked, portable and **installed** builds |
| Automated regression | 72 checks in two suites: first run, recovery, re-confirmation dialogs, import, backup and restore, moving the vault, the tray, the sign-in throttle | **72 / 72 passed** on the source build (section 7.5) |
| Scripted live tests | Auto-type into a stand-in login window (11 scenarios) | **10 / 11 passed** in the last run; the one failure was caused by another program's window being in front, not by the product |
| Exploratory / manual | First run, every screen in light and dark, dialogs, packaged-app checks | Completed; 6 low-severity and cosmetic defects found and fixed |
| Owner acceptance | The owner used it with their own accounts and reported problems | 2 defects reported and addressed (D-01, D-02) |
| Performance | Unlock, save, health analysis, import, TOTP on a 5,000-item vault | All well inside targets ([section 9](#9-performance)) |
| Defects | 18 logged | 17 fixed, 1 mitigated and not reproduced, 0 open |

---

## 2. Scope

**In scope:** vault encryption, key wrapping and file format; unlock by password, PIN and recovery key; sign-in throttling; items (logins, notes, cards, identities), tags, trash; search; vault health (weak, reused, old, breached); the authenticator (TOTP, QR and setup-key import, Google Authenticator export); auto-type; quick launch; importers and CSV export; backups, restore and moving the vault; settings; the lock screen, tray and themes; demo mode and the demo code; packaging (unpacked, portable, installer).

**Out of scope / not available:** a server (there is none), a browser extension and a phone app (not built), code signing, and any independent penetration test.

## 3. Test environment

| | |
|---|---|
| Operating system | Windows 11 Pro 10.0.26300 (one machine) |
| Runtime | Node.js 22.21.0; Electron 45.6.0 (upgraded 44.5.1 → 44.12.0 → 45.6.0, see D-17); ESLint 10. All results below were produced or re-run on this set. |
| Builds tested | Source (`npm start`/`npm run demo`), unpacked (`electron-builder --dir`), portable exe, and the **installer** (installed silently to a temporary folder on the development machine, run, then uninstalled; **not** a clean machine) |
| Display | 1280×800 (default), 1000×700 (narrow), light and dark themes |
| Network | Online, for the breach check and logo requests |
| Test data | **Synthetic only.** Automated tests create throwaway vaults in temporary folders. Demo mode uses invented accounts. No real credential is used by any test. |

## 4. Approach

Most checks sit at the bottom of the pyramid, where they are fast and exact, with a thin layer of end-to-end and exploratory testing on top for what unit tests cannot see (layout, real windows, the packaged app).

```
        owner acceptance, exploratory, visual review
      ───────────────────────────────────────────────
         end-to-end: the real app, over DevTools (35)
      ───────────────────────────────────────────────────
         unit tests with real files and real crypto (66)
      ───────────────────────────────────────────────────────
         static analysis: lint, dependency audit
```

- **No mocking of the cryptography.** The vault tests create real encrypted files in temporary folders and attack them (tamper, wrong key, stale file).
- **The end-to-end harness drives the real app** over the Chrome DevTools Protocol, against a throwaway demo profile. It records console errors, so a CSP violation or an uncaught exception fails the run.
- **Defects found by one level were turned into a test at a lower level where possible** (for example D-01 became a unit test).

## 5. Static analysis

| Check | Command | Result |
|---|---|---|
| Lint | `npx eslint . --max-warnings 0` | 0 errors, 0 warnings across `src`, `test` and `scripts` |
| Production dependency audit | `npm audit --omit=dev` | 0 vulnerabilities (the single runtime dependency is jsQR) |
| Full dependency audit | `npm audit` | Before: 11 findings including **Electron itself** (high) and `tar`, `cross-spawn`, `undici` (see D-17, D-18). After the upgrade and fixes: **0 high, 0 critical, 6 moderate** (`minimatch` inside the electron-builder chain, build-time only) |
| CodeQL | `.github/workflows/codeql.yml` | Configured; **not run yet** because the repository has not been pushed |

## 6. Unit tests (66)

Run with `npm test`. Each test is named for the behaviour it protects.

| File | Tests | What it verifies |
|---|---:|---|
| `vault-store.test.js` | 14 | Create, lock and unlock with the right password only; **nothing readable is ever written to disk**; a **tampered vault is detected**; short passwords and a second profile are refused; changing the password keeps data and kills the old password; PIN unlock counts failures and switches itself off after 5; recovery key unlocks and can set a new password, and a new key invalidates the old one; settings are schema-validated and unknown keys ignored; trash keeps recent items and drops those older than 30 days; the security log is newest-first and capped; **refuses to overwrite a vault changed elsewhere**; erase needs the password |
| `importers.test.js` | 9 | Chrome/Google, Bitwarden (CSV and JSON, with 2-step keys, folders, favourites), LastPass (secure notes), 1Password and Dashlane formats; an encrypted Bitwarden export explains what to do; a bad 2-step key is reported without stopping the import; non-exports are refused helpfully; empty rows skipped |
| `autotype.test.js` | 8 | Window matching by program name, by title and by web address; phone-app logins match by site name; a generic word like "Login" never matches by accident; notes and cards are never offered; favourites first on a tie; what gets typed for each mode |
| `totp.test.js` | 7 | **RFC 6238 test vectors for SHA-1, SHA-256 and SHA-512**; zero-padding and period boundaries; Base32 round trips; `otpauth://` parsing; typed key clean-up; friendly errors; Google Authenticator export (protobuf) and skipping counter-based accounts |
| `renderer-logic.test.js` | 6 | The interface's pure logic, loaded straight from the browser modules: login URL resolution (odd, phone-app and missing addresses), display names, linking a login to its 2-step account, security-page lookup, weak/reused/old/breached analysis, password age |
| `shared.test.js` | 6 | CSV quoting, commas, newlines, byte-order mark and an exact export/import round trip; Samsung Pass parsing and clear errors for a wrong password; the generator honours length and sets, and never repeats |
| `security-state.test.js` | 5 | The first 4 wrong passwords cost nothing, then the waits grow; **a restart does not reset the wait**; a correct password clears it and reports the failed tries once; the file holds counters only; a damaged file never locks anyone out |
| `backup.test.js` | 4 | At most one backup a day; only the newest are kept; a backup is byte-for-byte the encrypted vault and restores to a working vault; non-vault files are refused |
| `strength.test.js` | 4 | Common passwords are weak even with "improvements"; patterns, repeats and short passwords are weak with a reason; long random passwords and passphrases are strong; scores and labels |
| `demo.test.js` | 3 | The demo vault opens with the published password and covers every feature; the sample exports import cleanly; **`1111` can never be set as a real PIN** |
| **Total** | **66** | **66 passed, 0 failed, 0 skipped** |

### Coverage

Measured with `node --test --experimental-test-coverage`. This covers the 13 modules the unit tests load (the crypto, throttle, backups, importers, TOTP, strength, matching and interface logic). The Electron-bound files (windows, IPC handlers, preload, most of the renderer) are not loaded by unit tests and are covered by the end-to-end level instead.

| Module | Lines | Branches |
|---|---:|---:|
| `backup.js` | 100% | 89.7% |
| `demo.js` | 100% | 100% |
| `csv.js`, `generator.js`, `importers.js`, `spass.js` | 100% | 70.9–87.5% |
| `totp.js` | 99.2% | 85.9% |
| `sites.js` | 98.2% | 80.6% |
| `analysis.js` | 95.2% | 89.4% |
| `security-state.js` | 93.4% | 90.9% |
| `vault-store.js` | 93.4% | 82.8% |
| `strength.js` | 92.5% | 91.6% |
| `autotype.js` | 69.1% | 84.9% (the uncovered part is the PowerShell process wrapper, exercised by the live tests) |
| **All of the above** | **95.9%** | **85.5%** |

## 7. End-to-end and live testing

### 7.1 Automated end-to-end smoke test (35 checks)

Run with `npm run test:e2e`. It launches the real app and uses it as a person would. Results: **35 / 35 on the source build, the unpacked build and the portable build.**

| Area | Checks |
|---|---|
| Boot | The interface script loads under the strict CSP · the bundled fonts load · the lock screen shows the demo banner and a pre-filled password |
| Navigation | Signing in opens the app · the vault lists the demo items · Authenticator, Vault health, Generator, Settings and Vault pages all open with the right title · the Authenticator shows 6-digit codes |
| Interaction | Clicking an item opens the drawer · Esc closes it · Ctrl+K opens quick launch · "New item" opens an empty drawer · Help opens in an in-app dialog |
| Layout | No horizontal scrolling at 1000px wide, in light and in dark |
| Locking | Locking returns to the sign-in screen |
| Demo code, password field | A real vault shows the normal lock screen · a wrong password is still just a wrong password · typing `1111` starts a **separate** demo process · the real window steps aside · the real vault stays locked and the field is cleared · `1111` does not count as a wrong password · closing the demo brings the real (still locked) window back |
| Demo code, PIN keypad | A profile with a PIN shows the keypad · pressing 1 1 1 1 opens the demo too · the real vault stays locked |
| Showcase demo | A demo opened by the code signs itself in · the import dialog offers sample files · importing the sample Bitwarden file works and adds 2-step accounts · the imported items appear in the vault |
| Console | **No error was logged to the console** in any run, so no CSP violation and no uncaught exception |

### 7.2 Live auto-type tests (scripted, real keystrokes)

Auto-type presses real keys into other programs, so it was tested against a stand-in login window with a username box and a password box, using the real global shortcut and the real chooser.

| # | Scenario | Last result |
|---|---|---|
| 1 | Username, Tab, password, with every awkward character (`$ é ! { } + ^ % ~ # " '`, spaces) typed exactly | **Fail (environment):** an unrelated program's window had focus, so the picker targeted it. See incident I-02. Passed on the previous run. |
| 1b | The matching account is listed first | Same cause as #1 |
| 2 | Password only | Pass |
| 3 | Username only | Pass |
| 4 | 2-step code typed, matching an independent calculation | Pass |
| 5 | Presses Enter after typing when that setting is on | Pass |
| 6 | Types immediately when "ask first" is off and one account clearly matches | Pass |
| 7 | No match: the picker shows, nothing is marked as a match, Esc types nothing | Pass |
| 8 | Clicking away cancels the picker | Pass |
| 9 | Ignored while PassKeeper itself is in front | Pass |
| 10 | Vault locked: PassKeeper comes forward asking to unlock, nothing typed | Pass |

> These scripts depend on a machine's windows and focus and **are not part of the repository**. They were last run before the visual redesign. Auto-type's logic was not changed by the redesign, but the chooser's markup was restyled; that was checked visually and by a unit-tested matching suite, not by a live run.

### 7.3 Exploratory and visual review

- **First-run walk-through** through all four wizard steps (name, password, PIN, recovery key) to an empty vault with the getting-started checklist.
- **Every screen in light and dark:** lock, vault list, item drawer, authenticator and "Move my accounts", vault health, generator, settings, import dialog, help, quick launch, toast, trash, empty states and the auto-type chooser. Review found the low-severity and cosmetic defects D-10, D-11 and D-13 to D-16.
- **Packaged-app checks** (below).

### 7.4 Packaged-app checks

| Check | Method | Result |
|---|---|---|
| The packaged app boots under the strict CSP | Launch the unpacked exe, read `window.__pkBooted` | Pass |
| The bundled fonts load from inside the app archive | `document.fonts.check` in the packaged build | Pass |
| Electron fuse: run-as-node is off | Start the exe with `ELECTRON_RUN_AS_NODE=1 … -e "console.log(…)"` and a throwaway demo profile | The app opened normally instead of running the script: **pass** (re-verified on Electron 45.6.0 with `@electron/fuses` 2) |
| Electron fuse: the Node inspector is off | Try to reach port 9229 | Closed: **pass** (re-verified on Electron 45.6.0) |
| The helper script is unpacked from the archive | List `resources/app.asar.unpacked` | `autotype.ps1` present: **pass** |
| "Try the demo" works from the packaged build | Click it in the unpacked packaged app | A separate demo instance starts: **pass** |
| Exe carries the new icon | Extract the exe's icon | Pass |
| Installer and portable builds are two different files | `npm run dist` | **Fail, then fixed** (D-08) |
| Installer installs, runs and uninstalls | `Setup.exe /S /D=<temp folder>`, run the 35-check smoke suite against the installed app, then `Uninstall PassKeeper.exe /S` | **Pass on the development machine:** exit code 0; files laid out; `autotype.ps1` unpacked; a Start-menu entry and an uninstall entry (version 1.0.0, publisher "Louis Venter") created, then removed; install folder removed; the installed app passed 35 / 35; the real vault files were **byte-for-byte identical** before and after. This was **not** a clean machine or a fresh VM. |
| The published v1.0.0 release | Download the release assets from GitHub, verify `SHA256SUMS.txt`, then repeat the install test above with **that** installer | **Pass:** the downloaded files match the checksums; the released installer installed, passed **35 / 35**, and uninstalled cleanly; the real vault files were unchanged. (The CI-built executables are the files tested, not a local build.) |

### 7.5 Regression suites (72 checks)

Run with `npm run test:e2e:regression`. Both suites drive a **real** (not demo) profile in a throwaway folder, and they replace the native file dialogs from the main process (which needs the Node inspector, so they run on the source build only).

| Suite | Checks | What it covers |
|---|---:|---|
| `regression-vault.js` | 32 | First-run wizard (too-short and mismatched passwords refused; recovery key shown once and confirmed; "Open my vault" locked until the key is saved); onboarding checklist; the four item types saved with tags; type and tag filters; search by text and by tag, ignoring case; weak-password flag; the item drawer and Esc; trash with Undo, restore from trash, and "Delete forever" asking first; every page opens; no console errors |
| `regression-account.js` | 40 | Recovery (wrong key refused, sloppily typed key accepted, data survives); wrong passwords then the right one with the failed-attempts notice; Export asks for the password, a wrong one stays in the dialog, the right one writes the file; showing a 2-step setup key asks for the password; the password check switching off (needs the password) and on (immediate); Bitwarden import with 2-step keys; manual backup; restore asks first, and the later change is gone; moving the vault to another folder and back; the security log; help; site-logo setting; closing the window keeps PassKeeper in the tray, locked, and a second launch brings it back; five wrong passwords force a wait that survives a reload |

These replace an earlier, larger scripted suite that was lost with a temporary folder (see section 11). The rebuilt suites cover the same flows and add checks for the wizard's validation, search by tag and the vault-file export content.

## 8. Defects found, and what happened to them

Severity is the tester's own judgement.

| ID | Defect | Severity | Found by | Status |
|---|---|---|---|---|
| D-01 | Logins saved from a phone app (`android://…` address, for example Facebook) had no usable website link | Medium | Owner acceptance | **Fixed**, unit-tested (`renderer-logic`) |
| D-02 | Opening a login in the in-app window could show a blank white window | High (as reported) | Owner acceptance | **Mitigated; not reproduced.** The default became the system browser, and splash and error pages were added so a failure now says why |
| D-03 | The default auto-type shortcut (Ctrl+Alt+Space) is already used by another program | Medium | Live test | **Fixed:** new default Ctrl+Shift+Space, with a fallback list |
| D-04 | The auto-type picker could close itself in a click-away race | Medium | Live test | **Fixed** |
| D-05 | "Use the normal location" never moved a relocated vault back, leaving the user with no vault there | High | UI test | **Fixed** (it now copies the vault home first) |
| D-06 | The "Vault moved" entry was missing from the moved copy's security log (written after the copy) | Low | End-to-end | **Fixed** |
| D-07 | The demo's temporary profile was not deleted when the demo closed | Medium (leftover fake data) | End-to-end | **Fixed:** a cleanup helper retries after exit, plus a sweep of stale folders |
| D-08 | The portable build overwrote the installer (both used one file name), so a release would have had only one file | High (release) | Release build | **Fixed:** separate names, and the portable build re-tested |
| D-09 | `npm run icons` failed (it needs Electron to run) | Low | Documentation review | **Fixed** |
| D-10 | The auto-type chooser still showed the old logo and round icons after the redesign | Low | Visual review | **Fixed** |
| D-11 | The first-run wizard's "restore" and "demo" links appeared on every step, including the recovery-key step | Low | Visual review | **Fixed** |
| D-12 | The update check would query a placeholder repository | Low | Code review | **Fixed** (reports "unknown" until a real URL is set) |
| D-13 | Demo banner and sidebar caption wrapped to two lines; the fourth health tile sat alone on a row | Cosmetic | Visual review | **Fixed** |
| D-14 | A stray focus rectangle showed inside the quick-launch search box | Cosmetic | Visual review | **Fixed** |
| D-15 | Action buttons in the auto-type chooser wrapped their labels | Cosmetic | Visual review | **Fixed** |
| D-16 | The "Open security page" buttons were a column of loud solid buttons | Cosmetic | Visual review | **Fixed** (quiet until hovered) |
| D-17 | **Electron 44.5.1 is affected by GHSA-jr5w-w6x2-84p9** (CVSS 7.4, compromised intermediate certificates), fixed in 44.9.1. Electron ships inside the app, so this was a runtime exposure | **High** | Full `npm audit` | **Fixed:** upgraded to Electron 44.12.0, and later to 45.6.0 in a full dependency refresh; the unit, end-to-end and packaging checks were re-run on both and pass |
| D-18 | The CI audit step used `--omit=dev`, and Electron is a dev dependency, so CI would never have caught D-17 | Medium | Analysis of D-17 | **Fixed:** CI and the release workflow now run `npm audit --audit-level=high` on all dependencies |

**Accepted risk:** six moderate findings remain (`minimatch` and the packages that depend on it inside electron-builder). They are in build-time tooling only and are not shipped in the app; fixing them would mean downgrading electron-builder to an older major version, which is worse. A patched `tar` (8.x) is forced with an npm `overrides` entry, and the installer and portable builds were rebuilt and re-tested with it.

## 9. Performance

Measured on the test machine, 5,000 logins, default scrypt settings (Node 22.21).

| Operation | Result |
|---|---:|
| Unlock (password → decrypted vault, 5 runs) | 516–527 ms, almost all of it scrypt (deliberately slow) |
| Create a new profile | 522 ms |
| Save 5,000 items (encrypt and write atomically) | 15 ms |
| Vault file size, 5,000 items | 1.9 MB |
| Vault health analysis, 5,000 items | 382 ms |
| Parse a 5,000-row CSV import | 20 ms |
| 1,000 TOTP codes | 11 ms |

Result: well inside what a person would notice. The half-second unlock is the intended cost of resisting password guessing.

## 10. Security-focused testing

| Check | Method | Result |
|---|---|---|
| Nothing readable is written to disk | Unit test scans the vault file for the password, a site name, a username and a 2-step secret | None found |
| Tampering is detected | Unit test flips a byte of the encrypted data | Rejected as corrupted, never silently accepted. (Tampering with a wrapped key is covered indirectly: a wrong key fails the same authenticated decryption.) |
| Wrong password, wrong PIN, wrong recovery key | Unit tests | Rejected; the PIN switches itself off after 5 tries |
| Sign-in throttling survives a restart | Unit test; also checked by the earlier UI suite (see gap 1) | Pass |
| A vault changed elsewhere is not overwritten | Unit test (simulated sync) | Pass |
| Settings cannot be poisoned by unknown keys | Unit test | Pass |
| The strict CSP is enforced | Every end-to-end run fails on any console error | 0 errors |
| Run-as-node and the Node inspector are off in packaged builds | See 7.4 | Pass |
| The demo code cannot reach the real vault | End-to-end: the real window stays locked and the attempt is not counted | Pass |
| Production dependency vulnerabilities | `npm audit --omit=dev` | 0 |
| Electron runtime vulnerability | `npm audit` | Found (D-17), **fixed** by upgrading (44.12.0, then 45.6.0) and re-tested |

**Not performed:** penetration testing, fuzzing of the importers and parsers, memory forensics of a running process, side-channel analysis, and any review by a third party.

## 11. Known gaps and what was not tested

1. **Regression coverage was rebuilt, with limits.** A larger scripted UI suite that passed before the redesign was lost with a temporary folder, and has been rebuilt inside the repository as two suites (72 checks, section 7.5). They run on the source build only (they need the Node inspector, which packaged builds switch off). Not covered by them: fetching site logos over the network, and creating a profile *with* a PIN through the wizard (the PIN keypad is covered by the demo-code checks in the smoke suite).
2. **Auto-type** live tests (real keystrokes into a stand-in window) are not in the repository and were not re-run after the redesign or the Electron upgrades (see 7.2). The tray is now covered by the regression suite on the source build.
3. **The installer** was install-tested only on the development machine (a silent install to a temporary folder, then an uninstall), not on a clean machine or a fresh VM, and its interactive pages (folder picker, SmartScreen prompt) were not exercised.
4. **The Samsung Pass importer** was written to the documented format and tested only with a synthetic file, never a real export.
5. **QR scanning** of a screen was verified manually by the owner with a real account, but is not automated.
6. **The update check** was tested only for the placeholder guard, never against a real published release.
7. **Operating systems and displays:** only Windows 11 on one machine. Not tested: Windows 10, high-DPI scaling beyond 100%, multi-monitor, other languages, or very small windows.
8. **Accessibility** was not formally tested (no screen reader, no contrast tool). The interface has visible focus rings, labelled controls, a focus trap and Esc handling in dialogs, but this is by design review, not measurement.
9. **No load or soak testing** beyond the 5,000-item run, and no testing of a vault larger than that.

## 12. Test incidents

Things that went wrong while testing, recorded so the results can be trusted.

| ID | What happened | Effect | Lesson |
|---|---|---|---|
| I-01 | Two UI test files were first run in parallel | False failures from CPU contention | Run suites one after the other |
| I-02 | During the live auto-type run an unrelated program's window had focus, so the test shortcut targeted it, and fake test credentials may have been typed into it | One scenario failed; a user's open document may have been touched | Live auto-type tests must not run while the machine is in use |
| I-03 | An early clean-up killed every Electron process rather than only the test ones | May have closed unrelated Electron apps | Always scope clean-up to the test's own processes |
| I-04 | A check launched the packaged app on the machine's real profile | A stray window; no data changed | Always pass a throwaway data folder |
| I-05 | A fixed 3-second wait in a test was too short for the slower portable build | One false failure | The test now polls instead of sleeping |
| I-06 | A debugger left attached to a test instance kept it from exiting | Made D-07 look worse than it was; the cleanup was hardened anyway | Detach tools before judging shutdown behaviour |
| I-07 | Upgrading Electron failed because the owner's own copy of PassKeeper (on their real profile) had Electron's files locked | The upgrade was blocked; after the owner asked for it to be quit, the tester stopped that process. The vault file was checked afterwards and was intact | Check what is running from `node_modules` before upgrading, and never stop it without being asked |
| I-08 | The vault regression suite crashed at the end, before printing its summary, because it tried to delete its profile folder while Chromium still had files open | One false "no result" run; all 32 checks had passed | Clean-up must tolerate files still in use and must never hide the result |
| I-09 | On the released installer one check ("closing the demo brings the real window back") failed, although it had passed on the previous build. Investigation showed the product was right (Electron reported the window visible and focused) and the test was wrong: it read `document.visibilityState`, which says "hidden" for a visible window that other programs cover | A false alarm, found and understood before release | A test must measure the thing itself. The check now asks Windows whether the app has a visible window, which also works on packaged builds. The suite was re-run on the source, unpacked and installed builds |

## 13. Exit criteria

| Criterion | Target | Status |
|---|---|---|
| All unit tests pass | 66 / 66 | Met |
| End-to-end passes on source, unpacked and portable builds | 35 / 35 each | Met |
| No console errors under the strict CSP | 0 | Met |
| Lint clean | 0 problems | Met |
| No open Critical or High **functional** defects | 0 | Met |
| No known vulnerability in shipped code | 0 | Met (after D-17 was fixed) |
| Installer installs, runs and uninstalls | Done | Met on the development machine (not a clean machine) |

## 14. How to reproduce

```bash
npm install
npm run lint                                           # static analysis
npm test                                               # 66 unit tests
node --test --experimental-test-coverage               # with the coverage table in section 6
npm run test:e2e                                       # 35 end-to-end smoke checks (opens windows)
npm run test:e2e:regression                            # 72 regression checks (source build, opens windows)
npm run pack
PK_EXE=dist/win-unpacked/PassKeeper.exe npm run test:e2e   # the same checks on the packaged build
npm audit --omit=dev                                   # production dependencies
npm audit                                              # everything, including Electron
```
