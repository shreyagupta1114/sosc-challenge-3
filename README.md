# HandoverGit

HandoverGit is a website for student clubs. Paste a public GitHub repository
link, and it reads the project's Git history to show which files depend mostly
on one person. That helps a club see where knowledge is concentrated before
members graduate or hand over a project.

> This README is a work in progress and will be completed once all features are built.

## Project structure

```
handovergit/
  client/   React + TypeScript + Vite (the website you see in the browser)
  server/   Node.js + Express + TypeScript (clones the repo and does the maths)
```

There is no database. Everything is calculated fresh for each request.

## Setup (current state: project setup)

You need Node.js 20 or newer and Git installed.

**1. Start the server**

```
cd server
npm install
npm run dev
```

The server runs at http://localhost:3001. Open http://localhost:3001/api/health
in a browser and you should see `{"status":"ok"}`.

**2. Start the client (in a second terminal)**

```
cd client
npm install
npm run dev
```

Open http://localhost:5173. The page shows "HandoverGit" and "Server: online".

**Run the server tests**

```
cd server
npm test
```
