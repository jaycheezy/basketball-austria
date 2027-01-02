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
import {
  refreshYouTubeHighlightsSnapshot,
  type YouTubeHighlightsSnapshot,
} from './netlify/shared/youtubeHighlights.ts';
import { fetchAllowlistedImage } from './netlify/shared/imageProxy.ts';
import {
  SEARCH_DIRECTORY_VERSION,
  refreshSearchDirectorySnapshot,
  type SearchDirectorySnapshot,
} from './netlify/shared/searchDirectory.ts';
import {
  fetchGameDaySnapshotServer,
  type GameDaySnapshot,
} from './netlify/shared/gameDay.ts';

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
          const currentKey = buildBaselineBlobKey(websiteId, undefined);

          const isValidSnap = (
            snap: LeagueBaselineSnapshot | null
          ): snap is LeagueBaselineSnapshot => {
            if (!snap || snap.version !== 1 || !snap.zones) return false;
            if (snap.websiteId !== websiteId) return false;
            if (seasonId && snap.seasonId && snap.seasonId !== seasonId) {
              return false;
            }
            return true;
          };
          const snapProgress = (snap: LeagueBaselineSnapshot) =>
            (snap.processedFixtureIds?.length ?? 0) +
            (snap.teamBoxProcessedIds?.length ?? 0);

          let existing = memCache.get(cacheKey) || readDiskCache(cacheKey);
          if (!isValidSnap(existing)) existing = null;
          if (seasonId && cacheKey !== currentKey) {
            const cur = memCache.get(currentKey) || readDiskCache(currentKey);
            if (
              isValidSnap(cur) &&
              (!existing || snapProgress(cur) > snapProgress(existing))
            ) {
              existing = cur;
            }
          }
          if (existing) memCache.set(cacheKey, existing);

          const exhaustedProvisional = Object.values(
            existing?.provisionalFixtures || {}
          ).filter((p) => p.checks >= 6).length;
          const exhaustedBoxProvisional = Object.values(
            existing?.teamBoxProvisionalFixtures || {}
          ).filter((p) => p.checks >= 6).length;

          const isFresh =
            existing != null &&
            (existing.totalShots > 0 || (existing.teamBoxGamesCount ?? 0) > 0) &&
            Date.now() - Date.parse(existing.updatedAt || '') < STALE_AFTER_MS &&
            (existing.finishedGamesTotal === 0 ||
              (existing.processedFixtureIds.length + exhaustedProvisional >=
                existing.finishedGamesTotal &&
                (existing.teamBoxProcessedIds?.length ?? 0) +
                  exhaustedBoxProvisional >=
                  existing.finishedGamesTotal));

          if (isFresh && existing) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Baseline-Source', 'dev-cache');
            res.end(JSON.stringify(existing));
            return;
          }

          let pending = inflight.get(cacheKey) || (!seasonId ? undefined : inflight.get(currentKey));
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
                if (
                  result?.snapshot &&
                  (result.snapshot.totalShots > 0 ||
                    (result.snapshot.teamBoxGamesCount ?? 0) > 0)
                ) {
                  const writeKeys = new Set<string>([cacheKey]);
                  if (result.snapshot.seasonId) {
                    writeKeys.add(
                      buildBaselineBlobKey(websiteId, result.snapshot.seasonId)
                    );
                  }
                  if (!league.seasonId) {
                    const cur = memCache.get(currentKey) || readDiskCache(currentKey);
                    if (!cur || !cur.seasonId || cur.seasonId === result.snapshot.seasonId) {
                      writeKeys.add(currentKey);
                    }
                  }
                  for (const k of writeKeys) {
                    memCache.set(k, result.snapshot);
                    writeDiskCache(k, result.snapshot);
                  }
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

      server.middlewares.use('/api/img-proxy', async (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://localhost');
          const target = url.searchParams.get('url')?.trim() || '';
          if (!target) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end('Missing url parameter');
            return;
          }
          const result = await fetchAllowlistedImage(target);
          if (!result.ok) {
            res.statusCode = result.status;
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.end(result.message);
            return;
          }
          res.statusCode = 200;
          res.setHeader('Content-Type', result.contentType);
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.end(Buffer.from(result.bytes));
        } catch {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          res.end('Image proxy error');
        }
      });

      let searchMemCache: SearchDirectorySnapshot | null = null;
      let searchInflight: Promise<SearchDirectorySnapshot | null> | null = null;
      const searchDiskPath = path.resolve(
        process.cwd(),
        'node_modules/.cache/ba-search-index/directory-v1.json'
      );

      const readSearchDisk = (): SearchDirectorySnapshot | null => {
        try {
          if (!fs.existsSync(searchDiskPath)) return null;
          const parsed = JSON.parse(
            fs.readFileSync(searchDiskPath, 'utf-8')
          ) as SearchDirectorySnapshot;
          if (
            parsed?.version === SEARCH_DIRECTORY_VERSION &&
            Array.isArray(parsed.teams) &&
            Array.isArray(parsed.players) &&
            Array.isArray(parsed.games)
          ) {
            return parsed;
          }
        } catch {
          // Ignore dev cache read issues
        }
        return null;
      };

      const writeSearchDisk = (snap: SearchDirectorySnapshot) => {
        try {
          fs.mkdirSync(path.dirname(searchDiskPath), { recursive: true });
          fs.writeFileSync(searchDiskPath, JSON.stringify(snap), 'utf-8');
        } catch {
          // Ignore dev cache write issues
        }
      };

      server.middlewares.use('/api/search-index', async (_req, res) => {
        try {
          const existing = searchMemCache || readSearchDisk();
          if (existing) searchMemCache = existing;

          const isFresh =
            existing != null &&
            (existing.teams.length > 0 || existing.players.length > 0) &&
            existing.leaguesLoaded.length >= existing.leaguesTotal &&
            Date.now() - Date.parse(existing.updatedAt || '') < STALE_AFTER_MS;

          if (isFresh && existing) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Search-Index-Source', 'dev-cache');
            res.end(JSON.stringify(existing));
            return;
          }

          if (!searchInflight) {
            searchInflight = refreshSearchDirectorySnapshot({
              existing,
              timeBudgetMs: 18000,
              concurrency: 5,
            })
              .then(({ snapshot }) => {
                if (snapshot.teams.length > 0 || snapshot.players.length > 0) {
                  searchMemCache = snapshot;
                  writeSearchDisk(snapshot);
                  return snapshot;
                }
                return existing;
              })
              .finally(() => {
                searchInflight = null;
              });
          }

          const snap = await searchInflight;
          if (!snap) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Unable to build search directory' }));
            return;
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('X-Search-Index-Source', 'dev-computed');
          res.end(JSON.stringify(snap));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Search index error',
            })
          );
        }
      });

      let gameDayCache: { snap: GameDaySnapshot; cachedAt: number } | null = null;
      let gameDayInflight: Promise<GameDaySnapshot> | null = null;

      server.middlewares.use('/api/gameday', async (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://localhost');
          const forceFresh = url.searchParams.get('fresh') === '1';
          const ttlMs =
            gameDayCache && gameDayCache.snap.liveCount > 0 ? 15000 : 60000;

          if (
            !forceFresh &&
            gameDayCache &&
            Date.now() - gameDayCache.cachedAt < ttlMs
          ) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-GameDay-Source', 'dev-cache');
            res.end(JSON.stringify(gameDayCache.snap));
            return;
          }

          if (!gameDayInflight) {
            gameDayInflight = fetchGameDaySnapshotServer({
              concurrency: 6,
              perRequestTimeoutMs: 4000,
            })
              .then((snap) => {
                if (snap.leaguesLoaded > 0) {
                  gameDayCache = { snap, cachedAt: Date.now() };
                }
                return snap;
              })
              .finally(() => {
                gameDayInflight = null;
              });
          }

          const snap = await gameDayInflight;
          if (snap.leaguesLoaded === 0) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Unable to load Game Day fixtures' }));
            return;
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('X-GameDay-Source', 'dev-computed');
          res.end(JSON.stringify(snap));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Game Day error',
            })
          );
        }
      });
    },
  };
}

