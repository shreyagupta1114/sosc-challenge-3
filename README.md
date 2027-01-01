# HandoverGit

HandoverGit is a website for student clubs. Paste a public GitHub repository
link, and it reads the project's Git history to show which files depend mostly
on one person. That helps a club see where knowledge is concentrated before
members graduate or hand a project over.

## The problem

Student clubs run on code that is passed from one batch to the next. Usually
nobody knows which parts of the project only one member has ever touched. When
that member leaves, those files become hard to maintain. HandoverGit makes
that risk visible: it lists each current file with counted text changes, with
its main author, that author's share of all counted lines, and the other people
who worked on it. Files where the main author has **80% or more** are flagged
and listed first.

## Features

- Two views in one React app, selected by the URL hash with no router library:
  the landing view at `/` and the analyzer at `/#analyze`. **Check your repo**
  links go to `#analyze`, the analyzer has a **Back** link, and the browser Back
  button works. Analysis results stay in memory when going back to the landing
  view and returning to `#analyze`.
- The landing view has a top bar with **HandoverGit** and **Check your repo**, a
  large heading "Find what only one person knows, before they leave.", a short
  line below it, a large **Check your repo** button, and four cards: the
  problem, find risky files, what if they leave?, and who can learn it. Beside
  the headline is a small static preview clearly labelled **Example**, with
  made-up names and the three backup labels. The cards sit in a 2×2 grid on
  desktop and one column on mobile.
- Paste a link and click **Analyze**, or click **Try a sample repo** under the
  input to analyze `https://github.com/githubtraining/hellogitworld` straight
  away. Only links of the form `https://github.com/owner/repo` are accepted (a
  trailing `/` and/or `.git` are allowed).
- The server clones the repository's **full history** into a unique temporary
  folder, reads its file list and log, then always deletes the folder again,
  whether the analysis succeeds or fails.
- A summary: how many files are flagged out of the total, and how many flagged
  files each main author has.
- A **"What if this person leaves?"** panel, defaulting to the main author with
  the most flagged files. It leads with "Start with these 5 files" (fewer when
  there are fewer) as compact rows: file name, ownership bar with share,
  commit count, and a coloured backup label with the suggested person — red
  "No backup yet", amber "Weak backup", or green "Possible backup". The
  remaining files and the full table are in collapsed sections.
- **Copy handover plan** in the handover panel copies the selected person's
  ranked flagged files, their backup status, and the suggested person (or none)
  as plain text, then shows **Copied**.
- The full ownership table has **file, main author, share, other authors**.
  Flagged files are highlighted, get a "Flagged" badge, and are listed first.
  A **"Show only flagged files"** checkbox filters it.
- Clear messages for: invalid link, repository not found or private, repository
  too large, taking too long, no commits yet, and unexpected server errors.
- Loading state with a spinner and the message "Cloning and reading the Git
  history. This can take a minute."
- Nothing is stored: there is no database and no accounts.

## Built with

React, TypeScript, Vite (client) · Node.js, Express, TypeScript (server) ·
Vitest (tests). No database.

## Project structure

```
client/                        React + TypeScript + Vite
  src/App.tsx                  hash routing, landing view, analyzer, results
  src/routing.ts               decides the view from the URL hash
  src/api.ts                   calls POST /api/analyze, holds the result types
  src/summary.ts               percentage display and flagged-file summary
  src/handover.ts              authors, handover ranking, backup labels and reasons
  tests/app.test.tsx
  tests/summary.test.ts
  tests/handover.test.ts

server/                        Node.js + Express + TypeScript
  src/index.ts                 starts the server on port 3001
  src/app.ts                   routes: GET /api/health, POST /api/analyze, errors
  src/githubUrl.ts             link validation
  src/git.ts                   clone, file list, git log, limits, cleanup
  src/parseGitLog.ts           raw log text -> commits and file changes
  src/ownership.ts             per-file ownership, flagging and sorting
  tests/                       Vitest tests for each piece

README.md
.gitignore
```

## Setup

You need **Node.js 22.12 or newer** (Node 24 is recommended), npm, and **Git**
installed and available as `git` in your terminal. (Vitest 5, used for the
tests, requires Node 22.12+.)

> Windows PowerShell: if `git --version` says it is not recognized, run
> `$env:Path = "C:\Program Files\Git\cmd;$env:Path"` in that window first
> (adjust the path if Git is installed somewhere else).

