// Scoring pipeline.
//
// match-data provider → scoring engine → Supabase → leaderboards.
//
// ── What changed, and why it had to ──
//
// This used to score a World Cup. It matched players to teams by
// comparing `player.nationalityCode` against football-data.org's
// three-letter team codes, and it derived a round from a bracket:
// matchday 5 meant the round of 16.
//
// Neither survives a club season. Players belong to clubs, not
// nations — half a Premier League squad is not English — and a round
// is a GAMEWEEK, which cannot be derived from a fixture at all. Which
// gameweek a fixture scores into depends on what the other four
// leagues were doing that week (see src/lib/gameweeks.ts), so it is
// looked up in `season_gameweek_fixtures` rather than computed.
//
// ── The consequence worth stating plainly ──
//
// A finished fixture with no gameweek scores NOWHERE, and that is
// correct rather than a gap. It means the fixture fell in a week the
// five leagues didn't align, which the competition deliberately sits
// out. The pipeline counts those and says so; treating them as an
// error would invite a "fix" that scores a lopsided round.

import { ALL_PLAYERS } from "@/data/players"
import { calculateMatchPoints, applyCaptainMultiplier } from "./scoring"
import { getMatchDataProvider } from "./match-data"
import type { FixtureSummary, PlayerLookup } from "./match-data/provider"
import { loadFixtureGameweekMap } from "./gameweek-lookup"
import { getServiceClient } from "./supabase-server"
import { logger } from "./logger"
import { recomputeCompetitionScoresForMatchday } from "./competition-scoring"


// Get DB client — scoring runs server-side via API route
function getDB() { return getServiceClient() }

// MAIN: Process new matches (live or mock)

export interface ScoringResult {
  matchesScored: number
  playersScored: number
  failedRows: number
  /** Finished fixtures that belong to no gameweek. Expected, not an
   *  error — see the note at the top of this file. */
  fixturesOutsideGameweeks?: number
}

export async function processNewMatches(): Promise<ScoringResult> {
  if (!getDB()) {
    return { matchesScored: 0, playersScored: 0, failedRows: 0 }
  }

  const provider = getMatchDataProvider()
  if (!provider) {
    logger.info("Scoring: no match-data provider configured, skipping")
    return { matchesScored: 0, playersScored: 0, failedRows: 0 }
  }

  return processLiveMatches()
}

// LIVE: Process real matches from football-data.org

/**
 * Score every finished fixture we haven't already.
 *
 * Shape of a pass:
 *   1. load the fixture → gameweek map (one query, whole season)
 *   2. ask the provider for recently finished fixtures
 *   3. drop the ones already in match_scores, and the ones outside
 *      any gameweek
 *   4. for each survivor, fetch per-player stats and write them
 *   5. recompute competition_scores once per touched gameweek
 *
 * Step 3 is where the quota is saved: per-fixture stats are one
 * request each, so not asking for a fixture already scored is the
 * difference between a pass costing six requests and costing sixty.
 */
