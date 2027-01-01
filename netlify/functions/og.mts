import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Config, Context } from '@netlify/functions';
import * as satoriNamespace from 'satori';
import { Resvg, initWasm } from '@resvg/resvg-wasm';
import {
  DEFAULT_EDGE_LEAGUE,
  fetchEntityMetaSummary,
  fetchFixtureMetaSummary,
  fetchPersonMetaSummary,
  formatShortDateTime,
  normalizeHexGlow,
  parseFixtureStatus,
  resolveEdgeLeague,
  type EdgeLeague,
} from '../shared/sportradar.ts';

export const config: Config = {
  path: '/api/og',
};

interface SatoriNode {
  type: string;
  props: Record<string, unknown>;
}

interface FontSpec {
  name: string;
  data: Buffer;
  weight: 500 | 700 | 800;
  style: 'normal';
}

const BRAND_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="28" fill="#101115"/><circle cx="64" cy="64" r="42" fill="#e13b2d"/><path d="M22 64h84M64 22v84M34 34c16 16 16 44 0 60M94 34c-16 16-16 44 0 60" fill="none" stroke="#101115" stroke-width="5.5" stroke-linecap="round"/></svg>';
const BRAND_ICON_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(BRAND_ICON_SVG).toString('base64')}`;

const MINI_COURT_SVG =
  '<svg width="260" height="235" viewBox="0 0 290 275" xmlns="http://www.w3.org/2000/svg"><rect x="2" y="2" width="286" height="271" rx="18" fill="#13141b" stroke="rgba(255,255,255,0.14)" stroke-width="2"/><rect x="97" y="2" width="96" height="118" fill="rgba(225,59,45,0.12)" stroke="rgba(255,255,255,0.22)" stroke-width="2"/><circle cx="145" cy="120" r="36" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="2"/><path d="M 28 2 L 28 84 A 120 120 0 0 0 262 84 L 262 2" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2.5"/><circle cx="145" cy="36" r="8" fill="none" stroke="#fb923c" stroke-width="3"/><line x1="126" y1="24" x2="164" y2="24" stroke="#ffffff" stroke-width="3" stroke-linecap="round"/><circle cx="145" cy="54" r="28" fill="rgba(239,68,68,0.44)"/><circle cx="56" cy="156" r="22" fill="rgba(251,146,60,0.44)"/><circle cx="232" cy="148" r="25" fill="rgba(239,68,68,0.40)"/><circle cx="98" cy="196" r="18" fill="rgba(56,189,248,0.38)"/><circle cx="182" cy="100" r="16" fill="rgba(250,204,21,0.38)"/><circle cx="141" cy="46" r="4.5" fill="#fda4af"/><circle cx="151" cy="60" r="4.5" fill="#fda4af"/><circle cx="54" cy="154" r="4.5" fill="#fdba74"/><circle cx="230" cy="144" r="4.5" fill="#fda4af"/><circle cx="238" cy="154" r="4.5" fill="#fda4af"/></svg>';
const MINI_COURT_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(MINI_COURT_SVG).toString('base64')}`;

type SatoriFn = (
  element: unknown,
  options: { width: number; height: number; fonts: FontSpec[] }
) => Promise<string>;

function resolveSatori(): SatoriFn {
  const ns = satoriNamespace as unknown as {
    default?: SatoriFn | { default?: SatoriFn };
  };
  if (typeof ns.default === 'function') return ns.default;
  if (ns.default && typeof ns.default.default === 'function') return ns.default.default;
  return satoriNamespace as unknown as SatoriFn;
}

const renderSatori = resolveSatori();
let runtimeReady: Promise<FontSpec[]> | null = null;

function resolveAssetsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(process.cwd(), 'netlify/functions/assets'),
    path.join(here, 'assets'),
    path.join(here, '../assets'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'resvg_bg.wasm'))) {
      return dir;
    }
  }
  return candidates[0];
}

