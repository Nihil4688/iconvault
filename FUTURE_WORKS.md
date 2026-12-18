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

- [ ] **Decide with the manager: can editors share projects?** Currently yes (option B), for every library; the per-library "Allow editors to share" option was removed on 2026-12-17. To switch to owner only (option A), change `EDITORS_CAN_SHARE` in `server/src/lib/permissions.ts` to `false`.
- [ ] **Confirm the parts the new design does not show** (listed in the 2026-12-16 redesign reply): import, icon search, status and sort, mobile layout, and where new libraries ask for description, prefix and colour.
- [ ] **Server messages still say "project"**, for example "Project name … already exists". Change them together with the MCP tools and their tests.
- [ ] **Check font files for duplicate names before uploading.** The new duplicate confirmation covers SVGs, sprites, METROP files and ZIPs, but not TTF/WOFF fonts, whose glyph names are only read on the server. The font import already has a dry run that could feed the same box.
- [ ] **Drag and drop on touch screens.** The browser's own drag and drop does not work with fingers on phones and tablets; there the group menu (Move up / Move down) and Edit Details still work.
- [ ] **Keep the Unicode starting point in library exports.** Export / import of a whole library does not carry `startCodepoint` yet, so an imported copy starts at E001.
- [ ] **Community group choice in other places.** Only the "Make library public" box on the home screen offers Community groups. Making a library public from the Share box, and the group field in Edit Details or Settings, list only your own groups; a library sitting in someone else's group shows no matching choice there.
- [ ] **Google sign-in is still possible.** Public was removed because everyone uses Microsoft accounts, but the Google sign-in button and server route are unchanged. Remove them if Google accounts should stop working.
- [ ] **Decide how Community is organised (parked by the user on 2026-12-17).** Making a library public offers only groups already in Community or General, so a library that fits none goes to General, which fills up. The root cause: personal groups also act as Community categories. Options discussed: (1) "New group" in the Make public dropdown; (2) fixed categories managed by admins, required to publish, with "Suggest a category" (like Figma Community and Notion's gallery), recommended, possibly with tags later; (3) tags instead of groups (like GitHub topics); (4) Community grouped by creator or team (like Iconify). **2026-12-18: the user chose option 2, to be built later.** Community categories kept apart from personal groups, admin-managed (Categories tab in Manage Libraries), required when sharing with Sync Community, no General. Still to decide: full version with "Suggest a category" (about 2-4 h) or a faster one without it (about 1-2 h); and whether deleting a category that holds libraries is blocked or moves them. Existing Community groups do not need keeping (the team will delete them). Replaces the Community group dropdown and the community-group rules in `projectService.ts`; "My projects" stays. **2026-12-18: built (faster version; deleting moves the libraries first) on branch `community-categories`, waiting for the manager's yes before it is merged into `share-module`.** Still open: "Suggest a category" if wanted later.
- [ ] **Community groups with the same name.** Two people can each make a "Brand" group, so the dropdown shows both, told apart only by "by <name>". Related to issue 3 in APP_ISSUES.md.
- [ ] **Invite people who have never signed in.** For now a person must sign in once before a project can be shared with them.
- [ ] **Email people when a project is shared with them.** For now it only appears under Shared With Me.

- [ ] **Draft is Community-only (2026-12-17).** Open points: editing a published Community library without "Edit in Draft" still changes it live (nothing blocks it); the Draft / Published status filter on the home screen could be limited to Community; old private drafts in the dev DB are to be deleted by the user.