async function processLiveMatches(): Promise<ScoringResult> {
  const db = getDB()
  if (!db) return { matchesScored: 0, playersScored: 0, failedRows: 0 }

  const provider = getMatchDataProvider()
  if (!provider) return { matchesScored: 0, playersScored: 0, failedRows: 0 }

  // Which gameweek each fixture scores into. Loaded whole: it is at
  // most ~1,800 rows for a season, and a per-fixture query would be a
  // round trip for something that never changes mid-pass.
  const gameweekByFixture = await loadFixtureGameweekMap()
  if (gameweekByFixture.size === 0) {
    logger.warn("Scoring: no gameweek calendar — run `npm run seed:rounds`", {
      hint: "Without it no fixture resolves to a round, so nothing can score.",
    })
    return { matchesScored: 0, playersScored: 0, failedRows: 0 }
  }

  // ---- Which leagues are worth asking about ----
  //
  // The calendar already knows what has kicked off, and reading it is
  // free. The provider's fixture sweep is one request per league, so
  // at hourly cadence asking about all six is 144 requests a day
  // against a 100/day free-tier cap — spent mostly on Tuesdays when
  // nobody played.
  //
  // So: find fixtures that have kicked off, long enough ago to have
  // finished, and aren't scored yet. If there are none, this pass
  // costs nothing at all. If there are some, only their leagues get
  // swept.
  const pending = await findPendingFixtures(db)
  if (pending.leagueIds.length === 0) {
    return { matchesScored: 0, playersScored: 0, failedRows: 0 }
  }

  const fixtures = await provider.getCompletedFixtures({ leagueIds: pending.leagueIds })
  if (fixtures.length === 0) return { matchesScored: 0, playersScored: 0, failedRows: 0 }

  const alreadyScored = pending.scoredFixtureIds

  // Our players, indexed by club. A fixture between two clubs we hold
  // no players for is skipped before it costs a request.
  const playersByClub = new Map<string, PlayerLookup[]>()
  for (const p of ALL_PLAYERS) {
    if (!p.clubId) continue
    const list = playersByClub.get(p.clubId)
    const lookup: PlayerLookup = {
      playerId: p.id,
      position: p.position,
      clubId: p.clubId,
      apiFootballId: p.apiFootballId,
      name: p.name,
    }
    if (list) list.push(lookup)
    else playersByClub.set(p.clubId, [lookup])
  }

  let matchesScored = 0
  let playersScored = 0
  let failedRows = 0
  let fixturesOutsideGameweeks = 0
  const touchedGameweeks = new Set<number>()

  for (const fixture of fixtures) {
    if (alreadyScored.has(fixture.id)) continue

    const gameweek = gameweekByFixture.get(Number(fixture.id))
    if (gameweek === undefined) {
      // Not an error. Either a cup tie, or a league fixture in a week
      // equalization skipped. Both score nowhere by design.
      fixturesOutsideGameweeks += 1
      continue
    }

    const squad = [
      ...(playersByClub.get(String(fixture.homeTeamId)) ?? []),
      ...(playersByClub.get(String(fixture.awayTeamId)) ?? []),
    ]
    if (squad.length === 0) continue

    const written = await scoreFixture(fixture, squad, gameweek)
    playersScored += written.scored
    failedRows += written.failed

    // A fixture with no matched players still counts as visited — it
    // cost a request, and re-fetching it every pass forever would be
    // the expensive kind of no-op. `scoreFixture` writes nothing in
    // that case, so `alreadyScored` won't catch it next time; the
    // date window is what eventually does.
    if (written.scored > 0) {
      matchesScored += 1
      touchedGameweeks.add(gameweek)
    }
  }

  if (fixturesOutsideGameweeks > 0) {
    logger.info("Scoring: fixtures outside any gameweek", {
      count: fixturesOutsideGameweeks,
      note: "Cup ties, or league fixtures in a week the five leagues didn't align.",
    })
  }

  if (matchesScored > 0) {
    await updateAllUserScores()
    for (const gw of touchedGameweeks) {
      const result = await recomputeCompetitionScoresForMatchday(gw)
      if (result.errors.length > 0) {
        logger.warn("Scoring: competition_scores recompute had errors", {
          gameweek: gw,
          rowsWritten: result.rowsWritten,
          errors: result.errors,
        })
      }
    }
  }

  logger.info("Scoring: pass complete", {
    provider: provider.name,
    fixturesSeen: fixtures.length,
    matchesScored,
    playersScored,
    failedRows,
    fixturesOutsideGameweeks,
  })

  return { matchesScored, playersScored, failedRows, fixturesOutsideGameweeks }
}

/**
 * Fixtures that have kicked off, are old enough to have finished, and
 * have no score rows yet — plus the leagues they belong to.
 *
 * Entirely from our own tables. The point is to answer "is there
 * anything to do?" without spending a single upstream request, because
 * most cron runs land on an evening when nobody played.
 */