function ensureRuntime(): Promise<FontSpec[]> {
  if (!runtimeReady) {
    runtimeReady = (async () => {
      const assetsDir = resolveAssetsDir();
      const wasmBytes = fs.readFileSync(path.join(assetsDir, 'resvg_bg.wasm'));
      await initWasm(wasmBytes);

      const fontsDir = path.join(assetsDir, 'fonts');
      const load = (file: string, weight: 500 | 700 | 800): FontSpec => ({
        name: 'Inter',
        data: fs.readFileSync(path.join(fontsDir, file)),
        weight,
        style: 'normal',
      });

      return [
        load('inter-latin-500.ttf', 500),
        load('inter-latin-700.ttf', 700),
        load('inter-latin-800.ttf', 800),
        load('inter-latin-ext-500.ttf', 500),
        load('inter-latin-ext-700.ttf', 700),
        load('inter-latin-ext-800.ttf', 800),
      ];
    })();
  }
  return runtimeReady;
}

function detectImageMime(bytes: Uint8Array, contentType?: string | null): string | null {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (contentType && (contentType.includes('image/png') || contentType.includes('image/jpeg'))) {
    return contentType.split(';')[0].trim();
  }
  return null;
}

async function fetchImageDataUri(url?: string | null, timeoutMs = 1300): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > 500_000) return null;
    const mime = detectImageMime(buf, res.headers.get('content-type'));
    if (!mime) return null;
    return `data:${mime};base64,${Buffer.from(buf).toString('base64')}`;
  } catch {
    return null;
  }
}

function pill(text: string, opts?: { color?: string; bg?: string; border?: string }): SatoriNode {
  return {
    type: 'div',
    props: {
      style: {
        display: 'flex',
        padding: '7px 16px',
        borderRadius: '999px',
        backgroundColor: opts?.bg || 'rgba(255,255,255,0.08)',
        border: `1px solid ${opts?.border || 'rgba(255,255,255,0.14)'}`,
        fontSize: '15px',
        fontWeight: 700,
        color: opts?.color || '#e5e7eb',
      },
      children: text,
    },
  };
}

