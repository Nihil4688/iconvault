# Future Works

Things to fix or build later. When an item is done, tick it and record the change in [AGENT_NOTES.md](AGENT_NOTES.md).

## Bugs to fix

The full list of app issues is in [APP_ISSUES.md](APP_ISSUES.md). The two below are issues 1 and 2 there.

Both were found by reading the code on 2026-12-16. Neither has been reproduced in the running app yet.

- [ ] **1. Wrong message after deleting a folder**
  - **Problem:** deleting a folder moves its icons to the trash, but the message says they "moved to Uncategorized".
  - **Where:** the message is in `client/src/pages/ProjectPage.tsx` (line 237). The delete is `deleteFolder` in `server/src/services/folderService.ts` (line 113).
  - **Likely fix:** change the message to say the icons moved to the trash.

- [ ] **2. "Cannot be recoloured" setting is lost**
  - **Problem:** icons with gradients, masks and similar features are marked `canBeColorized: false`. Bulk upload and Duplicate Project don't copy that value, so the new icons get the default, `true`, and can be recoloured by mistake in previews.
  - **Where:** `tryBulkImportUpload` in `server/src/services/iconService.ts` (near line 288) and `duplicateProject` in `server/src/services/projectService.ts` (near line 387).
  - **Likely fix:** copy `canBeColorized` in both places. Icons already saved with the wrong value would need a one-time correction.

## Features and ideas

- [ ] **Decide with the manager: can editors share projects?** Currently yes (option B). To switch to owner only (option A), change `EDITORS_CAN_SHARE_BY_DEFAULT` in `server/src/lib/permissions.ts` to `false`. This no longer affects private libraries, which are view only.
- [ ] **Confirm the parts the new design does not show** (listed in the 2026-12-16 redesign reply): import, icon search, status and sort, mobile layout, and where new libraries ask for description, prefix and colour.
- [ ] **Server messages still say "project"**, for example "Project name … already exists". Change them together with the MCP tools and their tests.
- [ ] **Check font files for duplicate names before uploading.** The new duplicate confirmation covers SVGs, sprites, METROP files and ZIPs, but not TTF/WOFF fonts, whose glyph names are only read on the server. The font import already has a dry run that could feed the same box.
- [ ] **Drag and drop on touch screens.** The browser's own drag and drop does not work with fingers on phones and tablets; there the group menu (Move up / Move down) and Edit Details still work.
- [ ] **Keep the Unicode starting point in library exports.** Export / import of a whole library does not carry `startCodepoint` yet, so an imported copy starts at E001.
- [ ] **Invite people who have never signed in.** For now a person must sign in once before a project can be shared with them.
- [ ] **Email people when a project is shared with them.** For now it only appears under Shared With Me.
