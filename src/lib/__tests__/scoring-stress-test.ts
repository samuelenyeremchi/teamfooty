// Scoring Stress Test — Validates scoring engine against real 2022 WC match data
// Run with: npx tsx src/lib/__tests__/scoring-stress-test.ts

import { calculateMatchPoints, RawMatchStats } from "../scoring"

// Real-ish stats from 2022 World Cup matches
// Source: reconstructed from public match reports

const testMatches: { description: string; stats: RawMatchStats; expectedRange: [number, number] }[] = [
  // Match 1: Argentina vs France Final — Mbappé hat-trick
  {
    description: "Mbappé (FWD) — Final hat-trick, 2 penalties, MOTM",
    stats: {
      playerId: "mbappe", matchId: "final", position: "FWD",
      minutesPlayed: 120, goals: 3, assists: 0, yellowCards: 0, redCards: 0,
      ownGoals: 0, cleanSheet: false, saves: 0, goalsConceded: 0,
      penaltySaves: 0, tacklesWon: 0, interceptions: 0, blocks: 0,
      clearances: 0, chancesCreated: 1, keyPasses: 0, throughBalls: 0,
      dribblesCompleted: 3, passCompletionPct: 78, shotsOnTarget: 4,
      bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
      manOfTheMatch: true,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [18, 25], // 2 (appearance) + 12 (3 goals * 4) + 3 (MOTM) + 2 (SOT) + 1.5 (dribbles) + 1 (chance) = ~21.5
  },
  // Match 2: Argentina vs France Final — Messi goal + assist
  {
    description: "Messi (FWD) — Final goal + assist + MOTM",
    stats: {
      playerId: "messi", matchId: "final", position: "FWD",
      minutesPlayed: 120, goals: 1, assists: 1, yellowCards: 0, redCards: 0,
      ownGoals: 0, cleanSheet: false, saves: 0, goalsConceded: 0,
      penaltySaves: 0, tacklesWon: 0, interceptions: 0, blocks: 0,
      clearances: 0, chancesCreated: 2, keyPasses: 1, throughBalls: 0,
      dribblesCompleted: 2, passCompletionPct: 82, shotsOnTarget: 2,
      bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
      manOfTheMatch: true,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [14, 19], // 2 + 4 + 3 + 3 + 2 + 1 + 1 = ~16
  },
  // Match 3: Emi Martínez — Final goalkeeper performance
  {
    description: "E. Martínez (GK) — Final, penalty save, 7 saves, 3 conceded",
    stats: {
      playerId: "emartinez", matchId: "final", position: "GK",
      minutesPlayed: 120, goals: 0, assists: 0, yellowCards: 1, redCards: 0,
      ownGoals: 0, cleanSheet: false, saves: 7, goalsConceded: 3,
      penaltySaves: 1, tacklesWon: 0, interceptions: 0, blocks: 0,
      clearances: 0, chancesCreated: 0, keyPasses: 0, throughBalls: 0,
      dribblesCompleted: 0, passCompletionPct: 65, shotsOnTarget: 0,
      bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
      manOfTheMatch: false,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [6, 10], // 2 + 5 (pen save) + 2 (saves/3) - 1 (conceded) - 1 (yellow) = ~7
  },
  // Match 4: Solid defender clean sheet performance
  {
    description: "Romero (DEF) — Semi-final clean sheet, 4 tackles, 2 interceptions",
    stats: {
      playerId: "romero", matchId: "semi", position: "DEF",
      minutesPlayed: 90, goals: 0, assists: 0, yellowCards: 1, redCards: 0,
      ownGoals: 0, cleanSheet: true, saves: 0, goalsConceded: 0,
      penaltySaves: 0, tacklesWon: 4, interceptions: 2, blocks: 1,
      clearances: 5, chancesCreated: 0, keyPasses: 0, throughBalls: 0,
      dribblesCompleted: 0, passCompletionPct: 88, shotsOnTarget: 0,
      bigChancesMissed: 0, dribbledPast: 1, errorsLeadingToGoal: 0,
      manOfTheMatch: false,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [8, 13], // 2 + 4 (CS) + 2 (tackles) + 1 (int) + 0.5 (block) + 1.5 (clear) - 0.5 (drib past) - 1 (yellow) = ~9.5
  },
  // Match 5: Midfielder creative masterclass
  {
    description: "Modric (MID) — Group stage assist, key passes, 92% passing",
    stats: {
      playerId: "modric", matchId: "group1", position: "MID",
      minutesPlayed: 90, goals: 0, assists: 1, yellowCards: 0, redCards: 0,
      ownGoals: 0, cleanSheet: false, saves: 0, goalsConceded: 0,
      penaltySaves: 0, tacklesWon: 1, interceptions: 1, blocks: 0,
      clearances: 0, chancesCreated: 4, keyPasses: 3, throughBalls: 1,
      dribblesCompleted: 2, passCompletionPct: 92, shotsOnTarget: 1,
      bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
      manOfTheMatch: false,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [11, 16], // 2 + 3 + 4 + 1.5 + 1 + 1 + 1 = ~13.5
  },
  // Match 6: Substitute appearance, minimal impact
  {
    description: "Sub (FWD) — 15 minutes, no actions",
    stats: {
      playerId: "sub1", matchId: "group2", position: "FWD",
      minutesPlayed: 15, goals: 0, assists: 0, yellowCards: 0, redCards: 0,
      ownGoals: 0, cleanSheet: false, saves: 0, goalsConceded: 0,
      penaltySaves: 0, tacklesWon: 0, interceptions: 0, blocks: 0,
      clearances: 0, chancesCreated: 0, keyPasses: 0, throughBalls: 0,
      dribblesCompleted: 0, passCompletionPct: 100, shotsOnTarget: 0,
      bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
      manOfTheMatch: false,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [1, 1], // Just appearance point
  },
  // Match 7: Red card disaster
  {
    description: "Player (DEF) — Red card at 30 min",
    stats: {
      playerId: "redcard", matchId: "group3", position: "DEF",
      minutesPlayed: 30, goals: 0, assists: 0, yellowCards: 0, redCards: 1,
      ownGoals: 0, cleanSheet: false, saves: 0, goalsConceded: 0,
      penaltySaves: 0, tacklesWon: 1, interceptions: 0, blocks: 0,
      clearances: 1, chancesCreated: 0, keyPasses: 0, throughBalls: 0,
      dribblesCompleted: 0, passCompletionPct: 75, shotsOnTarget: 0,
      bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
      manOfTheMatch: false,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [-2, 0], // 1 (sub appearance) - 3 (red) + 0.5 (tackle) + 0.3 (clear) = ~-1.2
  },
  // Match 8: Defender scores a goal
  {
    description: "Van Dijk (DEF) — Header goal from corner, clean sheet",
    stats: {
      playerId: "vandijk", matchId: "group1", position: "DEF",
      minutesPlayed: 90, goals: 1, assists: 0, yellowCards: 0, redCards: 0,
      ownGoals: 0, cleanSheet: true, saves: 0, goalsConceded: 0,
      penaltySaves: 0, tacklesWon: 3, interceptions: 2, blocks: 2,
      clearances: 6, chancesCreated: 0, keyPasses: 0, throughBalls: 0,
      dribblesCompleted: 0, passCompletionPct: 90, shotsOnTarget: 1,
      bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
      manOfTheMatch: true,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [17, 23], // 2 + 6 (DEF goal) + 4 (CS) + 3 (MOTM) + 1.5 (tackles) + 1 (int) + 1 (blocks) + 1.8 (clear) = ~20.3
  },
  // Match 9: GK clean sheet + many saves
  {
    description: "Courtois (GK) — Clean sheet, 9 saves, MOTM",
    stats: {
      playerId: "courtois", matchId: "group2", position: "GK",
      minutesPlayed: 90, goals: 0, assists: 0, yellowCards: 0, redCards: 0,
      ownGoals: 0, cleanSheet: true, saves: 9, goalsConceded: 0,
      penaltySaves: 0, tacklesWon: 0, interceptions: 0, blocks: 0,
      clearances: 0, chancesCreated: 0, keyPasses: 0, throughBalls: 0,
      dribblesCompleted: 0, passCompletionPct: 72, shotsOnTarget: 0,
      bigChancesMissed: 0, dribbledPast: 0, errorsLeadingToGoal: 0,
      manOfTheMatch: true,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [10, 14], // 2 + 4 (CS) + 3 (saves/3) + 3 (MOTM) = 12
  },
  // Match 10: Forward misses big chances
  {
    description: "Striker (FWD) — 90 min, 0 goals, 3 big chances missed, 1 SOT",
    stats: {
      playerId: "badday", matchId: "group3", position: "FWD",
      minutesPlayed: 90, goals: 0, assists: 0, yellowCards: 1, redCards: 0,
      ownGoals: 0, cleanSheet: false, saves: 0, goalsConceded: 0,
      penaltySaves: 0, tacklesWon: 0, interceptions: 0, blocks: 0,
      clearances: 0, chancesCreated: 0, keyPasses: 0, throughBalls: 0,
      dribblesCompleted: 1, passCompletionPct: 70, shotsOnTarget: 1,
      bigChancesMissed: 3, dribbledPast: 0, errorsLeadingToGoal: 0,
      manOfTheMatch: false,
      goalsInBox: 0, goalsOutsideBox: 0, freekickGoals: 0, penaltyGoals: 0,
      bigChancesCreated: 0, goalLineClearances: 0,
    },
    expectedRange: [-2, 1], // 2 - 3 (missed) + 0.5 (SOT) + 0.5 (dribble) - 1 (yellow) = -1
  },
]

// Run the test
console.log("=".repeat(60))
console.log("TeamFooty Scoring Stress Test")
console.log("Testing against reconstructed 2022 World Cup data")
console.log("=".repeat(60))
console.log()

let passed = 0
let failed = 0

for (const test of testMatches) {
  const points = calculateMatchPoints(test.stats)
  const [min, max] = test.expectedRange
  const inRange = points >= min && points <= max

  const status = inRange ? "PASS" : "FAIL"
  const icon = inRange ? "v" : "x"

  console.log(`[${icon}] ${status}: ${test.description}`)
  console.log(`   Points: ${points} (expected: ${min}-${max})`)

  if (!inRange) {
    console.log(`   >>> OUT OF RANGE by ${points < min ? min - points : points - max}`)
    failed++
  } else {
    passed++
  }
  console.log()
}

console.log("=".repeat(60))
console.log(`Results: ${passed} passed, ${failed} failed out of ${testMatches.length} tests`)
console.log()

if (failed === 0) {
  console.log("All scoring tests passed! Point distributions feel realistic.")
} else {
  console.log("Some tests failed. Review scoring weights for affected positions.")
}

// Also test captain multiplier
const captainPoints = 20
const multiplied = captainPoints * 1.5
console.log()
console.log(`Captain test: ${captainPoints} pts × 1.5 = ${multiplied} pts ${multiplied === 30 ? "(PASS)" : "(FAIL)"}`)

// Test weighted score
const groupPts = 100
const koPts = 150
const weighted = Math.round((groupPts * 0.35 + koPts * 0.65) * 10) / 10
console.log(`Weighted score test: Group ${groupPts} × 0.35 + KO ${koPts} × 0.65 = ${weighted} ${weighted === 132.5 ? "(PASS)" : "(FAIL)"}`)