async function findPendingFixtures(
  db: NonNullable<ReturnType<typeof getDB>>,
): Promise<{ leagueIds: number[]; scoredFixtureIds: Set<string> }> {
  // A match takes ~2 hours. Anything that kicked off less than that
  // ago is still being played, and asking for its stats gets a
  // half-finished row we would then have to overwrite.
  const finishedBy = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
  const windowStart = new Date(Date.now() - 14 * 86_400_000).toISOString()

  const { data, error } = await db
    .from("season_gameweek_fixtures")
    .select("fixture_id, league_id")
    .lte("kickoff_at", finishedBy)
    .gte("kickoff_at", windowStart)

  if (error || !data || data.length === 0) {
    return { leagueIds: [], scoredFixtureIds: new Set() }
  }

  const candidates = data as Array<{ fixture_id: number; league_id: number }>
  const ids = candidates.map((f) => String(f.fixture_id))

  const { data: scoredRows } = await db
    .from("match_scores")
    .select("match_id")
    .in("match_id", ids)
  const scoredFixtureIds = new Set((scoredRows ?? []).map((r) => String(r.match_id)))

  const leagueIds = [
    ...new Set(
      candidates
        .filter((f) => !scoredFixtureIds.has(String(f.fixture_id)))
        .map((f) => f.league_id),
    ),
  ]

  return { leagueIds, scoredFixtureIds }
}

/**
 * One fixture: fetch per-player stats, write a row per player.
 *
 * `matchday` in `match_scores` now holds the GAMEWEEK, which is what
 * `recomputeCompetitionScoresForMatchday` resolves a round id from.
 * The column name is inherited; renaming it would touch every scorer
 * and every historical row for no behavioural gain.
 */
async function scoreFixture(
  fixture: FixtureSummary,
  squad: PlayerLookup[],
  gameweek: number,
): Promise<{ scored: number; failed: number }> {
  const provider = getMatchDataProvider()
  if (!provider) return { scored: 0, failed: 0 }

  let results
  try {
    results = await provider.getFixturePlayerStats(fixture, squad)
  } catch (err) {
    // One fixture failing must not stop the pass. It stays unscored
    // and the next run picks it up.
    logger.warn("Scoring: fixture stats fetch failed", {
      fixtureId: fixture.id,
      error: err instanceof Error ? err.message : String(err),
    })
    return { scored: 0, failed: 0 }
  }

  const byPlayerId = new Map(squad.map((p) => [p.playerId, p]))
  let scored = 0
  let failed = 0

  for (const result of results) {
    const lookup = byPlayerId.get(result.stats.playerId)
    if (!lookup) continue

    const isHome = lookup.clubId === String(fixture.homeTeamId)
    const opponentName = isHome ? fixture.awayTeamName : fixture.homeTeamName

    const points = calculateMatchPoints(result.stats)
    const ok = await insertMatchScore(
      fixture.id,
      result.stats.playerId,
      gameweek,
      result.stats,
      points,
      // opponent_tla was a FIFA three-letter code. Clubs don't have
      // one, so it carries the opponent's club id — a stable key the
      // UI can resolve to a name and a crest, which the code never was.
      String(isHome ? fixture.awayTeamId : fixture.homeTeamId),
      opponentName,
    )
    if (ok) scored += 1
    else failed += 1

    await updateLedgerForMatch(
      result.stats.playerId,
      fixture.id,
      points,
      result.stats.manOfTheMatch,
      result.stats.minutesPlayed,
      opponentName,
      gameweek,
    )
  }

  return { scored, failed }
}

// DB: Insert score + Update user totals

