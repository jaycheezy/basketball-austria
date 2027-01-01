# Basketball Austria Mobile Box Score

An ESPN-inspired mobile-first frontend for Basketball Austria (`win2day BSL`, `Damen Superliga`, `Zweite Liga`, `Cup`, and youth leagues), powered directly by Sportradar Connect's JSON feed.

## Features

- **Scoreboard & Top Game Strip**: Live/final/upcoming games with team records, quarter strip, and horizontal game switcher.
- **Box Score**: Compact ESPN-style view (`MIN`, `PTS`, `FG`, `3PT`, `REB`, `AST`, `TO`, `PF`) plus `All Stats` toggle, sortable columns, live on-court indicators, and tap-for-player split sheets.
- **Gamecast & Flow**: Quarter linescore, interactive lead-differential **Game Flow** chart, expandable Top Performer shot charts, and Team Comparison bars.
- **Shot Maps & Heatmaps**: `Dots | Zones | Hex | Heat` modes with `Scoring | FG%` toggles, FIBA half-court zones, interactive shot/hex inspection, and full-season player shot heatzones.
- **Team Hubs, Player Profiles & League Leaders**: Team rosters/schedules, player game logs & season splits, league standings, and sortable league leaderboards.
- **URL Loader**: Paste any `basketballaustria.at/...?~w=...` game, team, or player link directly into the app.

## Local Development

```bash
npm install
npm run dev
```

## Deploy to Netlify

This project is pre-configured with [`netlify.toml`](./netlify.toml) (`npm run build` → `dist/`, SPA routing, and cache/security headers).

### Option 1: Netlify CLI (fast, from this folder)

```bash
npm run build
netlify deploy --prod
```

*(First time in this folder, Netlify CLI will prompt you to create a new site or link an existing one.)*

### Option 2: Git Continuous Deployment

1. Push this repository to GitHub or GitLab.
2. In Netlify, choose **Add new project → Import an existing project** and select the repo.
3. Netlify reads `netlify.toml` automatically (`npm run build`, publish `dist`).

### Option 3: Drag & Drop

Run `npm run build` and drop the generated `dist/` folder onto [app.netlify.com/drop](https://app.netlify.com/drop).
