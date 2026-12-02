# Contributing

Thanks for taking a look. Small, focused pull requests are easiest to review.

## Setup

```bash
npm install
npm start         # run the app
npm run demo      # run with invented data
npm test          # unit tests (node:test)
npm run test:e2e  # drives the real app in demo mode (Windows, opens a window)
npm run test:e2e:regression   # 72 regression checks on a real profile (Windows, source build)
npm run lint
```

Node.js 20+ and Windows are needed to run the whole app (auto-type uses a Windows-only helper). Everything under
`src/shared` and most of `src/main` is plain Node and can be tested anywhere.

## Ground rules

- **Security first.** The renderer has no Node access and a strict Content-Security-Policy: no inline scripts, no remote code,
  no `eval`. New capabilities go through a named handler in `src/main/ipc/*` and the preload bridge, validate their input, and
  answer `{ ok: true, ... }` or `{ ok: false, error }`.
- **Secrets never go to logs, URLs or error messages**, and reach the clipboard only with the timed clear.
- **Anything that changes the vault format needs a migration** and a test in `test/vault-store.test.js`.
- Add or update a test for behaviour you change. `npm test` and `npm run lint` must pass.
- Match the surrounding style: small functions, comments that explain *why*, and no new dependency without a good reason
  (the dependency list is deliberately tiny).

## Commit messages

A short imperative summary, then a paragraph on why if it is not obvious. Example: `Throttle sign-in after four wrong passwords`.