async function insertMatchScore(
  matchId: string,
  playerId: string,
  matchday: number,
  stats: { minutesPlayed: number; goals: number; assists: number; yellowCards: number; redCards: number; ownGoals: number; cleanSheet: boolean; saves: number; goalsConceded: number; penaltySaves: number; tacklesWon: number; interceptions: number; blocks: number; clearances: number; chancesCreated: number; keyPasses: number; throughBalls: number; dribblesCompleted: number; passCompletionPct: number; shotsOnTarget: number; bigChancesMissed: number; dribbledPast: number; errorsLeadingToGoal: number; manOfTheMatch: boolean },
  totalPoints: number,
  opponentTla: string | null,
  opponentName: string | null,
): Promise<boolean> {
  if (!getDB()) return false

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (getDB()!.from("match_scores") as any).upsert({
    player_id: playerId,
    match_id: matchId,
    matchday,
    minutes_played: stats.minutesPlayed,
    goals: stats.goals,
    assists: stats.assists,
    yellow_cards: stats.yellowCards,
    red_cards: stats.redCards,
    own_goals: stats.ownGoals,
    clean_sheet: stats.cleanSheet,
    saves: stats.saves,
    goals_conceded: stats.goalsConceded,
    penalty_saves: stats.penaltySaves,
    tackles_won: stats.tacklesWon,
    interceptions: stats.interceptions,
    blocks: stats.blocks,
    clearances: stats.clearances,
    chances_created: stats.chancesCreated,
    key_passes: stats.keyPasses,
    through_balls: stats.throughBalls,
    dribbles_completed: stats.dribblesCompleted,
    pass_completion_pct: stats.passCompletionPct,
    shots_on_target: stats.shotsOnTarget,
    big_chances_missed: stats.bigChancesMissed,
    dribbled_past: stats.dribbledPast,
    errors_leading_to_goal: stats.errorsLeadingToGoal,
    man_of_the_match: stats.manOfTheMatch,
    total_points: totalPoints,
    opponent_tla: opponentTla,
    opponent_name: opponentName,
  }, { onConflict: "player_id,match_id" })

  if (error) {
    // Surface the failure — previously we discarded `error` from the
    // awaited promise, which let migration drift (e.g. opponent_tla
    // column missing) silently no-op every upsert while the caller
    // happily incremented playersScored. Loud failure is the right
    // shape for a scoring pass; the cron pipeline summarises into
    // its response payload.
    logger.error("Scoring: match_score upsert failed", {
      playerId, matchId, matchday,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      code: (error as any).code,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      message: (error as any).message,
      hint: "Check that all match_scores columns from migrations 038 onward are applied.",
    })
    return false
  }
  return true
}