**1. Start the server** (terminal 1):

```powershell
cd server
npm install
npm run dev
```

The API runs at http://localhost:3001. Opening http://localhost:3001/api/health
should show `{"status":"ok"}`.

**2. Start the website** (terminal 2):

```powershell
cd client
npm install
npm run dev
```

Open http://localhost:5173. The Vite dev server forwards every `/api/...`
request to the Express server on port 3001.

**3. Use it:** open http://localhost:5173 to see the landing view. Press
**Check your repo** to go to the analyzer at `http://localhost:5173/#analyze`.
Paste a public repository link, for example
`https://github.com/octocat/Hello-World`, and click **Analyze**, or press
**Try a sample repo** to analyze
`https://github.com/githubtraining/hellogitworld` straight away. Cloning takes
a few seconds depending on the repository's size. The **Back** link or the
browser Back button returns to the landing view; press **Check your repo**
again to come back to the same results.

### Tests and builds

```powershell
cd server
npm test          # link validation, git runner, log parser, ownership, API routes
npm run typecheck

cd ../client
npm test          # formatting, summary, handover ranking, backup labels and successors
npm run build     # type-checks and builds the production site
```

The server tests use a fake git runner and a fake `readRepoHistory`, so they
need neither network access nor real cloning.

### Configuration

- Server port: set the `PORT` environment variable (default `3001`).
- Limits live in `server/src/git.ts`: `CLONE_TIMEOUT_MS` (60 seconds),
  `MAX_REPO_BYTES` (100 MB), `MAX_OUTPUT_BYTES` (50 MB of log text from a
  single git command), `SIZE_CHECK_INTERVAL_MS` (250 ms).

## How ownership is calculated

1. **Validate the link** with `parseGitHubUrl`. The clone URL is then rebuilt
   from the checked `owner` and `repo`, never from the raw pasted text.
2. **Clone** with `git clone --no-checkout` so the full history is downloaded
   but no project files are written to disk. Git is started with `execFile`
   (never through a shell). `GIT_TERMINAL_PROMPT=0` and an empty
   `credential.helper=` make missing or private repositories fail immediately
   instead of waiting for a password. Git also runs with
   `-c core.quotepath=false` so non-English file names come out as real
   characters.
3. **Limits while cloning:** a 60-second timeout, and every 250 ms the
   temporary folder's size is measured. If it passes 100 MB the clone is
   stopped right away. The final size is checked once more after cloning.
4. **Empty repository check:** `git rev-parse --verify HEAD` runs before
   anything else. If there is no HEAD commit, the answer is "This repository
   has no commits yet."
5. **Files that exist now:** `git ls-tree -r --name-only -z HEAD` lists the
   files in the latest commit (works without a checkout; `-z` separates names
   with NUL characters so unusual names stay intact).
6. **History:** git runs
   `git -c credential.helper= -c core.quotepath=false -c mailmap.blob=HEAD:.mailmap log --no-renames --numstat --use-mailmap --format="@%h|%aN|%aI"`.
   `mailmap.blob=HEAD:.mailmap` applies the repository's own `.mailmap` file
   even though nothing was checked out, so different spellings of the same
   person can be merged.
7. **Parse the log** into commits: hash, author, date, and one entry per file
   with `added`, `deleted` and a `binary` flag. Commits by bot accounts (author
   names ending in `[bot]`, such as `dependabot[bot]`) are skipped completely.
8. **Count lines per author per file.** For every file that exists now:
   - skip **binary** changes (git prints `-` instead of line counts),
   - skip files that are **not in the current file list** (deleted files and
     old paths),
   - skip **lock files** (see below),
   - skip changes with `added + deleted = 0`.
   Each remaining change adds `added + deleted` to that author's total for
   that file, summed over all their commits in the history. At the same time,
   the tool counts how many commits changed the file (all authors together),
   using only the same counted changes. A file counts at most once per commit.
9. **Share and flag.** For each file with at least one counted line:
   - `share = author's lines / all counted lines for the file`,
   - the **main author** is the author with the most lines; if two tie, the
     alphabetically first name wins,
   - the file is **flagged** when the exact share is 0.8 or more. This is
     checked with whole numbers (`main lines × 5 >= total lines × 4`), so
     nothing is rounded first: 79.9% is not flagged, 80% is,
   - **other authors** are everyone else, each with their own share.
