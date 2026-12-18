# App Issues

Issues found in the IconVault app while building features, using the UI or reading the existing code. This list is meant to be shared with the team.

**How to use this file**
- New issues get the next number. Numbers are never reused.
- **Status:** `Open`, `Fixed` or `Won't fix`.
- **Confirmed by:** `Code` means found by reading the code, not yet seen in the running app. `App` means reproduced in the running app.
- When an issue is fixed, change its status here and log the change in [AGENT_NOTES.md](AGENT_NOTES.md).

## Summary

| # | Issue | Area | Severity | Status | Confirmed by |
|---|---|---|---|---|---|
| 1 | Wrong message after deleting a folder | UI | Medium | Open | Code |
| 2 | "Cannot be recoloured" setting is lost | Server | Medium | Open | Code |
| 3 | Group names clash between different users | Server | Medium | Open | Code |
| 4 | Settings page mentions an import button that does not exist | UI | Low | Open | Code |
| 5 | README gives the wrong Node.js version | Docs | Low | Open | Code |
| 6 | README says the MCP tools are read-only | Docs | Medium | Open | Code |
| 7 | Icon details loading placeholder has an invalid CSS class | UI | Low | Open | Code |
| 8 | Packages with known security vulnerabilities | Packages | Needs review | Open | `npm install` report |
| 9 | Many client tests fail | Tests | High | Open | Test run |
| 10 | The icon drawer tests never finish | Tests | High | Open | Test run |
| 11 | 52 server database test results fail | Tests | High | Open | Test run |
| 12 | `MS_CLIENT_SECRET` holds the wrong value | Setup | Medium | Open | Microsoft's reply |
| 13 | 19 libraries still have the removed "public" access | Data | Medium | Open | Database check |

## Details

### 1. Wrong message after deleting a folder
- **Problem:** deleting a folder moves its icons to the trash, but the message says they "moved to Uncategorized". Users will look in the wrong place.
- **Where:** `client/src/pages/ProjectPage.tsx` line 237; `deleteFolder` in `server/src/services/folderService.ts` line 113.
- **Suggested fix:** say that the icons moved to the trash.

### 2. "Cannot be recoloured" setting is lost
- **Problem:** icons with gradients, masks and similar features are marked `canBeColorized: false`. Bulk upload and Duplicate Project do not copy that value, so new icons get the default, `true`, and can be recoloured by mistake in previews.
- **Where:** `tryBulkImportUpload` in `server/src/services/iconService.ts` near line 288; `duplicateProject` in `server/src/services/projectService.ts` near line 387.
- **Suggested fix:** copy `canBeColorized` in both places, and correct icons already saved with the wrong value.

### 3. Group names clash between different users
- **Problem:** if one user has a group called "Marketing", no other user can create one with that name. The error also reveals that the name exists, even when the other user's group is not visible to them.
- **Where:** `server/src/services/projectService.ts` lines 222 and 234 check all users. The database index in `server/src/models/ProjectGroup.ts` line 29 is per owner.
- **Suggested fix:** add `ownerId` to both checks. Ask the team first in case names were meant to be unique for everyone.

### 4. Settings page mentions an import button that does not exist
- **Problem:** Library Settings tells users to "Use Import library on the dashboard", but the dashboard has no such button. Hiding it looks deliberate, because a test checks that it is absent. The hidden file input and its code are still there.
- **Where:** `client/src/components/workspace/SettingsTab.tsx` (Export Library); `handleImportChosen` in `client/src/pages/DashboardPage.tsx`.
- **Suggested fix:** either bring the button back, or remove the sentence and the unused code.

### 5. README gives the wrong Node.js version
- **Problem:** the README says Node.js 18+, but the server package `svg-pathdata` 9.0.0 requires Node.js 24.14 or newer.
- **Where:** `README.md` line 25; `server/package.json` line 35.
- **Suggested fix:** update the README and add an `engines` entry to `server/package.json`.

