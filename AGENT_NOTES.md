# Agent Notes

A running log of what the AI agent changes in this codebase. Newest entry first.

Each entry says what changed, why, which files, and what was tested. Ideas and bugs for later go in [FUTURE_WORKS.md](FUTURE_WORKS.md). Never put passwords, tokens or `.env` values in this file.

---

## 2026-12-18: Old "public" libraries no longer crash the Share box

- **Branch:** `community-categories`
- **What changed:** the server sends any access value other than Sync Community as private (`serialize` in `projectService.ts`, `getSharing` in `sharingService.ts`). The Share box (3-dot menu "Share with Sync Community", and Manage Library) crashed on the 19 libraries still marked "public" in the dev database.
- **Why:** reported by the user with a screenshot. The user chose to leave the 19 records as they are (APP_ISSUES 13).
- **Tested:** server type check, unit tests 191/191. Not checked in the browser by Claude.
- **Committed:** yes (2026-12-18, `community-categories`; the same fix is on `share-module`).

## 2026-12-18: Community categories managed by admins (option 2)

- **Branch:** `community-categories` (from `share-module`), kept apart so it can be dropped cleanly if the manager says no.
- **What changed:**
  - **New model** `CommunityCategory` (collection `communityCategories`: name, order). Libraries get `categoryId`.
  - **Rules** (`projectService.ts`):
    - Sharing with Sync Community needs a category, wherever it happens (create, Edit, the Share box, MCP). The check is in `setGeneralAccess`.
    - A Sync Community library cannot be left without one. Going private keeps it, for next time.
    - Anyone who manages the library may pick it.
    - Personal groups are personal again: a library goes only in one of its owner's own groups. The Community-group rules and `GET /api/projects/groups/community` are removed.
  - **API** `/api/community-categories`: everyone lists; admins add, rename, reorder (`PUT /order`) and delete. Deleting one that holds libraries needs `moveTo`, and its libraries move first.
  - **Admin screen** `/admin/categories` (new "Categories" tab, and "Community Categories" in the Manage menu):
    - Add a category.
    - Rename it in place.
    - Move it up or down.
    - Delete it. If it holds libraries, the delete box asks where they go.
  - **Share boxes:**
    - "Community category" replaces "Community group". It starts on "Select a category", with no General.
    - It starts on the kept category when a library is shared again.
    - When there are no categories, it explains and Share stays off.
  - **Home screen:**
    - Community and "My projects" are split by category, in the admins' order.
    - Older Community libraries without one show under "No category".
  - **MCP:** `create_project` and `update_project` take `categoryId`. Leaving it out lists the categories in the error.
- **Why:** requested by the user (option 2, faster version: no "Suggest a category"; deleting moves the libraries).
- **Note:** until an admin adds a category, nobody can share with Sync Community.
- **Tested:**
  - Server: unit 191/191.
  - Server database tests:
    - 3 new category tests pass.
    - The other 52 failures are the same ones as on the last commit (APP_ISSUES 11).
  - Client:
    - New admin page tests 9/9.
    - Home screen 43/43.
    - Share box and library tests pass.
    - Admin Libraries page: 11 old failures remain (APP_ISSUES 9). I fixed the 2 tests about the tabs and the Manage menu.
  - Not checked in the browser: the in-app browser was not signed in.
- **Committed:** yes (2026-12-18, branch `community-categories`).

## 2026-12-18: Community group dropdown in the Share box; no default group

- **Branch:** `share-module`
- **What changed:**
  - **One shared dropdown** (`components/projects/CommunityGroupSelect.tsx`, values in `communityGroups.ts`):
    - It starts on a disabled "Select the group" placeholder.
    - General (no group) is one of the choices, next to the groups already in Community. Nothing is picked by default.
    - It is marked required (red *).
  - **Share with Sync Community box** (`VisibilityDialog.tsx`): uses it, and Share stays off until a group is picked (new `confirmDisabled` option on `ConfirmDialog`).
  - **Share box** (`SharingPanel.tsx`):
    - Choosing Sync Community no longer saves at once. The group dropdown appears with Share and Cancel; Share saves visibility and group together through `updateProject`.
    - Once a library is in Sync Community, the same dropdown shows its current group and moves it straight away.
    - Only the owner gets the dropdown, because the server lets only the owner change a library's group. An admin sharing someone else's library keeps the old one-step behaviour.
  - **Server:** the sharing reply now includes `groupId`, so the Share box knows the current group.
- **Why:** requested by the user.
- **Tested:**
  - Share box, library components and home screen tests: 56 of 56 pass.
  - 2 new Share box tests: sharing with a group, then moving it; and Cancel.
  - Not checked in the browser by Claude.
- **Committed:** yes (2026-12-18 commit).

## 2026-12-18: "My projects" opens a page of your Community cards by group

- **Branch:** `share-module`
- **What changed:**
  - In the sidebar, "My projects" under Community is a plain row (person icon, count) instead of a dropdown listing names.
  - Clicking it opens `?tab=community&group=my-projects`. The page shows only your own Community libraries, as cards under a heading for the group each one is in (General when none), with the usual card menus.
  - A table version was tried first; the user preferred cards under groups, so it was removed before committing.
  - The card's actions menu moved to `components/projects/libraryActions.tsx` (`libraryActions`, `ProjectCardActions`).
  - Also fixed:
    - Yesterday's Settings test used `unmount`, which its helper doesn't return. It now uses `cleanup()`.
    - Three home screen tests from yesterday failed because one's own Community library now also shows under My projects; they're updated.
