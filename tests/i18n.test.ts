import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPlayerMetaParts,
  formatStatCategoryLabel,
} from '../src/api.ts';
import {
  formatLiveClockBadge,
  formatMatchdayChipLabel,
} from '../src/gameDay.ts';
import {
  detectInitialLanguage,
  formatLeagueGroupLabel,
  getDateLocale,
  getSportradarLocale,
  localizeShotTypeLabel,
  localizeZoneLabel,
  normalizeLanguageCode,
  setAppLanguageGlobal,
} from '../src/i18n.tsx';
import { highlightKindBadge } from '../src/youtubeHighlights.ts';

test('normalizes language codes and detects initial language with URL > storage > browser priority', () => {
  assert.equal(normalizeLanguageCode('de-AT'), 'de');
  assert.equal(normalizeLanguageCode('de_CH'), 'de');
  assert.equal(normalizeLanguageCode('DE'), 'de');
  assert.equal(normalizeLanguageCode('en-GB'), 'en');
  assert.equal(normalizeLanguageCode('fr-FR'), null);
  assert.equal(normalizeLanguageCode(''), null);

  // Browser auto-detection: German Austrian locale picks DE
  assert.equal(
    detectInitialLanguage({
      search: '',
      stored: null,
      navigatorLanguages: ['de-AT', 'en-US'],
      navigatorLanguage: 'de-AT',
    }),
    'de'
  );

  // Non-German primary browser language defaults to EN
  assert.equal(
    detectInitialLanguage({
      search: '',
      stored: null,
      navigatorLanguages: ['en-US', 'de-AT'],
      navigatorLanguage: 'en-US',
    }),
    'en'
  );

  assert.equal(
    detectInitialLanguage({
      search: '',
      stored: null,
      navigatorLanguages: ['fr-FR'],
      navigatorLanguage: 'fr-FR',
    }),
    'en'
  );

  // Saved storage overrides browser preference
  assert.equal(
    detectInitialLanguage({
      search: '',
      stored: 'en',
      navigatorLanguages: ['de-AT'],
      navigatorLanguage: 'de-AT',
    }),
    'en'
  );

  // URL ?lang= overrides both storage and browser
  assert.equal(
    detectInitialLanguage({
      search: '?lang=de',
      stored: 'en',
      navigatorLanguages: ['en-US'],
      navigatorLanguage: 'en-US',
    }),
    'de'
  );
});

test('maps active language to Sportradar locale, Austrian date locale, and localized labels', () => {
  assert.equal(getSportradarLocale('de'), 'de-AT');
  assert.equal(getSportradarLocale('en'), 'en-US');
  assert.equal(getDateLocale('de'), 'de-AT');
  assert.equal(getDateLocale('en'), 'en-US');

  assert.equal(formatLeagueGroupLabel('Pro & Cup', 'de'), 'Profi & Cup');
  assert.equal(formatLeagueGroupLabel('Youth (Nachwuchs)', 'de'), 'Nachwuchs');
  assert.equal(formatLeagueGroupLabel('Pro & Cup', 'en'), 'Pro & Cup');

  assert.equal(localizeShotTypeLabel('layup', 'Layup', 'de'), 'Korbleger');
  assert.equal(localizeShotTypeLabel('jumpshot', 'Jump Shot', 'de'), 'Sprungwurf');
  assert.equal(localizeShotTypeLabel('layup', 'Layup', 'en'), 'Layup');

  assert.equal(localizeZoneLabel('rim', 'Restricted Area', 'de'), 'Direkt am Korb');
  assert.equal(localizeZoneLabel('three_corner_l', 'Left Corner 3', 'de'), 'Dreier Ecke Links');
  assert.equal(localizeZoneLabel('rim', 'Restricted Area', 'en'), 'Restricted Area');

  // Matchday & live clock labels in DE vs EN
  assert.equal(formatMatchdayChipLabel('2027-01-02', '2027-01-02', 'de').shortLabel, 'Heute');
  assert.equal(formatMatchdayChipLabel('2027-01-01', '2027-01-02', 'de').shortLabel, 'Gestern');
  assert.equal(formatMatchdayChipLabel('2027-01-03', '2027-01-02', 'de').shortLabel, 'Morgen');
  assert.equal(formatMatchdayChipLabel('2027-01-02', '2027-01-02', 'en').shortLabel, 'Today');

  assert.equal(
    formatLiveClockBadge({ periodId: 2, periodLabel: 'HT', isHalftime: true, isCloseGame: false }, 'de'),
    'HZ'
  );
  assert.equal(
    formatLiveClockBadge({ periodId: 0, periodLabel: 'Warm-up', isCloseGame: false }, 'de'),
    'Aufwärmen'
  );
  assert.equal(
    formatLiveClockBadge({ periodId: 1, periodLabel: 'End Q1', isCloseGame: false }, 'de'),
    'Ende Q1'
  );
  assert.equal(
    formatLiveClockBadge({ periodId: 2, periodLabel: 'HT', isHalftime: true, isCloseGame: false }, 'en'),
    'HT'
  );

  // Global state helpers in api.ts & youtubeHighlights.ts react to language changes
  setAppLanguageGlobal('de', false);
  assert.equal(formatStatCategoryLabel('averages'), 'Durchschnitt');
  assert.equal(formatStatCategoryLabel('shootingstatistics'), 'Wurfquoten');
  assert.ok(formatPlayerMetaParts({ age: 22, height: 194 }).includes('22J.'));
  assert.equal(
    highlightKindBadge(
      {
        videoId: 'v1',
        title: 'Test',
        description: '',
        publishedAt: '2027-01-01T10:00:00Z',
        thumbnailUrl: '',
        watchUrl: '',
        kind: 'top-plays',
        tags: [],
      },
      'de'
    ),
    'Top-Spielzüge'
  );

  setAppLanguageGlobal('en', false);
  assert.equal(formatStatCategoryLabel('averages'), 'Averages');
  assert.ok(formatPlayerMetaParts({ age: 22, height: 194 }).includes('22y'));
});
