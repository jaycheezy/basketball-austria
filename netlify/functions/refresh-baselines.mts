import { getStore } from '@netlify/blobs';
import type { Config } from '@netlify/functions';
import {
  buildBaselineBlobKey,
  refreshLeagueBaselineSnapshot,
  type LeagueBaselineSnapshot,
} from '../shared/leagueBaselines.ts';
import { EDGE_LEAGUES } from '../shared/sportradar.ts';

// Runs nightly at 02:00 UTC (03:00 CET / 04:00 CEST in Vienna), after evening games are confirmed.
export const config: Config = {
  schedule: '0 2 * * *',
};

const STORE_NAME = 'league-baselines';
const TOTAL_BUDGET_MS = 24000; // Scheduled functions have a 30s limit

export default async () => {
  const startedAt = Date.now();
  const store = getStore(STORE_NAME);
  let totalAdded = 0;

  for (const league of EDGE_LEAGUES) {
    const elapsed = Date.now() - startedAt;
    const remainingBudget = TOTAL_BUDGET_MS - elapsed;
    if (remainingBudget < 3000) break;

    const blobKey = buildBaselineBlobKey(league.websiteId, league.seasonId);

    try {
      const existing = (await store.get(blobKey, {
        type: 'json',
      })) as LeagueBaselineSnapshot | null;

      const res = await refreshLeagueBaselineSnapshot({
        league,
        websiteId: league.websiteId,
        seasonId: league.seasonId,
        existing: existing && existing.version === 1 ? existing : null,
        timeBudgetMs: Math.min(8000, remainingBudget - 1000),
        batchSize: 10,
      });

      if (res && res.changed && res.snapshot.totalShots > 0) {
        await store.setJSON(blobKey, res.snapshot);
        totalAdded += res.addedGames;
        console.log(
          `[refresh-baselines] ${league.shortName}: +${res.addedGames} games (${res.snapshot.totalShots} shots, ${res.remainingGames} remaining)`
        );
      }
    } catch (err) {
      console.error(`[refresh-baselines] Failed for ${league.shortName}:`, err);
    }
  }

  console.log(
    `[refresh-baselines] Completed in ${Date.now() - startedAt}ms (+${totalAdded} games processed)`
  );
};
