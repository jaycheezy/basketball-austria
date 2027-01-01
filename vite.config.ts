import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import {
  buildBaselineBlobKey,
  refreshLeagueBaselineSnapshot,
  type LeagueBaselineSnapshot,
} from './netlify/shared/leagueBaselines.ts';
import {
  DEFAULT_EDGE_LEAGUE,
  resolveEdgeLeague,
} from './netlify/shared/sportradar.ts';

function devLeagueBaselinePlugin(): Plugin {
  const memCache = new Map<string, LeagueBaselineSnapshot>();
  const inflight = new Map<string, Promise<LeagueBaselineSnapshot | null>>();
  const diskCacheDir = path.resolve(
    process.cwd(),
    'node_modules/.cache/ba-league-baselines'
  );
  const STALE_AFTER_MS = 6 * 60 * 60 * 1000;

  const readDiskCache = (key: string): LeagueBaselineSnapshot | null => {
    try {
      const filePath = path.join(diskCacheDir, key.replace(/\//g, '__'));
      if (!fs.existsSync(filePath)) return null;
      const parsed = JSON.parse(
        fs.readFileSync(filePath, 'utf-8')
      ) as LeagueBaselineSnapshot;
      if (parsed?.version === 1 && parsed.zones) return parsed;
    } catch {
      // Ignore dev cache read issues
    }
    return null;
  };

  const writeDiskCache = (key: string, snap: LeagueBaselineSnapshot) => {
    try {
      fs.mkdirSync(diskCacheDir, { recursive: true });
      const filePath = path.join(diskCacheDir, key.replace(/\//g, '__'));
      fs.writeFileSync(filePath, JSON.stringify(snap), 'utf-8');
    } catch {
      // Ignore dev cache write issues
    }
  };

  return {
    name: 'dev-league-baseline-api',
    configureServer(server) {
      server.middlewares.use('/api/league-baseline', async (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://localhost');
          const league =
            resolveEdgeLeague(url.searchParams.get('league')) ||
            DEFAULT_EDGE_LEAGUE;
          const websiteId =
            url.searchParams.get('wid')?.trim() || league.websiteId;
          const seasonId =
            url.searchParams.get('season')?.trim() || league.seasonId;
          const cacheKey = buildBaselineBlobKey(websiteId, seasonId);

          let existing = memCache.get(cacheKey) || readDiskCache(cacheKey);
          if (existing) memCache.set(cacheKey, existing);

          const exhaustedProvisional = Object.values(
            existing?.provisionalFixtures || {}
          ).filter((p) => p.checks >= 6).length;

          const isFresh =
            existing != null &&
            existing.totalShots > 0 &&
            Date.now() - Date.parse(existing.updatedAt || '') < STALE_AFTER_MS &&
            (existing.finishedGamesTotal === 0 ||
              existing.processedFixtureIds.length + exhaustedProvisional >=
                existing.finishedGamesTotal);

          if (isFresh && existing) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Baseline-Source', 'dev-cache');
            res.end(JSON.stringify(existing));
            return;
          }

          let pending = inflight.get(cacheKey);
          if (!pending) {
            pending = refreshLeagueBaselineSnapshot({
              league,
              websiteId,
              seasonId,
              existing,
              timeBudgetMs: 18000,
              batchSize: 12,
            })
              .then((result) => {
                if (result?.snapshot && result.snapshot.totalShots > 0) {
                  memCache.set(cacheKey, result.snapshot);
                  writeDiskCache(cacheKey, result.snapshot);
                  return result.snapshot;
                }
                return existing;
              })
              .finally(() => {
                inflight.delete(cacheKey);
              });
            inflight.set(cacheKey, pending);
          }

          const snap = await pending;
          if (!snap) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Unable to load league baseline' }));
            return;
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('X-Baseline-Source', 'dev-computed');
          res.end(JSON.stringify(snap));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Baseline error',
            })
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devLeagueBaselinePlugin()],
  server: {
    host: true,
    port: 5173,
  },
});