// LEDGER: per-card-instance stamp updates
//
// Called once per (player, match) right after a fresh match_score row is
// written. Fans ledger updates out to every player_cards row of that
// player. Idempotent: the `existing` check above ensures we only enter
// this branch on the first time a match is scored, so increments are
// counted exactly once.
//
// Updates issued:
//   * motm_count        — +1 if MOTM
//   * best_round_*      — overwritten if this fixture's points beat the
//                         card-instance's prior best (read-modify-write
//                         per instance)
//   * qualified_to_knockouts_at — stamped once on knockout-stage matches
//                                 if the card-instance hadn't qualified
//                                 yet (only cards that existed at this
//                                 moment get the stamp; cards minted
//                                 later don't)
//   * captained_count + captain_bonus_points — +1 + (points * 0.5) on
//                         every squad whose current captain card belongs
//                         to this player. Uses the SIMPLE captain-attr
//                         route (current captain at scoring time, not a
//                         per-match captain history).
//
// Captain attribution + best_round only count when the player actually
// played (minutes_played > 0). MOTM and knockout-stamp don't gate on
// minutes since a benched MOTM is impossible and the qualification
// stamp is squad-team-level, not minutes-level.
export async function updateLedgerForMatch(
  playerId: string,
  matchId: string,
  points: number,
  isMotm: boolean,
  minutesPlayed: number,
  opponentTla: string | null,
  matchday: number,
): Promise<void> {
  const db = getDB()
  if (!db) return

  const playedMinutes = minutesPlayed > 0

  // Surface any ledger-write failure with enough context to point at
  // the bad column / row. Previously these awaits discarded `.error`,
  // which let migration drift silently no-op every ledger update.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const flagLedgerError = (op: string, err: any) => {
    if (!err) return
    logger.error("Scoring ledger update failed", {
      op, playerId, matchId, matchday,
      code: err.code, message: err.message,
      hint: "Check that all player_cards ledger columns from migrations 038 onward are applied.",
    })
  }

  // 1. MOTM increment on every instance of this player. Read-modify-write
  //    is fine — the cardinality is small (a player has at most a few
  //    hundred outstanding card-instances) and ledger writes only happen
  //    once per match thanks to the `existing` check upstream.
  if (isMotm) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: cards, error: motmReadErr } = await (db.from("player_cards") as any)
      .select("id, motm_count")
      .eq("player_id", playerId)
    flagLedgerError("motm_read", motmReadErr)
    for (const c of cards ?? []) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error: motmWriteErr } = await (db.from("player_cards") as any)
        .update({ motm_count: (c.motm_count ?? 0) + 1 })
        .eq("id", c.id)
      flagLedgerError("motm_write", motmWriteErr)
    }
  }

  if (playedMinutes && Number.isFinite(points)) {
    // best_round: read-modify-write per instance. We only flip when the
    // new fixture beats the existing best (or the card has no best yet).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: cards, error: bestReadErr } = await (db.from("player_cards") as any)
      .select("id, best_round_points")
      .eq("player_id", playerId)
    flagLedgerError("best_round_read", bestReadErr)
    for (const c of cards ?? []) {
      const prior = c.best_round_points == null ? null : Number(c.best_round_points)
      if (prior == null || points > prior) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error: bestWriteErr } = await (db.from("player_cards") as any)
          .update({
            best_round_points: points,
            best_round_opponent: opponentTla,
          })
          .eq("id", c.id)
        flagLedgerError("best_round_write", bestWriteErr)
      }
    }
  }

  // `qualified_to_knockouts_at` used to be stamped here, on any
  // knockout-stage match, to mark a card as "held through
  // qualification". The domestic competitions have no knockout stage —
  // a club season is one long league phase — and the UCL's knockout
  // rounds don't come through this path yet (see the note in
  // processLiveMatches about continental fixtures). Stamping off a
  // gameweek number would mean every card "qualified" in gameweek 4.

  // 2. Captain stamp — only if the player actually played and there were
  //    points on the board. Two-step lookup keeps the query shape simple
  //    without relying on Supabase embed naming.
  if (playedMinutes && points !== 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: captainCards, error: capReadErr } = await (db.from("player_cards") as any)
      .select("id, captained_count, captain_bonus_points")
      .eq("player_id", playerId)
    flagLedgerError("captain_read_cards", capReadErr)
    if (captainCards && Array.isArray(captainCards) && captainCards.length > 0) {
      const captainCardIds = captainCards.map((c: { id: string }) => c.id)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: squadsUsingThemAsCaptain, error: capSquadErr } = await (db.from("squads") as any)
        .select("captain_card_id")
        .eq("competition_id", "wc2026")
        .in("captain_card_id", captainCardIds)
      flagLedgerError("captain_read_squads", capSquadErr)
      const usedCaptainCardIds = new Set<string>(
        (squadsUsingThemAsCaptain ?? []).map((s: { captain_card_id: string }) => s.captain_card_id),
      )
      for (const cap of captainCards as Array<{ id: string; captained_count: number | null; captain_bonus_points: string | number | null }>) {
        if (!usedCaptainCardIds.has(cap.id)) continue
        const priorCount = cap.captained_count ?? 0
        const priorBonus = Number(cap.captain_bonus_points ?? 0)
        const bonusGained = points * 0.5
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error: capWriteErr } = await (db.from("player_cards") as any)
          .update({
            captained_count: priorCount + 1,
            captain_bonus_points: Math.round((priorBonus + bonusGained) * 100) / 100,
          })
          .eq("id", cap.id)
        flagLedgerError("captain_write", capWriteErr)
      }
    }
  }

  // matchId is reserved for future captain-history / per-match audit.
  void matchId
}

