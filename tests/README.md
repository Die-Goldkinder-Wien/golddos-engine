# Engine tests

Run `npm test` from the repository root with Node 24. No game installation is required.

| Input | Why it exists |
|---|---|
| `fixtures/package.js` | Generates two scene records, a flag, a transition and two solid-colour pixels. Tests use them to exercise package loading, state, scene lifetime and picking. |
| `fixtures/ui.js` | Adds a Start button, an empty drawer and a short stylesheet for GUI contract and input tests. |
| `fixtures/web.js` | Adds two languages and single-pixel image variants to test static metadata, portability and tab-title changes. |
| `support/host.js` | Builds the synthetic input into a temporary static site and hosts it on loopback for `npm run test:browser`. Also serves the isolated revisions for the preview protocol test. |

Feature-specific inputs belong next to the assertions that need them. Keep shared fixtures small; never use a developer's Content Project as scratch data. Full game content, launchers and narrative playthroughs are maintained outside this repository.