- **Why:** requested by the user.
- **Main files:** `client/src/components/projects/LibraryNav.tsx`, `client/src/pages/DashboardPage.tsx`, `client/src/components/projects/ProjectCard.tsx`, `client/src/components/projects/libraryActions.tsx`, and the tests `DashboardPage.test.tsx` and `TrashSettings.test.tsx`.
- **Tested:**
  - Type check and lint pass.
  - Home screen tests: 40 of 40 pass.
  - Earlier run, before the switch to cards: 55 of 55 across the home screen and library components.
  - Not checked in the browser by Claude.
- **Committed:** yes (2026-12-18 commit).

## 2026-12-18: No letter circle on "Created by"

- **Branch:** `share-module`
- **What changed:** library cards in Shared and Community show just "Created by <name>"; the circle with the creator's first letter is gone.
- **Why:** requested by the user.
- **Main file:** `client/src/components/projects/ProjectCard.tsx`.
- **Tested:** lint passes. Not checked in the browser by Claude; the user's open app picks it up through Vite.
- **Committed:** yes (2026-12-18 commit).

## 2026-12-17: "Public" removed completely (no backward compatibility)

- **Branch:** `share-module`
- **What changed:**
  - `public` is gone from the Project model, the types, the permission rule, the visibility filter, the admin count, and the app ("Public (no longer offered)" choices, labels and badge).
  - The move script (`move-public-to-sync-community.ts` and `npm run move:sync-community`) is deleted.
  - Not changed: the list API's `scope=public` name, which only means "the Community list".
  - The sprite/font rule that didn't keep a "selected icons" download as a version for public libraries now applies to Sync Community libraries, which took public's place.
  - `seed-demo` puts its made-up users in a demo organization and makes Sync Community libraries instead of public ones.
- **Tests:**
  - Every test user now belongs to one harness organization by default (`organizationId: null` for none).
  - Test setups that made "public" libraries make Sync Community ones.
  - `makeLegacyPublic` is replaced by `makeCommunity`.
  - The permission unit tests use a Community library.
  - The client tests' "public" fixtures are now "organization"; the old-public Share box test is removed.
- **Why:** requested by the user: the app is in development and nobody uses it, so no backward compatibility anywhere.
- **Heads-up:** any library still saved as `public` in a database is no longer recognised. It shows to nobody but its owner and admins, and changing its settings may fail validation. The user said they don't need these kept.
- **Committed:** yes (a27b403, pushed to share-module).

## 2026-12-17: Draft is for Community only; "Edit in Draft"; "My projects" on the Community page

- **Branch:** `share-module`
- **What changed:**
  - **Server rule:** a private library is never a draft.
    - Asking for a draft on a private library (create or update) is refused with "Only a Sync Community library can be a draft.".
    - Making a library private ends its draft.
    - The MCP `update_project` text says so.
  - **Card menu:**
    - A private library has no Publish / Move to Draft.
    - A published Community library has "Edit in Draft": it becomes a draft, hidden from Sync Community and from people it is shared with, and the library opens so it can be changed. The toast says it is hidden until published.
    - A Community draft has "Publish".
    - The card line for a draft reads "Draft · hidden from Sync Community".
  - **Settings, Danger Zone:** the Move to Draft / Publish row only shows for Community libraries.
  - **Community page:** starts with a "My projects" group (your own Community libraries from every group and General), which folds like the others and has View all. `MY_PROJECTS` and `myCommunityProjects` are in `client/src/lib/libraries.ts`.
  - Existing private drafts are left as they are: the user will delete them (test app).
- **Why:** requested by the user. Private libraries are only seen by their owner, so Draft only matters in Community; while the owner edits, others shouldn't see half-done work (the user chose "hidden until republished").
- **Main files:**
  - Server: `services/projectService.ts`, `routes/mcpTools.ts`, and the tests `db/projects`, `db/sharing` and `db/adminProjects`.
  - Client: `components/projects/ProjectCard.tsx`, `components/workspace/SettingsTab.tsx`, `components/workspace/ProjectHeader.tsx`, `pages/DashboardPage.tsx`, `lib/libraries.ts`, and their tests.
  - The three Settings draft tests in `TrashSettings.test.tsx` were already failing before today (they looked for old button names). They now test the new rule.
- **Committed:** yes (a27b403, pushed to share-module).

## 2026-12-17: No Draft / Published switch on cards; new libraries start published

- **Branch:** `share-module`
- **What changed:**
  - The Draft / Published switch at the bottom of your own cards in Community is gone. Publish / Move to Draft stays in the card's three-dot menu (owners and admins): a draft shows "Publish", a published library shows "Move to Draft".
  - The New library box no longer asks for a draft: a new library is created published and private (only the owner sees it), so Share works straight away. The box's note now says "Only you can see it until you share it."; the toast no longer says "as a draft".
  - Draft still exists (menu, status filter, Settings), and existing drafts are unchanged. Whether to drop drafts altogether is open (see FUTURE_WORKS.md).
