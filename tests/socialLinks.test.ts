import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInstagram } from '../src/socialLinks.ts';
import { isYouthLeague } from '../src/leagues.ts';

test('normalizes full Instagram profile URLs to canonical links', () => {
  assert.deepEqual(normalizeInstagram('https://www.instagram.com/mathias.mp'), {
    platform: 'instagram',
    href: 'https://www.instagram.com/mathias.mp',
    label: '@mathias.mp',
  });
  assert.deepEqual(normalizeInstagram('  https://instagram.com/drsnowl/?hl=en#top  '), {
    platform: 'instagram',
    href: 'https://www.instagram.com/drsnowl',
    label: '@drsnowl',
  });
  assert.deepEqual(normalizeInstagram('http://www.instagram.com/erik_di07'), {
    platform: 'instagram',
    href: 'https://www.instagram.com/erik_di07',
    label: '@erik_di07',
  });
  assert.deepEqual(normalizeInstagram('www.instagram.com/corymw13'), {
    platform: 'instagram',
    href: 'https://www.instagram.com/corymw13',
    label: '@corymw13',
  });
});

test('accepts bare handles and @handles from the feed', () => {
  assert.deepEqual(normalizeInstagram('mvrilenaa'), {
    platform: 'instagram',
    href: 'https://www.instagram.com/mvrilenaa',
    label: '@mvrilenaa',
  });
  assert.deepEqual(normalizeInstagram('@drsnowl'), {
    platform: 'instagram',
    href: 'https://www.instagram.com/drsnowl',
    label: '@drsnowl',
  });
  assert.deepEqual(normalizeInstagram('drsnowl/'), {
    platform: 'instagram',
    href: 'https://www.instagram.com/drsnowl',
    label: '@drsnowl',
  });
});

test('rejects missing, malformed and non-Instagram values', () => {
  assert.equal(normalizeInstagram(null), null);
  assert.equal(normalizeInstagram(undefined), null);
  assert.equal(normalizeInstagram('   '), null);
  assert.equal(normalizeInstagram('@'), null);
  assert.equal(normalizeInstagram('not a handle'), null);
  assert.equal(normalizeInstagram('https://facebook.com/drsnowl'), null);
  assert.equal(normalizeInstagram('https://instagram.com.evil.example/drsnowl'), null);
  assert.equal(normalizeInstagram('javascript:alert(1)'), null);
  assert.equal(normalizeInstagram('https://www.instagram.com/'), null);
});

test('keeps non-profile Instagram URLs without inventing a handle', () => {
  assert.deepEqual(normalizeInstagram('https://www.instagram.com/p/ABC123/?utm=x'), {
    platform: 'instagram',
    href: 'https://www.instagram.com/p/ABC123',
    label: 'Instagram',
  });
  assert.deepEqual(normalizeInstagram('instagram.com/reel/XYZ/'), {
    platform: 'instagram',
    href: 'https://www.instagram.com/reel/XYZ',
    label: 'Instagram',
  });
});

test('youth leagues are flagged for social-link suppression', () => {
  assert.equal(isYouthLeague('sl16'), true);
  assert.equal(isYouthLeague('sl16w'), true);
  assert.equal(isYouthLeague('SL19'), true);
  assert.equal(isYouthLeague('sl19w'), true);
  assert.equal(isYouthLeague('bsl'), false);
  assert.equal(isYouthLeague('260'), false);
  assert.equal(isYouthLeague('b2l'), false);
  assert.equal(isYouthLeague(undefined), false);
});
