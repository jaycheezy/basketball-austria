# How other basketball scouting products display the same information

Research notes, January 2027. Scope: desktop and mobile scouting reports, opponent
prep tools, and team-comparison dashboards used by coaches at pro, college and
high-school level. Sources are listed at the end; observations come from vendor
product pages, help-centre screenshots and demo material (some of it marketing),
not from hands-on trials. Screenshots referenced are vendor-owned.

## Products reviewed

| Product | What it is | How it presents opponent info |
| --- | --- | --- |
| **Synergy Sports** — Scouting Reports | Pro/college analytics platform | Two-team comparison screen. Tabs: **Summary · Heat Check · Tempo**. Per-team Offense/Defense toggles, per-game vs total, add/remove stats. Each stat row pairs a percentile gauge, last-10-games distribution bars, a value and a league rank. Heat Check plots the last 10 games as trend lines. |
| **Hudl / FastScout (FastModel)** | Coach's scouting suite | Custom templates and automated reports; player stats, matchup pages and embedded plays. Shared digitally or exported as printable PDF. FastScout is the mobile reader for reports built on the web. |
| **Playbook Analytics** | Automated opponent reports from Hudl exports | One report per game. Sections explicitly ordered "the way players read them": **What they run → Tendencies → Trends → Personnel → Film → Keys to Victory → Game plan (released game day)**. Trends are ranked by impact; under eight games it says so instead of guessing. Personnel rows mix stats with coach eye-test notes. |
| **Cerebro Sports** | Player evaluation / program analytics | Player profile cards with a headline score plus sub-scores, and a roster table with minutes, usage and metrics side by side. |
| **CBB Analytics** | College basketball analytics | Shooting heatmaps and zone tables (efficiency and frequency across multiple zone sets), lineup and on/off splits, play-by-play metrics. Analyst-facing tables and charts. |
| **Cleaning the Glass** | Advanced NBA stats | Stat tables with percentiles on every number. Garbage time and heaves filtered out by default, with a visible methodology; splits by context (half court, transition, putbacks). |
| **Elite Hoops** — Scouting Reports | Player-facing game plan | Editorial white document: fixture masthead → **Keys to the Game** (numbered, each with a target) → opponent narrative → personnel and sets. Big **Print** button; built to read on a phone. |
| **Ball Coach AI** | AI-assisted opponent scout | Game-plan page: three cards — **Offense · 3 to focus on**, **Defense · 3 to focus on**, **X-Factor · 3 that could win it** — then a plain-language game-plan block. Player cards pair numbers with a "how to guard" line and staff notes. Exports: full staff report, practice packet, bench quick sheet. |
| **CourtSensei** | Scouting report + coaching workspace | Left-hand report rail (Strengths / Weaknesses, Defensive priorities, Offensive priorities, Starting Lineup, Opponent players). Main pane shows **Strengths** and **Weaknesses** as two balance columns. Diagrammed plays, clips, A4 PDF export. |
| **FastBreak PlayBook** | Playbook + scouting reports | Block-based report builder: add and reorder blocks (team stats, schedules, rosters, depth charts, player matchups, videos, coaching notes). Rendered report reads as a document: Team Offense → Defense → Keys to the Game → Bottom Line, with plays attached. |
| **Just Play** | Coaching platform | Report is a template with **Keys** and **Personnel** tabs, assigned stat profiles, player notes/video, shared to athletes in the app or printed from the top bar. |
| **Hoops Helm** | High-school team app | Opponent hub: strengths/weaknesses and keys to win, offense/defense/rebounding tendencies, key players with how to guard them, team stats and past results. Printable personnel sheets; players see record, recent scores and keys. |

Also seen, similar shape: **Ballin** (AI scouting reports from uploaded film),
**Hudl InStat** (opponent tendencies inside the video workflow).

## Patterns that recur

1. **The market splits in two.**
   - *Analyst comparison tools* (Synergy, CBB Analytics, Cleaning the Glass, Cerebro)
     are dashboards: side-by-side rows, tables, heatmaps, percentiles, filters.
   - *Coach and player tools* (Elite Hoops, Ball Coach, CourtSensei, Hoops Helm,
     Playbook Analytics, FastScout, FastBreak) lead with **written keys** and use
     numbers as supporting evidence. Nobody leads a player-facing report with a
     dashboard.

