import { getStore } from '@netlify/blobs';
import type { Config } from '@netlify/functions';
import {
  buildBaselineBlobKey,
  refreshLeagueBaselineSnapshot,
  type LeagueBaselineSnapshot,
} from '../shared/leagueBaselines.ts';
import {
  SEARCH_DIRECTORY_BLOB_KEY,
  SEARCH_DIRECTORY_VERSION,
  refreshSearchDirectorySnapshot,
  type SearchDirectorySnapshot,
} from '../shared/searchDirectory.ts';
import { EDGE_LEAGUES } from '../shared/sportradar.ts';
import {
  refreshYouTubeHighlightsSnapshot,
  type YouTubeHighlightsSnapshot,
} from '../shared/youtubeHighlights.ts';

// Runs nightly at 02:00 UTC (03:00 CET / 04:00 CEST in Vienna), after evening games are confirmed.
export const config: Config = {
  schedule: '0 2 * * *',
};

const STORE_NAME = 'league-baselines';
const SEARCH_STORE_NAME = 'search-directory';
const TOTAL_BUDGET_MS = 24000; // Scheduled functions have a 30s limit
const SEARCH_RESERVE_MS = 7000;

export default async () => {
  const startedAt = Date.now();
  const store = getStore(STORE_NAME);
  let totalAdded = 0;

  for (const league of EDGE_LEAGUES) {
    const elapsed = Date.now() - startedAt;
    const remainingBudget = TOTAL_BUDGET_MS - SEARCH_RESERVE_MS - elapsed;
    if (remainingBudget < 3000) break;

    const blobKey = buildBaselineBlobKey(league.websiteId, league.seasonId);

    try {
      let existing = (await store.get(blobKey, {
        type: 'json',
      })) as LeagueBaselineSnapshot | null;
      if (existing && existing.version !== 1) existing = null;

      // If current.json knows the resolved seasonId, check the season-keyed blob too
      // so client-driven progress and cron progress always share the latest snapshot.
      if (!league.seasonId && existing?.seasonId) {
        const seasonKey = buildBaselineBlobKey(league.websiteId, existing.seasonId);
        if (seasonKey !== blobKey) {
          const seasonSnap = (await store.get(seasonKey, {
            type: 'json',
          })) as LeagueBaselineSnapshot | null;
          const curProg =
            (existing.processedFixtureIds?.length ?? 0) +
            (existing.teamBoxProcessedIds?.length ?? 0);
          const seaProg =
            (seasonSnap?.processedFixtureIds?.length ?? 0) +
            (seasonSnap?.teamBoxProcessedIds?.length ?? 0);
          if (
            seasonSnap &&
            seasonSnap.version === 1 &&
            seasonSnap.seasonId === existing.seasonId &&
            seaProg > curProg
          ) {
            existing = seasonSnap;
          }
        }
      }

      const res = await refreshLeagueBaselineSnapshot({
        league,
        websiteId: league.websiteId,
        seasonId: league.seasonId,
        existing,
        timeBudgetMs: Math.min(8000, remainingBudget - 1000),
        batchSize: 10,
      });

      if (
        res &&
        res.changed &&
        (res.snapshot.totalShots > 0 ||
          (res.snapshot.teamBoxGamesCount ?? 0) > 0)
      ) {
        const writeKeys = new Set<string>([blobKey]);
        if (res.snapshot.seasonId) {
          writeKeys.add(
            buildBaselineBlobKey(league.websiteId, res.snapshot.seasonId)
          );
        }
        await Promise.all(
          Array.from(writeKeys).map((k) => store.setJSON(k, res.snapshot))
        );
        totalAdded += res.addedGames + res.addedBoxGames;
        console.log(
          `[refresh-baselines] ${league.shortName}: +${res.addedGames} shot games (${res.snapshot.totalShots} shots, ${res.remainingGames} rem), +${res.addedBoxGames} box games (${res.snapshot.teamBoxGamesCount ?? 0} total, ${res.remainingBoxGames} rem)`
        );
      }
    } catch (err) {
      console.error(`[refresh-baselines] Failed for ${league.shortName}:`, err);
    }
  }

  // Also refresh the cross-league search directory blob using remaining scheduled budget
  const remainingForSearch = TOTAL_BUDGET_MS - (Date.now() - startedAt);
  if (remainingForSearch >= 3500) {
    try {
      const searchStore = getStore(SEARCH_STORE_NAME);
      const rawDir = (await searchStore.get(SEARCH_DIRECTORY_BLOB_KEY, {
        type: 'json',
      })) as SearchDirectorySnapshot | null;
      const existingDir =
        rawDir && rawDir.version === SEARCH_DIRECTORY_VERSION ? rawDir : null;
      const dirRes = await refreshSearchDirectorySnapshot({
        existing: existingDir,
        timeBudgetMs: Math.min(8000, remainingForSearch - 500),
        concurrency: 5,
      });
      if (dirRes.refreshedCount > 0) {
        await searchStore.setJSON(SEARCH_DIRECTORY_BLOB_KEY, dirRes.snapshot);
        console.log(
          `[refresh-baselines] search-directory: ${dirRes.snapshot.leaguesLoaded.length}/${dirRes.snapshot.leaguesTotal} leagues (${dirRes.snapshot.teams.length} teams, ${dirRes.snapshot.players.length} players, ${dirRes.snapshot.games.length} games)`
        );
      }
    } catch (err) {
      console.error('[refresh-baselines] Failed to refresh search directory:', err);
    }
  }

  // Top up YouTube highlights archive while within the scheduled budget
  const remainingForYt = TOTAL_BUDGET_MS - (Date.now() - startedAt);
  if (remainingForYt >= 3000) {
    try {
      const ytStore = getStore('youtube-highlights');
      const ytKey = 'v1/basketball-austria-tv.json';
      const existingYt = (await ytStore.get(ytKey, {
        type: 'json',
      })) as YouTubeHighlightsSnapshot | null;
      const ytRes = await refreshYouTubeHighlightsSnapshot({
        existing:
          existingYt && existingYt.version === 1 && Array.isArray(existingYt.videos)
            ? existingYt
            : null,
        timeoutMs: Math.min(3500, remainingForYt - 500),
      });
      if (ytRes && ytRes.snapshot.videos.length > 0 && ytRes.changed) {
        await ytStore.setJSON(ytKey, ytRes.snapshot);
        console.log(
          `[refresh-baselines] youtube-highlights: +${ytRes.addedCount} new (${ytRes.snapshot.videos.length} archived)`
        );
      }
    } catch (err) {
      console.error('[refresh-baselines] Failed to refresh YouTube highlights:', err);
    }
  }

  console.log(
    `[refresh-baselines] Completed in ${Date.now() - startedAt}ms (+${totalAdded} games processed)`
  );
};