// Update ALL user scores based on their squad + match_scores.
// Scoped to the WC 2026 competition — S26/27 will iterate per competition
// and call this per scope instead of a single flat sweep.
export async function updateAllUserScores() {
  if (!getDB()) return

  // Only squads in the WC 2026 competition score against WC match data.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: squads } = await (getDB()!.from("squads") as any)
    .select("*")
    .eq("competition_id", "wc2026")
  if (!squads || squads.length === 0) return

  for (const squad of squads) {
    await updateSingleUserScore(squad)
  }
}

async function updateSingleUserScore(squad: {
  user_id: string
  gk_card_id: string | null
  def1_card_id: string | null
  def2_card_id: string | null
  def3_card_id: string | null
  def4_card_id: string | null
  mid1_card_id: string | null
  mid2_card_id: string | null
  mid3_card_id: string | null
  mid4_card_id: string | null
  fwd1_card_id: string | null
  fwd2_card_id: string | null
  fwd3_card_id: string | null
  captain_card_id: string | null
}) {
  if (!getDB()) return

  // Read every possible starter slot column. The squad API nulls out any
  // slot not used by the chosen formation, so filtering Boolean correctly
  // yields exactly the 8 active starters regardless of formation.
  const starterCardIds = [
    squad.gk_card_id,
    squad.def1_card_id, squad.def2_card_id, squad.def3_card_id, squad.def4_card_id,
    squad.mid1_card_id, squad.mid2_card_id, squad.mid3_card_id, squad.mid4_card_id,
    squad.fwd1_card_id, squad.fwd2_card_id, squad.fwd3_card_id,
  ].filter(Boolean)

  if (starterCardIds.length === 0) return

  // Get player IDs from card IDs
  const { data: cards } = await getDB()!.from("player_cards")
    .select("id, player_id")
    .in("id", starterCardIds) as { data: { id: string; player_id: string }[] | null }

  if (!cards || cards.length === 0) {
    logger.warn("Scoring: No cards found for user", { userId: squad.user_id, hint: "Squad may reference invalid card IDs" })
    return
  }

  if (cards.length < starterCardIds.length) {
    logger.warn("Scoring: User has fewer valid cards than starter slots", { userId: squad.user_id, starters: starterCardIds.length, validCards: cards.length })
  }

  const playerIds = cards.map((c) => c.player_id)
  const captainCard = cards.find((c) => c.id === squad.captain_card_id)
  const captainPlayerId = captainCard?.player_id

  // Get all scores for these players
  interface MatchScore { player_id: string; matchday: number; total_points: number }
  const { data: scores } = await getDB()!.from("match_scores")
    .select("player_id, matchday, total_points")
    .in("player_id", playerIds) as { data: MatchScore[] | null }

  if (!scores) return

  // Every score counts, with no stage split.
  //
  // This used to bucket by `classifyMatchday`: 1-3 group, 4-9 knockout,
  // anything else discarded with a warning. Against gameweek numbers
  // that silently dropped every point earned from gameweek 10 onward —
  // most of the season.
  //
  // There is no split to make. The domestic competitions are one long
  // league phase, and the only two-phase comp (Carlo's) has its stage
  // weighting applied in competition_scores, where the round's real
  // stage is known. This rollup is flat and always was.
  let totalRaw = 0
  for (const score of scores) {
    let pts = Number(score.total_points)
    if (score.player_id === captainPlayerId) {
      pts = applyCaptainMultiplier(pts, true)
    }
    totalRaw += pts
  }

  const totalPoints = Math.round(totalRaw * 10) / 10
  // group_stage_points / knockout_points are inherited column names.
  // A club season is all "league phase", so the total sits in the
  // first and the second is zero. Renaming them would touch every
  // historical row for no behavioural gain.
  const groupPoints = totalRaw
  const knockoutPoints = 0
  const weightedScore = totalPoints

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (getDB()!.from("users") as any)
    .update({
      total_points: totalPoints,
      group_stage_points: Math.round(groupPoints * 10) / 10,
      knockout_points: Math.round(knockoutPoints * 10) / 10,
      weighted_score: weightedScore,
      has_played_matchday: totalPoints > 0, // V2: unlock marketplace selling
      updated_at: new Date().toISOString(),
    })
    .eq("id", squad.user_id)
}