2. **Keys come first, in plain imperatives.** Elite Hoops numbers three keys and
   gives each a target; Ball Coach splits offence, defence and an X-factor into
   three items each; CourtSensei opens on Strengths/Weaknesses; Playbook Analytics
   deliberately puts keys after the scouting sections but before the game plan.
   The unit of information is a short, actionable sentence, not a stat.

3. **Three navigation models exist and all are in active use.**
   - *Tabs by data type or task* — Synergy (Summary / Heat Check / Tempo), Just Play (Keys / Personnel).
   - *Section rail* — CourtSensei (left list of report sections).
   - *One scrolling document* — Elite Hoops, Ball Coach, Playbook Analytics, FastScout, FastBreak.
   Tabs and rails are for staff working the report; the scrolling document is what gets printed, shared and read on a phone.

4. **Personnel is shown as player cards or rows that combine numbers with a
   coaching line.** "How to guard him", staff notes or eye-test notes sit next to
   the stats (Ball Coach, Hoops Helm, Playbook Analytics, Elite Hoops, Cerebro).
   Player sections are the most consistently mobile-shaped part of these products.

5. **Recency and context are made visible.** Synergy's Heat Check is explicitly
   the last 10 games with trend lines; Playbook Analytics separates trends by
   wins vs losses; Cleaning the Glass filters garbage time and labels the choice;
   Synergy shows games played, league rank and a distribution of the last ten
   games next to each average. Averages are rarely shown alone.

6. **Export and player delivery are table stakes.** Print/PDF appears in almost
   every coach tool (Elite Hoops, CourtSensei, FastScout, Just Play, Hoops Helm,
   Ball Coach bench sheet, FastBreak). Player-facing links are the other half:
   reports are written for phones, sometimes released only on game day
   (Playbook Analytics).

7. **Customisation is template-shaped, not freeform.** FastScout templates,
   FastBreak's reorderable blocks, Synergy's add/remove stats, Just Play scout
   templates. Coaches customise once, then expect the same structure every game.

8. **Visual tone is not standardised.** Analyst tools are light, dense tables;
   newer coach tools range from editorial white documents (Elite Hoops) to dark
   card-based workspaces (Ball Coach, CourtSensei, Cerebro). There is no single
   house style to match.

## What is uncommon, and where our guardrails stand out

- **Coverage and missingness.** Products show games played and sample-size
  caveats (Playbook Analytics: "under eight games, it says so"; Cleaning the
  Glass explains what is excluded) but none of the reviewed products surface
  charting coverage ("66% shot coverage", "9 of 10 prior games usable") as a
  first-class readout. Our coverage strip / evidence section is a real
  differentiator, not just compliance.
- **Fixed basket orientation and calibration.** Not a concept any of these
  products expose in their reporting UI. We should keep stating it, because a
  coach comparing our zone splits to another tool will otherwise assume
  interchangeable numbers.
- **Descriptive rather than predictive language.** The market is comfortable
  being prescriptive ("Keys to Victory", "what to do"). Our descriptive framing
  is more conservative than most competitors; keeping keys phrased as
  priorities/focus areas (rather than guarantees) fits our review guardrails.
- **Evidence up front vs in a footnote.** Almost nobody gives evidence its own
  visible place; it lives in help docs or behind a filter note. That is worth
  keeping visible in whichever shell we choose.

## What this means for our three shells

| Shell | Closest market analogues | Verdict from research |
| --- | --- | --- |
| **A · Match Brief** | Elite Hoops document, Ball Coach game plan, Playbook Analytics section order, FastScout PDF | The most conventional coach/player format, and the one built for print and phones. Numbered keys and closing evidence line up with how the strongest coach tools order content. |
| **B · Split Board** | Synergy two-team comparison with per-team Offense/Defense toggles; CourtSensei's side-by-side Strengths/Weaknesses | The side-by-side O/D split is validated by Synergy, but no reviewed product uses a centre-line mirrored board. It is the most differentiated shell and the best fit for staff game-prep on a laptop. |
| **C · Film Room** | Synergy tabs (Summary / Heat Check / Tempo), Just Play (Keys / Personnel), CourtSensei rail, Playbook Analytics player-phone flow | Tabs by task are familiar to analysts; tabbed navigation is less common in player-facing reports, which are usually one scroll. A tabbed "Sources" pane is unusual but suits our transparency goal. |

