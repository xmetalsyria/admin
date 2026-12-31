# Local-first build: state and how to finish

Work is committed on `main` (local commit, not pushed). The live site
https://xmetalsyria.github.io/admin/ still serves the previous version.

## What changed
- `js/local-sync.js` (new) - three-way sync between the device copy
  (`users/local-device-<projectId>` in the IndexedDB store) and the signed-in
  account (`users/<uid>` in Firestore). Shadow hashes per document decide which
  side changed; deletions propagate; conflicts resolve last-write-wins on
  `updatedAt`/`timestamp`/`createdAt`.
- `js/mob-admin.js` - boots into the device identity (no login gate), menu shows
  «تسجيل الدخول» while signed out, sign-in opens as an overlay with a back
  button, first login runs the merge rule (account empty -> upload, both sides
  populated -> ask which to adopt), then sync runs while signed in.
- `js/guest-local-store.js` - permanent local accounts (`local-device-*`) that
  never expire and never ask for a creation time.
- `index.html`, `css/mob-admin.css`, `mob-admin-sw.js` - overlay, merge dialog,
  sync status line, cache version `8001c-v702`.

## Verified (Chrome, 390x844, against a local server)
Open without login and empty; menu label; sign-in overlay and back; merge dialog
with real counts; pull of 889 documents into the device copy; push, pull and
delete propagation each proven with a throwaway document; sign-out returns to
the device copy with data intact. Merge logic unit-tested: 22 assertions in
`test/sync-unit.js` (run `node test/sync-unit.js`).

## Still to do
1. Push to GitHub Pages. Needs the user's GitHub authorization (device flow:
   `https://github.com/login/device`, Firebase CLI client id `178c6fc778ccc68e1d6a`,
   scope `public_repo`). Then
   `git push https://x-access-token:<token>@github.com/xmetalsyria/admin.git main`.
   The Pages workflow `.github/workflows/deploy-pages.yml` builds on push.
2. Deploy `firestore.rules` to project `profit-zone-e03c6`. New accounts are
   denied by the rules currently running in the project (the committed rules
   allow any signed-in non-anonymous user to their own data). Needs the user's
   Google authorization, e.g. `npm i -g firebase-tools`,
   `firebase login --no-localhost`, `firebase deploy --only firestore:rules`.
3. Re-verify on the live URL after deploy: open without login, menu label,
   sign in with the account, merge dialog, sync line, sign out.

## Known limits
- Product images added while signed out stay on that device (Storage is
  disabled in the project; images go through Cloudinary only when signed in).
- While signed in and offline the app keeps its previous read-only behaviour.
