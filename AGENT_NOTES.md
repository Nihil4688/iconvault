# Agent Notes

A running log of what the AI agent changes in this codebase. Newest entry first.

Each entry says what changed, why, which files, and what was tested. Ideas and bugs for later go in [FUTURE_WORKS.md](FUTURE_WORKS.md). Never put passwords, tokens or `.env` values in this file.

---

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