### 6. README says the MCP tools are read-only
- **Problem:** the README lists five MCP tools and says they are read-only. The code also has tools that create, change and permanently delete data, so someone could share a write token believing it is harmless.
- **Where:** `README.md` line 153; `server/src/routes/mcpTools.ts`.
- **Suggested fix:** update the tool list and explain what a write token can do.

### 7. Icon details loading placeholder has an invalid CSS class
- **Problem:** `grid-cols-[repeat(4, auto)]` contains a space, so it is split into two class names and the column layout is not applied. It only affects the placeholder shown while an icon loads.
- **Where:** `client/src/components/workspace/IconDrawer.tsx` line 112.
- **Suggested fix:** match the loaded panel, which uses `grid-rows-[repeat(4,auto)]`.

### 8. Packages with known security vulnerabilities
- **Problem:** on 2026-12-16 `npm install` reported 20 vulnerabilities in the server (3 critical, 5 high) and 16 in the client (1 critical, 5 high). It has not been checked whether they affect how this app uses the packages.
- **Where:** `server/package-lock.json` and `client/package-lock.json`.
- **Suggested fix:** review `npm audit` in each folder and update in a separate change, with the tests run afterwards.

### 9. Many client tests fail
- **Problem:** about 270 client tests failed on 2026-12-16 before the sharing work touched the client. The examples checked expect older wording or markup, for example "Edit details" where the app says "Edit Details". With this many failures, the tests cannot show when something new breaks.
- **Where:** mostly `client/src/components/workspace/*.test.tsx` and `client/src/pages/*.test.tsx`.
- **Suggested fix:** update the tests to match the current screens, checking each one for a real bug.

### 10. The icon drawer tests never finish
- **Problem:** `IconDrawer.test.tsx` gets stuck using a full CPU core, so `npm test` in the client never ends. The cause is not known; it could be an endless loop in the component or in the test.
- **Where:** `client/src/components/workspace/IconDrawer.test.tsx`. 8 of its 21 tests finish.
- **Suggested fix:** find the test it stops on and check whether the component can freeze in the app too.

### 11. 52 server database test results fail
- **Problem:** `npm run test:db` reports 50 failures, the same ones on the original code (commit `cf4f909`) and with the sharing work. They are in export and import, sprites, font building and font history. Many stop with "Invalid project id", which suggests that the test's own project could not be created first.
- **Where:** `server/tests/db/`.
- **Suggested fix:** start with the project creation step in those tests and compare it with the current validation rules.
- **2026-12-18:** now 52, the same 52 on commit `e95e43f` and on the `community-categories` branch (checked by comparing the failing test names). One cause found: the font tests make several libraries with the same name (for example "Fonty"), and the rule against two libraries of one owner sharing a name refuses all but the first, so later steps get no project id.

### 12. `MS_CLIENT_SECRET` holds the wrong value
- **Problem:** Microsoft refuses the secret in `server/.env` (error 7000215). It has the format of a Secret ID, not of the secret's Value. Sign-in does not use it, so nobody noticed, but colleagues' photos need it.
- **Where:** `server/.env`, and possibly other servers that use the same settings.
- **Suggested fix:** in the Azure portal, open the app registration, create a new client secret and copy its **Value** into `MS_CLIENT_SECRET`. Also add the Microsoft Graph application permission `User.Read.All` (or the narrower `ProfilePhoto.Read.All`) and grant admin consent.

### 13. 19 libraries still have the removed "public" access
- **Problem:** Public was removed on 2026-12-17 with no backward compatibility, but 19 libraries in the dev database (`svg-compiler`) still have `visibility: "public"`. The Share box crashed on them ("Element type is invalid ... SharingPanel"); the server now shows them as private (fixed 2026-12-18 on `community-categories`). They do not appear in Community, and saving any change to them fails, because the model only accepts "private" or "organization".
- **Where:** the `projects` collection; `serialize` in `server/src/services/projectService.ts` and `getSharing` in `server/src/services/sharingService.ts`.
- **Suggested fix:** the user chose to leave the records for now (the team plans to clean up old libraries). Converting them to "private" would end the save errors. The crash fix is on `share-module` and `community-categories`.