- **Why:** requested by the user: a private library is only visible to its owner, so starting as a draft added nothing.
- **Main files:** `client/src/components/projects/ProjectCard.tsx`, `client/src/components/projects/NewLibraryDialog.tsx`, `client/src/pages/DashboardPage.tsx`, `client/src/pages/DashboardPage.test.tsx`.
- **Committed:** yes (a27b403, pushed to share-module).

## 2026-12-17: "My projects" under Community in the sidebar

- **Branch:** `share-module`
- **What changed:**
  - The Community section in the sidebar starts with one "My projects" dropdown: an arrow, the words "My projects" and a count.
  - Opening it lists every Community library you own (Sync Community, and any still public from before), from all groups and General, by name only, A to Z.
  - Each name opens the library. No photos or icons.
  - Open or closed is remembered in this browser (`libraryNav:myProjectsOpen`); it starts closed.
  - It is hidden when you have no Community libraries, or when Community is folded away.
  - A first try put arrows on each Community group instead; the user did not want that, and it was removed before being committed.
- **Why:** requested by the user, so people who contributed libraries to Community can find and update them.
- **Main files:** `client/src/components/projects/LibraryNav.tsx` (new `userId` prop), `client/src/pages/DashboardPage.tsx`.
- **Tested:**
  - 1 new home screen test, which passes.
  - Type check and lint pass.
  - On this run 3 other home screen tests failed on 1-second waits while Windows Explorer held the CPU at 100%. The same tests passed earlier today, so the slowness is the likely cause; not yet confirmed.
  - Not checked in a browser yet, for the same reason.
- **Committed:** yes (a27b403, pushed to share-module).

## 2026-12-17: Removed "Allow editors to share this library"

- **Branch:** `share-module`
- **What changed:** the checkbox is gone from the Share box, and so is the per-library setting behind it. Every library follows one rule, `EDITORS_CAN_SHARE` in `server/src/lib/permissions.ts` (true: editors can add people, never remove them or change their access). The `allowEditorSharing` field was removed from the Project model, the sharing API (`PATCH /api/projects/:id/sharing` now refuses it), the sharing reply and the client types. Libraries that had it turned off in the database now follow the app-wide rule; the leftover field is ignored.
- **Why:** requested by the user.
- **Main files:** server `lib/permissions.ts`, `lib/validation.ts`, `models/Project.ts`, `services/sharingService.ts`, `services/projectService.ts`, `routes/sharingRoutes.ts`, `README.md`; client `components/projects/SharingPanel.tsx`, `api/types.ts`, `api/sharing.ts`.
- **Tested:** permission and validation unit tests (50 pass); Share box and sharing database tests updated.
- **Committed:** yes (a27b403, pushed to share-module).

## 2026-12-17: After New library, open its group and point at it

- **Branch:** `share-module`
- **What changed:**
  - New library already started on the group you were looking at (your own groups).
  - After creating, the home screen now opens that group in My libraries (General when none) instead of the whole My libraries list.
  - Search, type and status filters are cleared so nothing hides it; the group is expanded.
  - The new card scrolls into view with a blue ring for 5 seconds, and is shown even past the first page.
  - The message names the group: "Created “X” in “Payments” as a draft." (a group made with + inside the box, before the list reloads, is not named).
- **Why:** requested by the user.
- **Main files:** `client/src/pages/DashboardPage.tsx`, `client/src/components/projects/ProjectCard.tsx` (`fresh` prop).
- **Tested:** 2 new home screen tests and 1 updated; all 38 pass. Checked in a browser with made-up data: created "Refund Icons" from the "Payments" group, which stayed open with the new card first and ringed.
- **Committed:** yes (a27b403, pushed to share-module).

## 2026-12-17: Sync Community replaces Public; invited people can edit

- **Branch:** `share-module`
- **Why:** requested by the user. IconVault is internal and everyone signs in with a Microsoft work account, so the organization-wide choice replaces Public.
- **Share box, General Access:**
  - "Everyone at <organization>" is now **Sync Community**: view only. A green "Only view" pill replaces the role dropdown.
  - **Public is removed.** A library still public from before shows "Public (no longer offered)" until its owner changes it.
  - A line under the dropdown explains the current choice.
  - People invited by name can now be **Can view or Can edit on every library**, "Only people invited" included. Before, private libraries were view only. "Allow editors to share" now shows for private libraries too.
- **Fix:** in the Share box, a click outside the people search closes its suggestions and keeps the typed text.
- **Community** now lists Sync Community libraries, plus any still public from before; "Shared" lists only libraries shared by name.
  - Card menu: "Make Public" is now "Share with Sync Community", with the same Community group dropdown and General as the default.
  - The card says "Sync Community · view only"; the badge reads "Sync Community" in green.
  - Settings and Edit Details offer "Sync Community" instead of Public.
  - The admin totals and landing page wording are updated.
- **Server:**
  - New and updated libraries accept only `private` or `organization`; public is refused (validation, MCP tools).
  - `organizationRole` accepts only "viewer", and an old "editor" role counts as viewer (`permissions.ts`).
  - `allowsEditors` is now always true.
  - A new library created as `organization` gets the owner's organization.
  - Community (`scope=public`) and Community groups mean Sync Community plus old public libraries, filtered to what the person can see.
