# HandoverGit

HandoverGit reads a public GitHub repository's history and shows which current files depend mostly on one person.

## The problem
Student clubs pass projects from one batch to the next. Often nobody knows which files only one member has touched, so handover is hard when that member leaves.

## How it works
1. Paste a public GitHub link, or press **Try a sample repo**.
2. It clones the full history into a temporary folder and counts added and deleted lines per author in current files. The folder is then deleted.
3. It flags files where the main author has 80% or more of counted lines. For each flagged file, it suggests who could learn it.

## Features
- Two pages: landing and analyzer at `#analyze`, with a **Back** link. Results stay when you go back and return.
- Collapsed full table: file, main author, share, other authors. Flagged files come first; a checkbox shows only them.
- **What if this person leaves?** picks the author with the most flagged files and shows up to 5 key rows with bar, %, commits, backup label, and suggested person. The rest and full table are collapsed.
- **Copy handover plan** copies all flagged files for the selected person as plain text, with status and suggested person, then shows **Copied**.
- **Try a sample repo** analyzes `githubtraining/hellogitworld`. Loading and errors are clear. No database or accounts.

## Backup labels
| Label | Colour | Meaning |
| --- | --- | --- |
| No backup yet | Red | No one else has counted changes in this file or directly in its folder. |
| Weak backup | Amber | Suggested person is from the same folder, or from this file with fewer than 10 counted lines. |
| Possible backup | Green | Suggested person is from this file with 10 or more counted lines. |

## Run it
You need Node.js 22.12 or newer, npm, and Git on your PATH. Clone the repo with `git clone <repo-url>` and enter it with `cd sosc-challenge-3`.

```bash
# Terminal 1 (server)
cd server && npm install && npm run dev

# Terminal 2 (client)
cd client && npm install && npm run dev
```

Open http://localhost:5173. The API runs on port 3001.

For production, run `npm install && npm run build` at the repo root, then `npm start` and open http://localhost:3001. The same Express server serves the built site and `/api`. The included `render.yaml` deploys this single Node web service on Render.

## Run tests
From the repo root, run `cd server && npm test && npm run typecheck`, then `cd ../client && npm test && npm run build`. Server tests use fake Git calls and need no network.

## How ownership % is calculated
For `src/app.ts`, Ada added 6 and deleted 1 line, then added 4 and deleted 1 (12 changed lines total). Grace added 2 lines. Total = 14, so Ada's share is 12/14 = 85.7%. That is 80% or more, so the file is flagged. Percentages are cut off after one decimal, never rounded up, so 79.9% never shows as 80.0%.

## Limitations
- Public GitHub repos only, default branch only. Private repos show as not found.
- Line counts are rough. Reformatting and generated edits count, and tiny files can show 100%. Binary files, deleted files, and common lock files are ignored.
- One person using two names or emails may count twice unless `.mailmap` joins them. A shared account counts as one person.
- Backup labels are hints from history, not who is free or willing. Folder suggestions check only the same folder, not subfolders. The leaving person is never picked.
- Limits: 100 MB clone, 60 seconds per Git command, and 50 MB of Git output per command. Renames are not followed.

## Similar tools
HandoverGit is a simpler take for student clubs, not a new idea.

- [CodeScene](https://codescene.com) is a commercial platform with knowledge maps, key-person risk, and much more.
- [git-truck](https://github.com/git-truck/git-truck) is a free, open-source tool that runs locally and shows interactive charts of repository size, activity, and authors.