function devYouTubeHighlightsPlugin(): Plugin {
  let memCache: YouTubeHighlightsSnapshot | null = null;
  let inflight: Promise<YouTubeHighlightsSnapshot | null> | null = null;
  const cacheFile = path.resolve(
    process.cwd(),
    'node_modules/.cache/ba-youtube-highlights/basketball-austria-tv.json'
  );
  const STALE_AFTER_MS = 30 * 60 * 1000;

  const readDisk = (): YouTubeHighlightsSnapshot | null => {
    try {
      if (!fs.existsSync(cacheFile)) return null;
      const parsed = JSON.parse(
        fs.readFileSync(cacheFile, 'utf-8')
      ) as YouTubeHighlightsSnapshot;
      if (parsed?.version === 1 && Array.isArray(parsed.videos)) return parsed;
    } catch {
      // Ignore dev cache read issues
    }
    return null;
  };

  const writeDisk = (snap: YouTubeHighlightsSnapshot) => {
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(snap), 'utf-8');
    } catch {
      // Ignore dev cache write issues
    }
  };

  return {
    name: 'dev-youtube-highlights-api',
    configureServer(server) {
      server.middlewares.use('/api/youtube-highlights', async (_req, res) => {
        try {
          const existing = memCache || readDisk();
          if (existing) memCache = existing;

          const isFresh =
            existing != null &&
            existing.videos.length > 0 &&
            Date.now() - Date.parse(existing.updatedAt || '') < STALE_AFTER_MS;

          if (isFresh && existing) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('X-Highlights-Source', 'dev-cache');
            res.end(JSON.stringify(existing));
            return;
          }

          if (!inflight) {
            inflight = refreshYouTubeHighlightsSnapshot({ existing })
              .then((result) => {
                if (result?.snapshot && result.snapshot.videos.length > 0) {
                  memCache = result.snapshot;
                  writeDisk(result.snapshot);
                  return result.snapshot;
                }
                return existing;
              })
              .finally(() => {
                inflight = null;
              });
          }

          const snap = await inflight;
          if (!snap) {
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: 'Unable to load YouTube highlights' }));
            return;
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('X-Highlights-Source', 'dev-computed');
          res.end(JSON.stringify(snap));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'Highlights error',
            })
          );
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devLeagueBaselinePlugin(), devYouTubeHighlightsPlugin()],
  server: {
    host: true,
    port: 5173,
  },
});