function cardShell(args: {
  glowHex?: string;
  topRightBadge?: SatoriNode;
  subtitle?: string;
  center: SatoriNode;
  footer: SatoriNode;
}): SatoriNode {
  const glow = args.glowHex || '#e13b2d';
  return {
    type: 'div',
    props: {
      style: {
        width: '1200px',
        height: '630px',
        display: 'flex',
        backgroundColor: '#09090c',
        backgroundImage: `radial-gradient(circle at 22% 18%, ${glow}44 0%, rgba(9,9,12,0) 58%), radial-gradient(circle at 86% 84%, rgba(251,146,60,0.16) 0%, rgba(9,9,12,0) 50%)`,
        color: '#f5f5f7',
        fontFamily: 'Inter',
      },
      children: [
        {
          type: 'div',
          props: {
            style: {
              width: '1088px',
              height: '534px',
              margin: '48px 56px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            },
            children: [
              // Header row
              {
                type: 'div',
                props: {
                  style: {
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  },
                  children: [
                    {
                      type: 'div',
                      props: {
                        style: { display: 'flex', alignItems: 'center', gap: '14px' },
                        children: [
                          {
                            type: 'img',
                            props: {
                              src: BRAND_ICON_DATA_URI,
                              width: 46,
                              height: 46,
                            },
                          },
                          {
                            type: 'div',
                            props: {
                              style: { display: 'flex', flexDirection: 'column' },
                              children: [
                                {
                                  type: 'div',
                                  props: {
                                    style: {
                                      fontSize: '18px',
                                      fontWeight: 800,
                                      letterSpacing: '0.06em',
                                      color: '#fb923c',
                                    },
                                    children: 'BASKETBALL AUSTRIA',
                                  },
                                },
                                {
                                  type: 'div',
                                  props: {
                                    style: {
                                      fontSize: '14px',
                                      fontWeight: 500,
                                      color: '#9ca3af',
                                    },
                                    children: args.subtitle || 'Mobile Scoreboard & Shot Analytics',
                                  },
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                    args.topRightBadge || pill('BSL · BDSL · B2L · CUP · YOUTH'),
                  ],
                },
              },
              args.center,
              args.footer,
            ],
          },
        },
      ],
    },
  };
}

function renderDefaultCard(
  league: EdgeLeague,
  headline: string,
  description: string,
  footerTags: string[]
): SatoriNode {
  return cardShell({
    subtitle: league.name,
    topRightBadge: pill(league.shortName),
    center: {
      type: 'div',
      props: {
        style: {
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '40px',
        },
        children: [
          {
            type: 'div',
            props: {
              style: { display: 'flex', flexDirection: 'column', width: '760px' },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      fontSize: '50px',
                      fontWeight: 800,
                      lineHeight: 1.12,
                      letterSpacing: '-0.02em',
                      color: '#ffffff',
                    },
                    children: headline,
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: {
                      marginTop: '18px',
                      fontSize: '22px',
                      fontWeight: 500,
                      lineHeight: 1.4,
                      color: '#a1a1aa',
                    },
                    children: description,
                  },
                },
              ],
            },
          },
          {
            type: 'img',
            props: { src: MINI_COURT_DATA_URI, width: 260, height: 235 },
          },
        ],
      },
    },
    footer: {
      type: 'div',
      props: {
        style: { width: '100%', display: 'flex', gap: '12px' },
        children: footerTags.map((t) => pill(t)),
      },
    },
  });
}

function teamLogoBox(dataUri: string | null, code: string): SatoriNode {
  if (dataUri) {
    return {
      type: 'img',
      props: {
        src: dataUri,
        width: 106,
        height: 106,
        style: { objectFit: 'contain' },
      },
    };
  }
  return {
    type: 'div',
    props: {
      style: {
        width: '106px',
        height: '106px',
        borderRadius: '24px',
        backgroundColor: 'rgba(255,255,255,0.08)',
        border: '1px solid rgba(255,255,255,0.16)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: '30px',
        fontWeight: 800,
        color: '#ffffff',
      },
      children: code.slice(0, 3),
    },
  };
}

async function buildCardTree(url: URL): Promise<SatoriNode> {
  const qs = url.searchParams;
  const type = qs.get('type') || 'games';
  const league = resolveEdgeLeague(qs.get('league')) || DEFAULT_EDGE_LEAGUE;
  const wid = qs.get('wid') || league.websiteId;
  const seasonId = qs.get('season') || league.seasonId;
  const tab = qs.get('tab') || '';

  if (type === 'match') {
    const fixtureId = qs.get('fixtureId');
    if (fixtureId) {
      const data = await fetchFixtureMetaSummary(wid, fixtureId, 2800);
      const fx = data?.fixture;
      if (fx?.competitors?.length) {
        const home = fx.competitors.find((c) => c.isHome) || fx.competitors[0];
        const away = fx.competitors.find((c) => !c.isHome) || fx.competitors[1];
        const [homeLogo, awayLogo] = await Promise.all([
          fetchImageDataUri(home?.logo, 1100),
          fetchImageDataUri(away?.logo, 1100),
        ]);
        const { finished, live } = parseFixtureStatus(fx.status);
        const hasScore = (finished || live) && home?.score != null && away?.score != null;
        const hNum = Number(home?.score ?? 0);
        const aNum = Number(away?.score ?? 0);
        const dateStr = formatShortDateTime(fx.startTimeLocal || fx.startTimeUTC);
        const tabLabels: Record<string, string> = {
          gamecast: 'GAMECAST',
          boxscore: 'BOX SCORE',
          pbp: 'PLAY-BY-PLAY',
          teamstats: 'TEAM STATS',
          shotchart: 'SHOT CHART',
          matchup: 'MATCHUP SCOUTING',
        };
        const statusText = live
          ? 'LIVE'
          : finished
            ? `FINAL${dateStr ? ` · ${dateStr}` : ''}`
            : dateStr || 'SCHEDULED';

        const glow = normalizeHexGlow(home?.colors?.primary || away?.colors?.primary, '#e13b2d');

        return cardShell({
          glowHex: glow,
          subtitle: `${league.name}${tab && tabLabels[tab] ? ` · ${tabLabels[tab]}` : ''}`,
          topRightBadge: pill(statusText, {
            color: live ? '#fecaca' : '#f4f4f5',
            bg: live ? 'rgba(239,68,68,0.28)' : 'rgba(255,255,255,0.08)',
            border: live ? 'rgba(239,68,68,0.5)' : 'rgba(255,255,255,0.14)',
          }),
          center: {
            type: 'div',
            props: {
              style: {
                width: '1088px',
                display: 'flex',
                borderRadius: '26px',
                backgroundColor: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.12)',
              },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      width: '1020px',
                      margin: '28px 34px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    },
                    children: [
                      // Home block
                      {
                        type: 'div',
                        props: {
                          style: {
                            display: 'flex',
                            alignItems: 'center',
                            gap: '18px',
                            width: '370px',
                          },
                          children: [
                            teamLogoBox(homeLogo, home?.code || home?.name || 'HOM'),
                            {
                              type: 'div',
                              props: {
                                style: { display: 'flex', flexDirection: 'column', width: '246px' },
                                children: [
                                  {
                                    type: 'div',
                                    props: {
                                      style: { fontSize: '30px', fontWeight: 800, color: '#ffffff' },
                                      children: home?.code || home?.name || 'HOME',
                                    },
                                  },
                                  {
                                    type: 'div',
                                    props: {
                                      style: { fontSize: '17px', fontWeight: 500, color: '#a1a1aa', marginTop: '4px' },
                                      children: home?.name || '',
                                    },
                                  },
                                ],
                              },
                            },
                          ],
                        },
                      },
                      // Score center
                      {
                        type: 'div',
                        props: {
                          style: {
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '14px',
                            width: '260px',
                          },
                          children: hasScore
                            ? [
                                {
                                  type: 'div',
                                  props: {
                                    style: {
                                      fontSize: '64px',
                                      fontWeight: 800,
                                      color: finished && aNum > hNum ? '#9ca3af' : '#ffffff',
                                    },
                                    children: String(home?.score ?? 0),
                                  },
                                },
                                {
                                  type: 'div',
                                  props: {
                                    style: { fontSize: '34px', fontWeight: 700, color: '#52525b' },
                                    children: '–',
                                  },
                                },
                                {
                                  type: 'div',
                                  props: {
                                    style: {
                                      fontSize: '64px',
                                      fontWeight: 800,
                                      color: finished && hNum > aNum ? '#9ca3af' : '#ffffff',
                                    },
                                    children: String(away?.score ?? 0),
                                  },
                                },
                              ]
                            : [
                                {
                                  type: 'div',
                                  props: {
                                    style: { fontSize: '36px', fontWeight: 800, color: '#fb923c' },
                                    children: 'VS',
                                  },
                                },
                              ],
                        },
                      },
                      // Away block
                      {
                        type: 'div',
                        props: {
                          style: {
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'flex-end',
                            gap: '18px',
                            width: '370px',
                          },
                          children: [
                            {
                              type: 'div',
                              props: {
                                style: {
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'flex-end',
                                  width: '246px',
                                },
                                children: [
                                  {
                                    type: 'div',
                                    props: {
                                      style: { fontSize: '30px', fontWeight: 800, color: '#ffffff' },
                                      children: away?.code || away?.name || 'AWAY',
                                    },
                                  },
                                  {
                                    type: 'div',
                                    props: {
                                      style: {
                                        fontSize: '17px',
                                        fontWeight: 500,
                                        color: '#a1a1aa',
                                        marginTop: '4px',
                                        textAlign: 'right',
                                      },
                                      children: away?.name || '',
                                    },
                                  },
                                ],
                              },
                            },
                            teamLogoBox(awayLogo, away?.code || away?.name || 'AWY'),
                          ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
          footer: {
            type: 'div',
            props: {
              style: {
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              },
              children: [
                pill(fx.venue || `${league.shortName} Matchup`),
                pill(tabLabels[tab] || 'Box Score · Shot Chart · Play-by-Play'),
              ],
            },
          },
        });
      }
    }
  }

  if ((type === 'scouting' || type === 'team') && qs.get('entityId')) {
    const entityId = qs.get('entityId')!;
    const data = await fetchEntityMetaSummary(wid, entityId, seasonId, 2800);
    const banner = data?.team?.banner;
    if (banner?.name) {
      const leaders = (data?.team?.summary?.featuredStatLeaders?.card?.items || []).slice(0, 5);
      const [teamLogo, ...leaderAvatars] = await Promise.all([
        fetchImageDataUri(banner.logoURL, 1100),
        ...leaders.map((l) => fetchImageDataUri(l.person.imageURL, 900)),
      ]);
      const glow = normalizeHexGlow(banner.color, '#dc2626');

      if (type === 'scouting') {
        return cardShell({
          glowHex: glow,
          subtitle: `${league.name} · Team Shot Scouting`,
          topRightBadge: pill('TOP 5 SCORERS', {
            color: '#fdba74',
            bg: 'rgba(251,146,60,0.16)',
            border: 'rgba(251,146,60,0.4)',
          }),
          center: {
            type: 'div',
            props: {
              style: {
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '32px',
              },
              children: [
                // Left column: Team + headline
                {
                  type: 'div',
                  props: {
                    style: {
                      display: 'flex',
                      flexDirection: 'column',
                      width: '540px',
                    },
                    children: [
                      {
                        type: 'div',
                        props: {
                          style: { display: 'flex', alignItems: 'center', gap: '20px' },
                          children: [
                            teamLogoBox(teamLogo, banner.name.slice(0, 3).toUpperCase()),
                            {
                              type: 'div',
                              props: {
                                style: { display: 'flex', flexDirection: 'column', width: '400px' },
                                children: [
                                  {
                                    type: 'div',
                                    props: {
                                      style: { fontSize: '40px', fontWeight: 800, lineHeight: 1.1, color: '#ffffff' },
                                      children: banner.name,
                                    },
                                  },
                                  {
                                    type: 'div',
                                    props: {
                                      style: { fontSize: '19px', fontWeight: 500, color: '#a1a1aa', marginTop: '10px' },
                                      children: 'Court Heatmaps, Hex Efficiency & Shot Splits',
                                    },
                                  },
                                ],
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
                // Right column: Top 5 scorers list
                {
                  type: 'div',
                  props: {
                    style: {
                      display: 'flex',
                      width: '496px',
                      borderRadius: '20px',
                      backgroundColor: 'rgba(255,255,255,0.045)',
                      border: '1px solid rgba(255,255,255,0.12)',
                    },
                    children: [
                      {
                        type: 'div',
                        props: {
                          style: {
                            width: '452px',
                            margin: '18px 22px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                          },
                          children: leaders.length
                            ? leaders.map((item, idx) => ({
                                type: 'div',
                                props: {
                                  style: {
                                    width: '100%',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                  },
                                  children: [
                                    {
                                      type: 'div',
                                      props: {
                                        style: { display: 'flex', alignItems: 'center', gap: '12px' },
                                        children: [
                                          {
                                            type: 'div',
                                            props: {
                                              style: {
                                                width: '26px',
                                                fontSize: '16px',
                                                fontWeight: 800,
                                                color: idx === 0 ? '#facc15' : '#9ca3af',
                                              },
                                              children: `#${idx + 1}`,
                                            },
                                          },
                                  ...(leaderAvatars[idx]
                                    ? [
                                        {
                                          type: 'img',
                                          props: {
                                            src: leaderAvatars[idx]!,
                                            width: 34,
                                            height: 34,
                                            style: { borderRadius: '999px', objectFit: 'cover' },
                                          },
                                        },
                                      ]
                                    : []),
                                          {
                                            type: 'div',
                                            props: {
                                              style: { fontSize: '18px', fontWeight: 700, color: '#ffffff' },
                                              children: item.person.name,
                                            },
                                          },
                                        ],
                                      },
                                    },
                                    {
                                      type: 'div',
                                      props: {
                                        style: { fontSize: '18px', fontWeight: 800, color: '#fb923c' },
                                        children: `${Number(item.value).toFixed(1)} PPG`,
                                      },
                                    },
                                  ],
                                },
                              }))
                            : [
                                {
                                  type: 'div',
                                  props: {
                                    style: { fontSize: '18px', color: '#a1a1aa' },
                                    children: 'Top 5 Scorers & Rotation Shooters',
                                  },
                                },
                              ],
                        },
                      },
                    ],
                  },
                },
              ],
            },
          },
          footer: {
            type: 'div',
            props: {
              style: { width: '100%', display: 'flex', gap: '12px' },
              children: ['Hex + Contour', 'Zone Splits', 'Expected eFG%', 'Player Deep Links'].map(
                (t) => pill(t)
              ),
            },
          },
        });
      }

      const tabLabelMap: Record<string, string> = {
        summary: 'Team Overview',
        roster: 'Team Roster',
        fixtures: 'Schedule & Results',
        statistics: 'Player Statistics',
      };
      return cardShell({
        glowHex: glow,
        subtitle: league.name,
        topRightBadge: pill(tabLabelMap[tab] || 'Team Overview'),
        center: {
          type: 'div',
          props: {
            style: { display: 'flex', alignItems: 'center', gap: '28px', width: '100%' },
            children: [
              teamLogoBox(teamLogo, banner.name.slice(0, 3).toUpperCase()),
              {
                type: 'div',
                props: {
                  style: { display: 'flex', flexDirection: 'column', width: '880px' },
                  children: [
                    {
                      type: 'div',
                      props: {
                        style: { fontSize: '52px', fontWeight: 800, lineHeight: 1.12, color: '#ffffff' },
                        children: banner.name,
                      },
                    },
                    {
                      type: 'div',
                      props: {
                        style: { fontSize: '22px', fontWeight: 500, color: '#a1a1aa', marginTop: '14px' },
                        children: `Team Overview, Roster, Schedule, Statistics & Top 5 Shot Scouting · ${league.shortName}`,
                      },
                    },
                  ],
                },
              },
            ],
          },
        },
        footer: {
          type: 'div',
          props: {
            style: { width: '100%', display: 'flex', gap: '12px' },
            children: (leaders.length
              ? leaders.slice(0, 3).map((l) => `${l.person.name.split(' ').slice(-1)[0]} ${Number(l.value).toFixed(1)} PPG`)
              : ['Overview', 'Roster', 'Schedule', 'Shot Scouting']
            ).map((t) => pill(t)),
          },
        },
      });
    }
  }

  if ((type === 'person' || type === 'player') && qs.get('personId')) {
    const personId = qs.get('personId')!;
    const data = await fetchPersonMetaSummary(wid, personId, seasonId, 2800);
    const person = data?.person;
    if (person) {
      const [avatar, teamLogo] = await Promise.all([
        fetchImageDataUri(person.imageURL, 1100),
        fetchImageDataUri(person.teamImage, 900),
      ]);
      const glow = normalizeHexGlow(person.colors?.primary, '#ef4444');
      const tabLabels: Record<string, string> = {
        log: 'Game Log',
        statistics: 'Season Splits',
        shotchart: 'Shooting Efficiency',
      };
      const avgOrder = ['pointsPerGame', 'reboundsPerGame', 'assistsPerGame'];
      const avgs = [...(person.averages || [])]
        .sort((a, b) => {
          const ia = avgOrder.indexOf(a.key);
          const ib = avgOrder.indexOf(b.key);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        })
        .slice(0, 3);

      return cardShell({
        glowHex: glow,
        subtitle: league.name,
        topRightBadge: pill(tabLabels[tab] || 'Player Profile'),
        center: {
          type: 'div',
          props: {
            style: {
              width: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '28px',
            },
            children: [
              {
                type: 'div',
                props: {
                  style: { display: 'flex', alignItems: 'center', gap: '24px', width: '700px' },
                  children: [
                    avatar
                      ? {
                          type: 'img',
                          props: {
                            src: avatar,
                            width: 146,
                            height: 146,
                            style: {
                              borderRadius: '999px',
                              objectFit: 'cover',
                              border: '3px solid rgba(255,255,255,0.2)',
                            },
                          },
                        }
                      : teamLogoBox(null, `#${person.bib || '?'}`),
                    {
                      type: 'div',
                      props: {
                        style: { display: 'flex', flexDirection: 'column', width: '520px' },
                        children: [
                          {
                            type: 'div',
                            props: {
                              style: { fontSize: '46px', fontWeight: 800, lineHeight: 1.12, color: '#ffffff' },
                              children: person.name,
                            },
                          },
                          {
                            type: 'div',
                            props: {
                              style: {
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                marginTop: '12px',
                                fontSize: '21px',
                                fontWeight: 600,
                                color: '#d4d4d8',
                              },
                              children: [
                                ...(teamLogo
                                  ? [
                                      {
                                        type: 'img',
                                        props: {
                                          src: teamLogo,
                                          width: 26,
                                          height: 26,
                                          style: { objectFit: 'contain' },
                                        },
                                      },
                                    ]
                                  : []),
                                {
                                  type: 'div',
                                  props: {
                                    children: [person.teamName || league.shortName, person.bib ? `#${person.bib}` : '']
                                      .filter(Boolean)
                                      .join(' · '),
                                  },
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
              ...(avgs.length
                ? [
                    {
                      type: 'div',
                      props: {
                        style: {
                          display: 'flex',
                          gap: '14px',
                        },
                        children: avgs.map((a) => ({
                          type: 'div',
                          props: {
                            style: {
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: '102px',
                              height: '108px',
                              borderRadius: '18px',
                              backgroundColor: 'rgba(255,255,255,0.06)',
                              border: '1px solid rgba(255,255,255,0.12)',
                            },
                            children: [
                              {
                                type: 'div',
                                props: {
                                  style: { fontSize: '30px', fontWeight: 800, color: '#ffffff' },
                                  children: typeof a.value === 'number' ? a.value.toFixed(1) : String(a.value),
                                },
                              },
                              {
                                type: 'div',
                                props: {
                                  style: { fontSize: '14px', fontWeight: 700, color: '#9ca3af', marginTop: '4px' },
                                  children: a.name,
                                },
                              },
                            ],
                          },
                        })),
                      },
                    },
                  ]
                : []),
            ],
          },
        },
        footer: {
          type: 'div',
          props: {
            style: { width: '100%', display: 'flex', gap: '12px' },
            children: ['Game Log', 'Season Splits', 'Shooting Efficiency'].map((t) => pill(t)),
          },
        },
      });
    }
  }

  if (type === 'standings') {
    return renderDefaultCard(
      league,
      `${league.shortName} Standings Table`,
      `Live rankings, win-loss records, recent form, points differential, and team links for ${league.name}.`,
      ['Standings', 'Win-Loss Records', 'Team Pages', 'Shot Scouting']
    );
  }
  if (type === 'leaders') {
    return renderDefaultCard(
      league,
      `${league.shortName} Stat Leaders`,
      `Season scoring, rebounding, assists, efficiency, and shooting leaders across ${league.name}.`,
      ['PPG Leaders', 'RPG & APG', 'Efficiency', 'Player Profiles']
    );
  }

  return renderDefaultCard(
    league,
    'Box Scores, Shot Heatmaps & Scouting',
    `Live game scores, play-by-play, Top 5 team shot scouting, standings, and player splits for ${league.name}.`,
    ['Live Box Scores', 'Hex + Heat Zones', 'Top 5 Scouting', 'Player Splits']
  );
}

export default async (req: Request, _context: Context) => {
  try {
    const fonts = await ensureRuntime();
    const tree = await buildCardTree(new URL(req.url));
    const svg = await renderSatori(tree, {
      width: 1200,
      height: 630,
      fonts,
    });
    const png = new Resvg(svg, {
      fitTo: { mode: 'width', value: 1200 },
    })
      .render()
      .asPng();

    return new Response(new Uint8Array(png), {
      status: 200,
      headers: {
        'content-type': 'image/png',
        'cache-control': 'public, max-age=300',
        'netlify-cdn-cache-control': 'public, s-maxage=300, stale-while-revalidate=3600',
      },
    });
  } catch (err) {
    console.error('OG render error:', err);
    return Response.redirect(new URL('/og-card.png', req.url).toString(), 302);
  }
};
