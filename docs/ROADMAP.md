# Roadmap

What is built is in the [README](../README.md). This is what is *not* built yet, why, and how it would be done. Nothing here
is promised; it is the honest backlog.

## 1. Browser extension (highest value)

**Why:** auto-type works everywhere but needs a keypress; an extension fills forms automatically and can offer to save new
passwords.

**Design:** a Manifest V3 extension talks to the desktop app through *native messaging*: the browser launches a tiny host
executable that relays JSON over a local named pipe to the running PassKeeper. The app stays the only place that holds keys.

- Pairing: the extension shows a code, the user confirms it in the app; the pair then shares an HMAC key stored by the
  OS keychain on each side. Every request is authenticated, bound to the requesting origin, and replay-protected.
- The app answers only for the origin of the tab that asked (exact registrable-domain match, never substring), and only
  while unlocked, with optional per-fill confirmation.
- Phishing resistance: never fill on a domain that does not match a saved login; show a warning instead.

## 2. Phone app and encrypted sync

**Why:** a password manager that only exists on one computer is a single point of failure.

**Design:** keep the *same* vault format and make sync a dumb, untrusted blob store.

- The vault file is already end-to-end encrypted, so any storage can host it. Step one (already shipped) is "keep the vault
  in a synced folder" with an mtime conflict guard.
- Step two is a small server that stores opaque, versioned blobs per account and does optimistic-concurrency
  writes (`If-Match`). It never sees keys or plaintext; a compromise leaks only ciphertext.
- Merge: per-item records with a modified-at and a tombstone, merged on the client, instead of last-writer-wins on the whole file.
- A React Native or Kotlin/Swift client implements the same format. Mobile unlock uses biometrics to release a device-bound
  wrapped copy of the key (Android Keystore / iOS Keychain).

## 3. Passkeys (WebAuthn)

Store and use passkeys through the browser extension once it exists. Needs a CTAP/WebAuthn authenticator implementation and
careful attestation handling; best done after the extension.

## 4. Windows Hello unlock

Unlock with face, fingerprint or device PIN by wrapping the DEK with a key held in Windows Hello (`KeyCredentialManager`).
Needs a small native module; the wrapping slot already exists conceptually (the PIN slot).

## 5. Distribution and trust

- **Code signing** (an Authenticode certificate) to remove the SmartScreen warning.
- **Reproducible builds** so anyone can verify a release matches the tagged source.
- **Auto-update** (electron-updater) once builds are signed. The current update check only notifies.
- **An independent security review** before recommending the app for anything beyond personal use.

## 6. Smaller ideas

- Emergency access (a trusted contact can request the vault after a delay).
- Password history per item.
- Attachments on secure notes.
- Shared vaults / families.
- Localisation.
- macOS and Linux builds (everything but auto-type is already cross-platform; auto-type needs per-OS input injection).