10. **Sort:** flagged files first, then higher main share first, then file path
    A–Z. The browser keeps this order.
11. **Temporary folder cleanup:** the `finally` block deletes the temporary
    folder after success and after every kind of failure.

**Lock files ignored** (in any folder, any letter case): `package-lock.json`,
`npm-shrinkwrap.json`, `yarn.lock`, `pnpm-lock.yaml`, `Gemfile.lock`,
`Cargo.lock`, `composer.lock`, `poetry.lock`, `Pipfile.lock`, `go.sum`.

**Displayed percentages are truncated, never rounded up.** A share of 0.799
shows as `79.9%`; 0.7999 also shows as `79.9%`, never `80.0%`. Only the
server's exact flag decides whether a row is flagged and highlighted.

**The "What if this person leaves?" list.** The dropdown lists every main
author in the results A–Z and defaults to the person with the most flagged
files (ties keep the summary's A–Z order). Choosing someone shows only the
flagged files where that person is the main author (if they have none, the
page says so). Those files are ranked by `commitCount`, highest first, because
often-changed files are usually the most urgent to hand over. Files with the
same commit count keep the server's order (higher share first, then path A–Z).

The first five files (or all of them, if fewer) lead the panel under
`Start with these 5 files` (or `Start with these 3 files`; for one file,
`Start with this file`). Each compact row shows the file name, an ownership
bar with the truncated percentage, the commit count, and a backup label with
the suggested person. The remaining files are in a collapsed
`Show remaining N files` section, and the full table is in a collapsed
`Show full table` section. The main table is not re-sorted and still keeps the
server's order.

**Copy handover plan.** The button at the top of the handover list copies all
of that person's flagged files (not only the first five), in the same handover
order, as plain text. Each file includes its backup status and suggested
person, or `none` when there is no successor. After a successful copy the
button shows `Copied` for a couple of seconds; if the browser blocks clipboard
access it shows `Could not copy`.

**Backup labels and suggested successors.** Every row either suggests a person
who could learn the file or says there is no backup yet:

- **From the same file first.** The pick is the other author with the most
  changed lines in the file. Other authors are already ordered by changed lines
  (ties A–Z), so this is simply the first one.
- **Otherwise, from the same folder (not subfolders).** If nobody else changed
  the file, the tool adds up each author's counted changed lines across the
  counted files directly in that folder and picks the author with the most
  lines, other than the leaving main author. Ties go A–Z. Files in subfolders
  and other folders do not count; for a file in the repository root, only other
  root files count.
- **Otherwise, no guess.** If nobody else changed a counted file in that folder
  either, no successor is suggested.

The backup label shows how strong the pick is:

- **Red `No backup yet`:** there is no successor.
- **Amber `Weak backup`:** the successor comes from the same-folder fallback,
  or from the file itself with fewer than 10 counted changed lines.
- **Green `Possible backup`:** the successor comes from the file itself with 10
  or more counted changed lines.

The leaving main author is never suggested as their own successor. Hovering
over the backup label shows the one-line reason saying whether the pick came
from this file or its folder and how many counted lines that person changed;
when there is no successor, it gives the "Ask <current author> to walk a
teammate through it." note.

### Worked example

History for `src/app.ts`: Ada added 6 and deleted 1 lines, then added 4 and
deleted 1; Grace added 2 and deleted 0. Ada has 12 lines, Grace has 2, total
14. Ada's share is 12 / 14 ≈ 0.857, and `12 × 5 = 60 ≥ 14 × 4 = 56`, so the
file is flagged with Ada as main author and Grace (0.143) as the other author.
A file changed only by one person has a share of 1 (100%) and is flagged.

## API

`POST /api/analyze` with body `{ "url": "https://github.com/owner/repo" }`.

Success (`200`): `{ "files": [ { "path", "mainAuthor", "share", "flagged", "commitCount", "otherAuthors": [{ "author", "share" }], "successor": { "author", "source": "file" | "folder", "changedLines" } | null } ] }`

`successor` is `null` when no successor is suggested (shown as `No backup yet`
in the page). `source` is `"file"` when the suggestion comes from the file
itself, and `"folder"` when it comes from the same-folder fallback.

Errors always have the shape `{ "message": "..." }`:

| Status | Meaning |
| --- | --- |
| 400 | Invalid link, missing `url`, or request body is not valid JSON |
| 404 | Repository not found (or private) |
| 413 | Repository too large, or too much history output |
| 422 | Repository has no commits yet |
| 504 | Cloning or reading the history timed out |
| 500 | Anything else (generic message; details are logged on the server only) |

`GET /api/health` returns `{ "status": "ok" }`.

## Limitations

- **Public GitHub repositories only**, and only the **default branch**.
  Private repositories are reported as "not found".
- **Lines changed is a rough measure of knowledge.** An 80% share comes from
  added + deleted line counts; it does not prove that one person understands
  the file, and a big reformat or generated edit counts fully.
- **Commit count is a rough measure of activity too.** `commitCount` counts
  non-bot commits that made at least one counted text change to the file.
  Binary-only changes, lock files, mode-only changes (0 lines added and 0
  deleted), and commits that only touch other files do not add to it. A file
  touched often is ranked higher in the handover list, but that does not prove
  it is harder to hand over.
- **Very small files can show 100% ownership.** A file where one person made
  the only one or two line changes gets a 100% share and is flagged. Treat
  flagged files with very few counted lines with judgment.
- **Backup labels are only a hint.** Suggested successors come from counted
  changed lines in current files, not from who is still active, willing, or
  knows the code outside Git. The folder fallback checks only the same folder
  directly (not subfolders; root files only check other root files), ties go
  A–Z, and the leaving main author is never suggested. `No backup yet` means
  nobody else has counted changes in that file or its folder; it does not mean
  the file is unimportant. `Weak backup` and `Possible backup` only reflect
  whether the pick came from the folder or the file and how many counted lines
  that person changed.
- **One person using two names or emails may be counted twice.** If a
  repository has a `.mailmap` file that maps those identities together, it is
  applied; otherwise they appear as separate authors. The reverse also
  happens: a shared or role account (for example one club laptop) is treated
  as one person.
- **Renames are not followed** (`--no-renames`). A renamed file counts as if
  the whole new path was added by whoever renamed it, and history from the old
  path is not credited.
- **Binary files are ignored**, and deleted files and old paths never appear
  because only files existing in the latest commit are shown. Merge commits
  that git shows no file changes for contribute nothing.
- **Only the listed lock files are ignored.** Other generated files (build
  output, minified bundles, snapshots) still count if they are committed.
- **Bots are skipped only by name.** Authors whose name ends in `[bot]` are
  ignored; other automation accounts are not detected.
- **Size and time limits:** cloning is stopped past 100 MB, each git command
  times out after 60 seconds, and a single git command may return at most
  50 MB of text. Larger or slower repositories get a clear error instead of a
  result.
- **Every analysis does real work:** the repository is cloned fresh, so a run
  takes a few seconds and temporarily uses bandwidth and disk space on the
  server. Nothing is cached; a public repository can change between runs.
- **Displayed percentages are truncated** to one decimal place, so a flagged
  file at 80.001% shows as `80.0%` and an unflagged one at 79.99% shows as
  `79.9%`.
- **No accounts, saved results, previous-run history, exports or branch
  selection.** The tool only shows the table for the link you just analyzed.

## Existing tools

HandoverGit is a small learning project, not the first tool to look at
ownership in Git history. Two established options:

- **[CodeScene](https://codescene.com)** — a commercial behavioral code
  analysis platform. Its
  [knowledge distribution](https://codescene.io/docs/guides/social/knowledge-distribution.html)
  features use the history of each file to build knowledge maps, flag
  "knowledge islands" (code written mostly by one developer) and point out
  key-person risks such as knowledge islands in complex hotspots. It also
  analyses hotspots, code health and team-level coordination, so it does much
  more than HandoverGit.
- **[git-truck](https://github.com/git-truck/git-truck)** (docs:
  <https://git-truck.github.io/git-truck/docs>) — a free, open-source tool that
  runs locally on your own machine (`npx git-truck` inside a repository). It
  opens an interactive visualization of the repository where files can be
  sized (for example by file size or number of commits) and coloured (for
  example by line changes or top author), so you can explore structure,
  activity and authorship over time.

HandoverGit's narrower aim: a simple web app for student clubs where anyone
can paste a public repository link and immediately get one plain, sorted table
of files that depend mostly on one person, with no account or database.