- **Existing data:** new script `npm run move:sync-community` (counts only) / `-- --confirm`. (Deleted later the same day, see "Public removed completely".)
  - Moves public libraries to Sync Community; owners with no organization go to "Only people invited".
  - Turns every saved organization "Can edit" into "Can view".
  - **Not run on any database.**
- **Main files:**
  - Client: `components/projects/SharingPanel.tsx`, `VisibilityDialog.tsx`, `ProjectCard.tsx`, `ProjectBadges.tsx`, `ProjectFormDialog.tsx`, `workspace/SettingsTab.tsx`, `workspace/ProjectHeader.tsx`, `lib/libraries.ts`, `pages/DashboardPage.tsx`, `admin/AdminStats.tsx`, `pages/LandingPage.tsx`.
  - Server: `lib/permissions.ts`, `lib/validation.ts`, `services/projectService.ts`, `services/adminService.ts`, `routes/mcpTools.ts`, `scripts/move-public-to-sync-community.ts`, `package.json`.
- **Tests:** Share box, home screen, permission, validation, sharing and project tests updated to the new rules.
  - The DB test harness turns a test's "create public" into a private library given the old public setting, since the API refuses public.
  - Server: the same 50 old failures as before, no new ones.
  - App: no new failures. The one header test that fails also fails without these changes.
  - Checked in a browser with made-up users in one made-up organization.
- **Committed:** yes (a27b403, pushed to share-module).

## 2026-12-17: Sidebar sections fold away, counts in coloured circles

- **Branch:** `share-module`
- **What changed:** in the home screen sidebar, My libraries, Shared and Community each have an arrow on the right that hides or shows their groups (and, for My libraries, "New group"). The choice is remembered in this browser (`libraryNav:collapsed` in local storage). Clicking the section name still opens it. Each section's count now sits right after its name in a coloured circle: blue for My libraries, violet for Shared, green for Community (the same colours as the access badges).
- **Why:** requested by the user.
- **Main file:** `client/src/components/projects/LibraryNav.tsx`.
- **Tested:** 1 new home screen test (fold, remembered after reopening, count in a circle); all 36 home screen tests pass. Checked in a browser with made-up data, including after a reload.
- **Committed:** yes (a27b403, pushed to share-module).

## 2026-12-17: Choose a Community group when making a library public

