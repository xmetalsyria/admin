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

## Deployed
- GitHub Pages: `main` at `4ba586b`, both workflows green, verified on
  https://xmetalsyria.github.io/admin/ (opens without login, empty device copy,
  «تسجيل الدخول» in the menu, sign-in pulls the account data, sign-out returns
  to the device copy).
- Firestore rules: `firestore.rules` deployed to `profit-zone-e03c6`
  (release `cloud.firestore` -> ruleset `958d41ae-eb9f-4355-aeeb-257b2c27634d`).
  New accounts work; each account only reaches its own `users/{uid}/**`.

## Known limits
- Product images added while signed out stay on that device (Storage is
  disabled in the project; images go through Cloudinary only when signed in).
- While signed in and offline the app keeps its previous read-only behaviour.
- The first-login question only appears when both sides hold real records;
  settings documents, sale counters and activity entries do not count.

## Firestore indexes
Deployed to `profit-zone-e03c6` on 2026-12-31:
- `sales`: source ASC, timestamp DESC (was already live; now recorded in the file)
- `purchaseInvoices`: recordType ASC, timestamp DESC (new)
- `activityLog`: recordType ASC, timestamp DESC (new)

Both new indexes were required by the operations-log and purchase-invoice
queries; before them those screens failed with "The query requires an index".
All twelve query shapes the app runs were executed against the live project
afterwards and passed.

## Known deploy hazard: two Pages deployments race

`pages build and deployment` (GitHub's own build from the branch) and
`Deploy Idara to GitHub Pages` (`.github/workflows/deploy-pages.yml`) both run on
every push to main, and whichever finishes last decides what is served.

The workflow's assemble step copies only `index.html manifest.json mob-admin-sw.js
css fonts icons js`, so its artifact has no `reports.html` and no
`inventory-count.html`. When that deployment wins, both pages answer 404 even
though they are in the repository.

Fix (needs a token with `workflow` scope to push, kept in
`/workspace/workflow-fix-pages-all-html.patch`): copy every top-level html file,

    cp *.html manifest.json mob-admin-sw.js _site/

Until that lands, after each deploy check `reports.html` and
`inventory-count.html`; if they 404, re-run the `pages build and deployment` run
for the same commit so the complete site is deployed last.

## Signing keys

The repository must never carry a signing key. `standalone/keystore/debug.keystore`
was committed by mistake on 2026-12-31 and removed from the whole history on
2027-01-01; its certificate was `CN=Android Debug`, SHA-256
49:A0:CB:9A:F2:CB:8A:AA:55:24:37:05:39:C6:98:B9:91:17:2D:E3:9A:BB:62:05:21:89:52:ED:44:D8:8D:38,
and a build signed with it (standalone/build/idara-standalone.apk) had been sent
to the phone, so that key is treated as burned.

Rules for every future standalone APK:
- generate a fresh release keystore for the build, keep it in the vault, never in
  the repo, never in a chat message;
- the build signs with that vaulted key, and the APK is delivered as a file, not
  committed;
- `standalone/keystore/`, `*.keystore` and `*.jks` are in .gitignore so an
  accidental add fails loudly instead of publishing a key.