## Things worth borrowing (small, feasible)

- **Numbered priorities with a concrete target or test** — the strongest repeated
  pattern across coach tools. We can keep our "priority" wording while adding a
  concrete focus point already in the data.
- **Last-10-games trend or split** — Synergy's Heat Check and Playbook Analytics'
  wins-vs-losses split are standard context. Where our prior-games window has
  enough verified games, a compact recent-form line would be familiar to coaches.
- **Two balance columns for Strengths / Weaknesses** — CourtSensei's layout is
  compact and reads as a coach's own language.
- **Player rows that pair a stat line with one "how to defend" sentence** —
  already present in our personnel cards; market confirms this shape.
- **Add/remove stats and templates** — a later addition; not needed for the shell
  decision, but shows why keeping blocks modular pays off.
- **Small-sample callout in the report itself** — Playbook Analytics is the only
  reviewed product that does this, which suggests it is cheap differentiation on
  top of our existing sample gate.
- **Bench quick sheet vs full report** — Ball Coach's three exports map neatly to
  our B/A/C split (board, full brief, phone view).

## Recommendation

Unchanged in ordering, with more confidence behind it:

1. **B · Split Board** as the desktop game-prep default — it stands apart from
   the document-style competitors while borrowing the proven side-by-side
   Offense/Defense comparison.
2. **A · Match Brief** for print/PDF and player reading — closest to what
   coaches and players already see in Elite Hoops, Ball Coach and Playbook
   Analytics, and the natural home for our evidence-at-the-end.
3. **C · Film Room** as the mobile-first direction — tabs are familiar from
   Synergy and Just Play; consider naming the tabs after the tasks coaches look
   for (Overview / Personnel / Tendencies / Sources).

Across all three, keep our coverage counts, verified prior-games window and
fixed-orientation note visible. That is the clearest gap in the market.

## Sources

- Synergy Sports — Scouting Report help article: https://support.synergysports.com/support/solutions/articles/39000033835-scouting-report
- Hudl — Basketball Scouting Report support article: https://support.hudl.com/s/article/scouting-report-basketball-hudl-v3?language=en_US
- Hudl — Out-Prep Your Competition With FastScout: https://www.hudl.com/blog/out-prep-your-competition-with-fastscout
- Playbook Analytics — Product: https://playbookanalytics.team/product
- Cerebro Sports — Coaches: https://www.cerebrosports.com/coaches
- CBB Analytics — https://cbbanalytics.com/
- Cleaning the Glass — Stats: https://cleaningtheglass.com/stats
- Elite Hoops — Scouting Reports: https://elitehoopsapp.com/features/scouting-reports and sample report https://elitehoopsapp.com/scouts/98b4b1d5340b49aeb83e25519bad5b083fa9d0b4d1ed49ed859c88f099a3d17f
- Ball Coach AI — Basketball scouting software: https://www.ballcoach.ai/basketball-scouting-software
- CourtSensei — Basketball scouting report software: https://www.courtsensei.com/en/basketball-scouting-report-software
- FastBreak PlayBook — Basketball Scouting Reports: Better Than Ever (28 Jul 2026): https://fastbreak.playbooktech.com/coaches-community/basketball-scouting-reports-better-than-ever
- Just Play — Creating Manual Scouting Reports (21 Oct 2025): https://www.justplaysolutions.com/training/creating-manual-scouting-reports
- Hoops Helm — Scouting Reports: https://www.hoopshelm.com/scouting
- Ballin — https://www.ballin.ai/
- Basketball Immersion — Synergy Basketball Scouting Report (15 Mar 2018): https://basketballimmersion.com/synergy-basketball-scouting-report
- Pivot Analysis — Basketball analysis software: https://www.pivotanalysis.com/basketball-analysis-software