- **Branch:** `share-module`
- **What changed:** the "Make library public" box has a "Community group" dropdown listing every group already in Community (a group that holds at least one public library that isn't archived), with who made it and how many public libraries it has. It starts on "General (no group)", as the user asked: making a library public moves it to General unless a group is picked. Picking another person's group puts your library in it in Community; the group stays theirs (they rename or delete it). Making a library private has no dropdown.
- **Rules (server):** a library may join someone else's group only if the library is public and the group is already in Community; a private library gets "Only a public library can join a group someone else made." When such a library goes private or is archived, it leaves that group and goes to General, because the group's owner could no longer see it. Deleting a group now sends everyone's libraries in it to General, not just the owner's.
- **Server:** new `GET /api/projects/groups/community`; `updateProject` and `deleteProjectGroup` in `services/projectService.ts`; route in `routes/projectRoutes.ts`.
- **Client:** new `components/projects/VisibilityDialog.tsx` (replaces the confirm box in `pages/DashboardPage.tsx`); `listCommunityGroups` in `api/projects.ts`; `CommunityGroup` in `api/types.ts`. Toast: "“X” is now public, in “Group”." or "…, in General."
- **Why:** requested by the user.
- **Tested:** 2 new home screen tests (dropdown, default General, picking a group, private has none) and the old one updated; 1 database test (list, refusals, joining, leaving when private, group deleted). Checked in a browser with two made-up users: the list showed only the groups in Community, and the library appeared in the other user's group in Community.
- **Committed:** yes (a27b403, pushed to share-module).

- **What changed:** Focus navigation now requests only the destination folder's icon count (up to the existing display cap) instead of always requesting 1,000 icons. A shimmer loading state appears during the jump until the replaced icon is ready.
- **Why:** The user reported the navigation felt slow and asked for loading feedback.
- **Main files:** `client/src/components/workspace/IconsTab.tsx`, `client/src/components/workspace/IconsTab.test.tsx`.
- **Tested:** 2 focused upload/focus tests pass; client type-check and ESLint pass.

## 2026-12-17: Focus replaced icons in their existing folder

- **What changed:** After an upload, copy, or paste replaces an existing icon, the Icons view switches to that icon's existing folder and scrolls it into view. Replaced icons are not marked as new; newly created icons in a mixed result still receive their New badge.
- **Why:** Requested by the user.
- **Main files:** `client/src/components/workspace/IconsTab.tsx`, `client/src/components/workspace/IconsTab.test.tsx`.
- **Tested:** 2 focused upload/focus tests pass; client type-check and ESLint pass.

## 2026-12-17: Uploads only from icon folders

- **What changed:** The Upload Icons action is hidden in All Icons and remains available from Uncategorized or a folder. The empty All Icons state directs editors to choose a folder to upload. All Icons continues to show the project-wide icon list, including Uncategorized and folder contents.
- **Why:** Requested by the user.
- **Main files:** `client/src/components/workspace/IconsTab.tsx`, `client/src/components/workspace/IconsTab.test.tsx`.
- **Tested:** 8 focused IconsTab tests, client type-check and ESLint pass. The full IconsTab test file has 15 failures from existing assertions using outdated accessible-name casing; unrelated tests were not changed.

## 2026-12-17: Drag and drop for groups and libraries

- **Branch:** `share-module`
- **What changed:** on the home screen you can drag your own library cards onto one of your groups (in the sidebar or a group section on the page) to move them there; while dragging, the sidebar also offers "General (no group)" to take a library out of its group. You can drag your own groups (a sidebar row, or a group heading on the page, which shows a grip on hover) above or below another to change their order. The move shows at once with a toast and Undo; if the server refuses, it goes back. Feedback: the dragged item dims, a group that would take a library gets a blue ring, and a blue line shows where a group would go. Keyboard: Move up / Move down in each group's menu (moving a library already works through Edit Details or Settings). Only your own libraries and groups can be dragged; Shared and Community stay as they are.
- **Server:** groups have a `position` (null until the owner arranges them; those come first, newest first, as before). New `PUT /api/projects/groups/order` with `{ groupIds }`, owner's groups only, each once. Moving a library uses the existing `PATCH /api/projects/:id` with `groupId`.
- **Why:** requested by the user.
- **Main files:** client `components/projects/useLibraryDrag.ts` (new), `LibraryNav.tsx`, `ProjectCard.tsx`, `pages/DashboardPage.tsx`, `api/projects.ts`; server `models/ProjectGroup.ts`, `services/projectService.ts`, `routes/projectRoutes.ts`, `lib/validation.ts`.
- **Tested:** 7 home screen tests (drop on sidebar and page, General, same group, refused move, reorder, keyboard, refused order, only your own). 2 database tests for the order. Checked in a browser with made-up libraries: the ring, the line, the move saved, and the group order kept after a reload. Touch screens are not covered (see FUTURE_WORKS.md).
- **Committed:** yes, on `share-module`.

## 2026-12-17: Unicode Starting Point moves to Settings

- **Branch:** `share-module`
- **What changed:** font libraries now store where their Unicode values begin (`startCodepoint`, default E001). Settings has a new "Unicode Starting Point" section (owners and admins). Changing it asks first, then renumbers every icon that has a value from the new start, in its current Unicode order with no gaps (as the user chose); icons in the trash come after the active ones so a restore cannot clash; new uploads continue after the last one; a new library's first upload starts at the starting point. In the Font Builder the field is read only and shows the saved value, with a note pointing to Settings. The Font Builder no longer changes the start from the chosen icons or offers to rebase codepoints itself. Sprite libraries are unchanged (the user chose font libraries only).
- **Server:** `PUT /api/projects/:id/start-codepoint` (manage permission, font libraries only, E000 to F8FF, refuses a start that would run past F8FF and says the highest one that fits). No transactions are used in this codebase, so icons first get temporary values above the font range that keep their order, then their final ones; running it again finishes an interrupted change. Duplicating a library keeps its starting point.
- **Why:** requested by the user.
- **Main files:** client `components/workspace/StartCodepointSettings.tsx` (new), `SettingsTab.tsx`, `FontTab.tsx`, `lib/fontDefaults.ts`, `api/projects.ts`, `api/types.ts`; server `models/Project.ts`, `services/codepointService.ts`, `services/projectService.ts`, `routes/projectRoutes.ts`, `lib/validation.ts`.
- **Tested:** 8 Settings tests and 2 Font Builder tests; 3 database tests (renumbering, trash, upload counter, first upload, refusals, permissions). Checked in a browser: E001 to E101 renumbered five icons to E101–E105, and the Font Builder showed E101 read only.
- **Committed:** yes, on `share-module`.

## 2026-12-17: Confirm before uploading icons whose names exist

- **Branch:** `share-module`
- **What changed:** before an upload or paste, the app asks the server which names the library already has. If any, a "Confirm Duplicate Icons" box (in the style of the Windows folder-merge box the user sent) lists each existing icon (preview, name, last change) next to the new file, names the chosen action (Keep Both, Replace It or Skip) and what it will do, and asks Yes / No. No goes back to the form with nothing sent; Yes runs the upload exactly as before. It covers SVG files, sprites, METROP files, the SVGs inside a ZIP (read in the browser with `fflate`, now a client package too) and pasted code. Font files (TTF, WOFF and so on) are not checked first, since their glyph names are only known on the server. If the check fails, the box says so and nothing is uploaded.
- **Server:** `POST /api/projects/:id/icons/existing` with `{ names }` (edit permission), using the upload's own naming rule; returns the total and the first 200 matches.
- **Why:** requested by the user.
- **Main files:** client `components/workspace/DuplicateIconsDialog.tsx` (new), `UploadDialog.tsx`, `lib/upload.ts`, `lib/readFile.ts`, `api/icons.ts`, `package.json`; server `services/iconService.ts`, `routes/iconRoutes.ts`, `lib/validation.ts`.
- **Tested:** 5 upload dialog tests and 2 database tests. Checked in a browser: a ZIP with home, star and minus listed home and star; Keep Both added home-1, star-1 and minus.
- **Committed:** yes, on `share-module`.

## 2026-12-17: Merged main into share-module

- **Branch:** `share-module`
- **What came in from `main`:** 10 commits by Nihilsuresh (pull request #86): icons sorted by Unicode (now the default, ascending, with descending as a choice), search by Unicode and icon ID, a "New" badge on fresh uploads, trash codepoint fixes, reading Unicode when replacing an icon or reading a metrop file, and auto scrolling instead of "Show more".
- **Conflicts and how they were resolved (as the user asked):**
  - `client/src/pages/DashboardPage.tsx` and its test: kept ours. `main` only changed the old home screen (search hint "Search projects, icons, Unicode or IDs", and hid its Create group button).
  - `client/src/components/workspace/IconViews.test.tsx`: kept our wording "Library root" and `main`'s new check for the "New" badge.
  - `client/src/components/workspace/IconsTab.test.tsx`: icon sorting, so the user was asked first and chose `main`'s Unicode order. Only the test title clashed; the sorting code merged without conflict.
- **Tested:** type checks pass; 192 server unit tests and 16 sharing database tests pass; client tests: 243 fail against 247 on `share-module` before, none of them new. The icon database tests have the same 3 failures as before the merge.
- **Committed:** yes, on `share-module`.

## 2026-12-17: Library cards show the description, not the count

- **Branch:** `share-module`
- **What changed:** on every library card, the icon or glyph count ("705 glyphs", "No icons yet") is gone. The description takes its line (one line, cut with "…", full text on hover); a card without one says "No description" in faint text so cards in a row stay the same height. "Updated …" moved to its own small line under it, so the access line ("Shared with 2 people", "Created by …") keeps its full width.
- **Why:** requested by the user.
- **Main files:** client `components/projects/ProjectCard.tsx`, `pages/DashboardPage.test.tsx`.
- **Tested:** 42 home screen and project component tests pass. Checked in a browser with made-up libraries.
- **Committed:** yes, on `share-module`.

## 2026-12-17: New library box gets the old fields back

- **Branch:** `share-module`
- **What changed:**
  - Back from the old New Project box: **Description**, **Prefix** (required, filled in from the name until changed, checked for 1 to 20 lowercase letters, digits, - or _), **Accent Color**, required marks, and a warning when you already have a library with that name.
  - **Group** is now a dropdown (General and your own groups) with a **+** button. The + opens a field for the new group's name. Enter or Add group creates it straight away, picks it and shows it in the sidebar. Escape or X closes only that field.
  - Clicking outside no longer closes the box, so typed details are not lost (as in the old box).
- **Not brought back:** the old "Who Can See It" choice. New libraries start as private drafts, and who can open them is set in the Share box after publishing.
- **Why:** requested by the user.
- **Main files:** client `components/projects/NewLibraryDialog.tsx`, `pages/DashboardPage.tsx` (passes your library names and reloads the groups).
- **Tested:** the home screen tests (4 for this box) and the project component tests pass, 42 in all. Checked in a browser with made-up users.
- **Committed:** yes, on `share-module`.

## 2026-12-17: Share box in the new style

- **Branch:** `share-module`
- **What changed:** the Share box follows the user's two reference screenshots:
  - Title "Share library" with the library's name under it; one rounded email field at the top.
  - The list of people with access, each with "Owner" or their access as plain text with a small arrow. The menu holds Can view, Can edit (not for private libraries) and Remove access, with a tick on the current one.
  - A line, then **General Access** with a **?** button that explains the choices, and one dropdown: Only people invited, Everyone at Syncfusion, Public. Each has an icon, and the chosen one has a tick.
  - At the bottom, **Copy link** on the left and a dark **Done** button on the right. The link box and its text are gone.
- **Kept, though the screenshots do not show them:** suggestions while typing, an **Invite** button and a Can view / Can edit choice that appear only while someone is being added, Can view / Can edit for Everyone at Syncfusion, and "Allow editors to share this library" (not for private libraries).
- **Why:** requested by the user.
- **Main files:** client `components/projects/SharingPanel.tsx`, `ShareProjectDialog.tsx`, `components/ui/DropdownSelect.tsx` (new `matchTriggerWidth` and `align` options, so a menu can be wider than its button).
- **Tested:** the 16 Share box tests were updated and pass; type check and lint pass. Checked in a browser with made-up users, light and dark.
- **Committed:** yes, on `share-module`.

## 2026-12-16: Private libraries are view only

- **Branch:** `share-module`
- **What changed:**
  - In the Share box of a private library, "Can view" is plain text instead of a dropdown, both for new people and for people already added. An X removes someone.
  - "Allow editors to share this library" is hidden there, because a private library has no editors.
  - The server applies the same rule, so nobody can edit a private library they do not own (admins still can).
  - Libraries open to the organization or public still offer Can view and Can edit.
- **Why:** requested by the user.
- **Good to know:** an editor of a library that becomes private can only view it. The saved role is kept, so they can edit again if it is opened to the organization or made public.
- **Main files:** server `lib/permissions.ts` (`allowsEditors`), `services/sharingService.ts`; client `SharingPanel.tsx`.
- **Database:** no migration.
- **Tested:** 192 server unit tests, 16 sharing database tests and 40 client tests (Share box, other project components, home screen) pass. Checked in a browser with made-up users.
- **Committed:** yes, on `share-module`.

## 2026-12-16: New library manager design

- **Branch:** `share-module`
- **What changed:**
  - The home screen is rebuilt from the reference file `iconvault-library-manager.html`: sidebar (Home, My libraries, Shared, Community and their groups), new cards, search and type filter bar, "View all" after 7 cards, "Load more" in steps of 24, and the New library box.
  - The app now says **library** instead of project on every screen. The code, the API, the web addresses and the server's messages still say project.
  - **Where a library is listed:** My libraries = you own it. Shared = someone added you, or it is open to your organization. Community = public. Your own public libraries are in both My libraries and Community.
  - **Draft / Published** is the existing draft setting (`isArchived`). New libraries start as private drafts, so they must be published before they can be shared. A Publish button replaces Share on a draft.
  - **Sharing in the new design:** a Share button on every published card, and a line on your own cards that says who can open it (for example "Shared with 2 people").
  - The header, dialogs, buttons, filters and the library page use the reference's sizes and colours.
  - "Copy to" and "Copy from" now also offer your drafts, because new libraries start as drafts.
- **Why:** requested redesign.
- **Main files:** client `pages/DashboardPage.tsx`, `lib/libraries.ts` (new), `components/projects/LibraryNav.tsx` (new), `NewLibraryDialog.tsx` (new), `ProjectCard.tsx`, `ProjectFormDialog.tsx` (edit only now), `index.css`; server `lib/validation.ts` (`isArchived` when creating), `services/projectService.ts` (`sharedCount`).
- **Removed:** `context/headerActionsContext.ts` (nothing used it any more).
- **Database:** no migration.
- **Tested:** 191 server unit tests and 15 sharing database tests pass. Client tests: no new failures; 246 still fail, 277 before. `DashboardPage.test.tsx` was rewritten for the new screen. Home, Community, a group, New library, Share, the library page, dark mode and mobile were checked in a browser with made-up users.
- **Not checked in a browser:** the admin screens, API Tokens, and real accounts.
- **Committed:** yes, on `share-module`.

## 2026-12-16: Clear organization sharing, photos for everyone

- **Branch:** `share-module`
- **What changed:**
  - General Access is now three visible choices instead of a dropdown: Only people with access, **Everyone at Syncfusion** (Can view or Can edit), and Public.
  - `MS_ORGANIZATION_NAME=Syncfusion` was added to the local `server/.env`. Other servers need the same line, otherwise the name shown is `syncfusion.com`.
  - The server asks Microsoft for colleagues' photos, so they do not have to sign in again. Photos are kept in memory only, not in the database.
  - People without a photo get their initials on a colour of their own.
- **Why:** the user asked for photos of everyone and for organization sharing like Claude artifacts.
- **Main files:** server `services/microsoftPhotos.ts` (new), `services/sharingService.ts`, `services/organizationService.ts`, `routes/sessionUserRoutes.ts`; client `SharingPanel.tsx`, `PersonAvatar.tsx`.
- **Tested:** 191 server unit tests, 15 sharing database tests and 15 client project tests pass. The new choices were checked in a browser with made-up users.
- **Not working yet:** real Microsoft photos. Microsoft refuses `MS_CLIENT_SECRET` because it holds the Secret ID, not the secret's Value (APP_ISSUES 12).
- **Committed:** yes, on `share-module`.

## 2026-12-16: Same Share box everywhere, photos and suggestions

- **Branch:** `share-module`
- **What changed:**
  - Public projects (and every other active project) use the same Share box as private ones. People who can only view see the owner, their own access and General Access, but cannot add anyone. They never receive email addresses or other people's names.
  - Suggestions appear while typing, with the person's photo (or initials) and the matching text marked. Enter picks the first one. A full email address shows the person behind it, or says they have not signed in yet.
  - Suggestions now include people you already share projects with, so personal Gmail accounts get some too.
  - Microsoft users no longer have to sign in again for their organization. It is saved on their next visit, and colleagues with the same email domain are suggested before that.
  - After a Microsoft sign-in, the app copies the person's small profile photo from Microsoft. Microsoft does not include it in the sign-in data.
- **Why:** user feedback. All 29 users had no organization yet, so suggestions were empty, and none of the 18 Microsoft users had a photo.
- **Main files:** server `services/sharingService.ts`, `services/organizationService.ts`, `middleware/requireUser.ts`, `routes/sessionUserRoutes.ts` (`PUT /api/auth/me/picture`), `routes/authRoutes.ts`; client `SharingPanel.tsx`, `ShareProjectDialog.tsx`, `components/ui/PersonAvatar.tsx`, `lib/microsoftPhoto.ts`, `context/AuthContext.tsx`.
- **Tested:** 15 sharing database tests, 187 server unit tests and 11 Share box tests pass. Checked in a browser with made-up users.
- **Not tested:** copying a real Microsoft photo. It needs the `User.Read` permission on the Microsoft app registration. Without it, initials are shown and sign-in still works.
- **Committed:** yes, on `share-module`.

## 2026-12-16: Project sharing and organizations

- **Branch:** `share-module`
- **What changed:**
  - Private projects can be shared. The Share box is on the project card and inside the project. It adds people as **Can view** or **Can edit**, lists who has access and who added them, and sets General Access (Restricted, organization, or Public).
  - Organizations are saved at sign-in: the Microsoft tenant, or the Google Workspace domain. Personal accounts have none. The member list shows only your own organization; anyone else is added by full email.
  - The dashboard has two new filters: Organization and Shared With Me.
  - New activity entries: `share` and `unshare`. They hold user ids only, no names or emails.
- **Why:** requested feature.
- **Rules:**
  - Editors can change content and add people. Only the owner or an admin can remove people, change roles, set General Access, change settings or delete.
  - **Can editors share?** Yes for now (option B). To go back to owner only (option A), set `EDITORS_CAN_SHARE_BY_DEFAULT` to `false` in `server/src/lib/permissions.ts`. Projects where the owner used the switch keep their own choice, and people already added keep their access.
  - Drafts stay closed to everyone except the owner and admins. Duplicates start private with nobody added.
  - On transfer, organization access is removed if the new owner is in a different organization.
- **Main files:**
  - Server: `lib/permissions.ts` (rules), `lib/projectVisibility.ts` (the same rule for lists and search), `models/Organization.ts`, `services/organizationService.ts`, `services/sharingService.ts`, `routes/sharingRoutes.ts`, `routes/memberRoutes.ts`, and changes in the Project and User models, sign-in, project, icon, admin and MCP code.
  - Client: `api/sharing.ts`, `components/projects/SharingPanel.tsx`, `ShareProjectDialog.tsx`, `ProjectCard.tsx`, `ProjectBadges.tsx`, `workspace/ProjectHeader.tsx`, `workspace/SettingsTab.tsx`, `pages/DashboardPage.tsx`.
  - The admin screen's "Private" total is now labelled "Not Public", because it also counts organization projects.
- **Settings:** optional `MS_ORGANIZATION_NAME` in `server/.env` sets the organization name people see. Without it, the email domain is used.
- **Database:** no migration. Existing projects keep their access. Google Workspace users must sign in once more before their organization is known; Microsoft users do not (see the entry above).
- **Tested:**
  - Server unit tests: 187 pass. New sharing database tests: 12 pass.
  - New Share box tests: 8 pass. Affected client tests have no new failures compared with the code before this change.
  - Checked in a browser with made-up users on a throwaway database: adding an editor, opening a project to the organization, and the editor's view.
  - Not tested: a real Google or Microsoft sign-in.
  - Many older tests already failed before this change (APP_ISSUES 9 to 11).
- **Committed:** yes, on `share-module`.

## 2026-12-16: App issues file created

- **Branch:** `share-module`
- **What changed:** added `APP_ISSUES.md`, a list of issues to share with the team, starting with 8. No application code was changed.
- **Why:** to record problems found in the existing app so they can be fixed or handed to the team.
- **Files:** `APP_ISSUES.md` (new), `FUTURE_WORKS.md` (link added).
- **Tested:** each issue was checked in the code or the `npm install` output. None has been reproduced in the running app.
- **Committed:** yes, on `share-module`.

## 2026-12-16: Local setup and first run

- **Branch:** `share-module`
- **What changed:** no application code. Ran `npm install` in `server/` and `client/`; `package.json` and the lock files did not change.
- **Why:** to run the app locally.
- **Files:** `.claude/launch.json` (new, ignored by git) holds the commands that start the server (port 5000) and client (port 5173).
- **Tested:** the server connected to MongoDB Atlas, the API answered 401 without a login as expected, and the landing page loaded. Signing in and the automated tests have not been tried.
- **Notes:**
  - The database name is `svg-compiler`. The user confirmed on 2026-12-16 that it is for development, so test data is fine there.
  - `npm install` reported known vulnerabilities in packages: 20 in the server (3 critical) and 16 in the client (1 critical). Not changed.

## 2026-12-16: Notes files created

- **Branch:** `share-module`
- **What changed:** added two documentation files. No application code was changed.
- **Why:** to keep changes easy to track and to remember work for later.
- **Files:**
  - `AGENT_NOTES.md` (new)
  - `FUTURE_WORKS.md` (new)
- **Tested:** nothing to test.
- **Committed:** yes, on `share-module`.

## 2026-12-16: Codebase study

- **Branch:** `share-module` (no commits of its own beyond `main`)
- **What changed:** nothing, reading only. The `cli/` folder was skipped on request.
- **Useful for the next feature:**
  - Access rules are in `server/src/lib/permissions.ts`. The same visibility rule is repeated in `projectService.ts`, `iconService.ts` (`searchIcons`) and `mcpTools.ts`, so a change to who can see a project must update all of them.
  - "Share Project" (`client/src/components/projects/ShareProjectDialog.tsx`) only copies the link of a public project. There are no invites, roles or no-login links.
- **Setup still missing:** `npm install` in `client/` and `server/`, plus `server/.env` and `client/.env`.
- **Tested:** the app and its tests have not been run yet.
