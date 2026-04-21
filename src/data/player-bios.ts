// Player bios + fun facts.
//
// Keyed on the canonical Player.id from src/data/players.ts. Opt-in —
// players without an entry here simply don't show a "Story" section in
// the composite modal. Full coverage of all 30 World Class players;
// Elite / First Team / Squad Player bios remain optional expansion work
// (not launch-critical).
//
// Style guide: 2-3 sentence bio, fan-accessible voice, no specific
// match dates (stale quickly). Fun facts are trivia-grade — a casual
// fan would recognize the player better after reading them.

export interface PlayerBio {
  bio: string
  funFacts: string[]
}

export const PLAYER_BIOS: Record<string, PlayerBio> = {
  // ---- Forwards ----
  "e-fwd-1": {
    bio: "France's generational talent. Blistering pace, two-footed finishing, and a habit of scoring in finals. The youngest player to score in a World Cup final since Pelé, and not done yet.",
    funFacts: [
      "Scored a hat-trick in the 2022 World Cup final — and still lost.",
      "His left foot is officially listed as his weaker foot. Nobody believes it.",
    ],
  },
  "e-fwd-2": {
    bio: "A 6'4\" goal machine who treats the penalty area like a personal workspace. Erling Haaland punishes defences that dare give him half a yard — left foot, right foot, head, doesn't care.",
    funFacts: [
      "His father Alf-Inge was also a Premier League footballer.",
      "Broke the Premier League single-season scoring record in his debut year.",
    ],
  },
  "e-fwd-3": {
    bio: "Brazil's heir apparent. Left-footed chaos down the wing, stepovers into highlight-reel finishes. The Bernabéu roars every time he touches the ball.",
    funFacts: [
      "Was signed by Real Madrid at 16 — left his Flamengo kit signed \"até logo\" (see you soon).",
      "Has his own dance routine for every goal, choreographed at home.",
    ],
  },
  "e-fwd-4": {
    bio: "The GOAT. Eight Ballons d'Or, a World Cup, and a career that rewrote football's ceiling. Every touch is a threat, every pass a little poem.",
    funFacts: [
      "Got his first PSG contract written on a napkin because no paper was nearby. Not true — but the legend persists.",
      "Took growth hormone treatment as a kid. Turned out fine.",
    ],
  },
  "e-fwd-5": {
    bio: "Egypt's king. Mohamed Salah has rewritten what a right-winger can be — cut-inside, left-foot curlers, and 20+ goals a season for a decade at Liverpool.",
    funFacts: [
      "Converted from a raw winger to one of the best finishers in football during his Roma year.",
      "Funded a new school, water system, and hospital wing in his home town of Nagrig.",
    ],
  },
  "e-fwd-6": {
    bio: "England's captain and record scorer. Harry Kane is the complete number nine — physical in the box, a deep-lying playmaker outside it, and a set-piece threat with either foot.",
    funFacts: [
      "Was released from Arsenal's youth academy as a kid for being \"chubby\".",
      "Overtook Wayne Rooney as England's all-time top scorer in 2023.",
    ],
  },
  "e-fwd-7": {
    bio: "Homegrown Arsenal winger who plays with the calm of a man ten years older. Bukayo Saka carries the Gunners' attack and England's right flank.",
    funFacts: [
      "Grew up a few miles from Arsenal's academy.",
      "Missed the decisive penalty at Euro 2020. Came back to start the next tournament as a team leader.",
    ],
  },
  "e-fwd-9": {
    bio: "Argentina's reliable finisher. Lautaro Martínez hunts space in the six-yard box like few others — and his partnership with Messi in international finals speaks for itself.",
    funFacts: [
      "Led the 2022 Copa América in scoring, the tournament Argentina went on to win.",
      "His nickname \"El Toro\" (The Bull) came from his dad and stuck.",
    ],
  },
  "e-fwd-8": {
    bio: "England's Premier League Player of the Year. Phil Foden can drop a defence-splitting pass, cut in from the left and curl a finish, or drift into the 10 and run the game — City use him everywhere for a reason.",
    funFacts: [
      "Joined Manchester City's academy at age 4 — never played for another club.",
      "Has a tattoo of his first-ever Premier League goal with the exact pitch coordinates.",
    ],
  },
  "e-fwd-10": {
    bio: "Argentina's pressing machine. Julián Álvarez scores, assists, and runs channels for 95 minutes — and did all three alongside Messi on the way to a World Cup and a Copa América.",
    funFacts: [
      "Nicknamed \"La Araña\" (The Spider) for how he tangles defenders in the press.",
      "Scored in both the World Cup semifinal and final at age 22.",
    ],
  },

  // ---- Midfielders ----
  "e-mid-1": {
    bio: "England's 20-year-old inheritance. Jude Bellingham bosses midfields he has no business bossing at his age — goals, assists, defensive work, captain's energy.",
    funFacts: [
      "Birmingham City retired his #22 shirt when he left for Dortmund at 17.",
      "First England player to score in his debut World Cup match since 1986.",
    ],
  },
  "e-mid-2": {
    bio: "The best passer of his generation. Kevin De Bruyne can hit any line, any weight, any foot — and when he's healthy, Belgium and City look unplayable.",
    funFacts: [
      "Famously flopped at Chelsea as a teenager before becoming one of the world's best at Manchester City.",
      "His assist totals sit alongside career scorers'.",
    ],
  },
  "e-mid-3": {
    bio: "Spain's midfield metronome. Pedri reads the game two passes ahead of everyone else — possession, rhythm, final-third entries, all from a 22-year-old who looks 17.",
    funFacts: [
      "Played 73 matches in his first Barcelona season — a workload that sidelined him with fatigue injuries.",
      "Won the Kopa Trophy (best U-21 player in the world) before he'd been a pro for two years.",
    ],
  },
  "e-mid-4": {
    bio: "Germany's creative heart. Florian Wirtz ran the Leverkusen side that won the Bundesliga unbeaten — left foot, right foot, inside or outside the box, the ball always goes where he wants.",
    funFacts: [
      "Came back from a full ACL tear before his 20th birthday and didn't lose a step.",
      "Family affair: his brother plays pro too, and his sister turned out for Germany's youth teams.",
    ],
  },
  "e-mid-5": {
    bio: "Arsenal's captain and Norway's 10. Martin Ødegaard takes a mid-table Arsenal and turns them into title chasers — short incisive passing, late runs into the box, calm on the armband.",
    funFacts: [
      "Was the youngest player to debut in a senior Norway international — 15 years, 253 days.",
      "Real Madrid signed him at 16 and loaned him out four times before he finally found a home at Arsenal.",
    ],
  },
  "e-mid-6": {
    bio: "Portugal's engine since 2020. Bruno Fernandes lives between the lines — penalty-box arrivals, whipped set pieces, and a shot from distance that turned United from chaos into Cup contenders.",
    funFacts: [
      "Scored or assisted in every competition he played in his first full United season.",
      "Wears the number 8 in tribute to Paul Scholes, his boyhood hero.",
    ],
  },
  "e-mid-7": {
    bio: "The face of Spain's next generation. Lamine Yamal turned 17 mid-Euro and played like he'd been there for a decade. Fast, fearless, one of the most exciting right-wingers on Earth.",
    funFacts: [
      "Was famously bathed as a baby by Messi in a charity photo shoot years before Barça signed him.",
      "Became the youngest player and goalscorer in European Championship history at Euro 2024.",
    ],
  },
  "e-mid-8": {
    bio: "Germany's dribbler-in-chief. Jamal Musiala glides past defenders in tight spaces — three left-to-right touches and he's in the box before you've planted your foot.",
    funFacts: [
      "Moved to England at age 7 and came through Chelsea's academy before returning to Bayern.",
      "Picked Germany over England at international level — a decision the FA is still a little upset about.",
    ],
  },
  "e-mid-9": {
    bio: "2024's Ballon d'Or winner. Rodri is the quiet engine of Manchester City and Spain — positional reads, ball retention, and a knack for scoring knockout-stage winners.",
    funFacts: [
      "Finished a law degree while playing at the top level.",
      "Hadn't lost a club match in over a year until a 2024 knee injury broke the streak.",
    ],
  },
  "e-mid-10": {
    bio: "Uruguay's box-to-box missile. Federico Valverde covers every blade of grass for Real Madrid, and when he plants his right foot from 25 yards, keepers just wave at it.",
    funFacts: [
      "Uruguay's national team debut came at 18 — he played every minute of their 2022 World Cup.",
      "Nicknamed \"Halcón\" (The Falcon) for his relentless counter-press.",
    ],
  },

  // ---- Defenders ----
  "e-def-1": {
    bio: "The defender every attack has to account for. Virgil van Dijk wins everything in the air, reads the line, and can drop a 60-yard pass on demand.",
    funFacts: [
      "Was a dishwasher at Bristol restaurants while playing for Groningen's youth team.",
      "Won PFA Player of the Year as a centre-back — a rare defender to take the top individual English award.",
    ],
  },
  "e-def-2": {
    bio: "Portugal's shield. Rúben Dias is the defender who kills attacks before they start — positional, aerial, and the voice that organises Manchester City's back line.",
    funFacts: [
      "Won the Premier League Player of the Season in his first City campaign — unheard of for a defender.",
      "Grew up a Benfica fan and captained the club before moving to England.",
    ],
  },
  "e-def-3": {
    bio: "Arsenal's tower. William Saliba spent three years loaned out of the club that bought him before finally taking the shirt — and became one of the best centre-backs in the world within a season.",
    funFacts: [
      "Didn't play a single Premier League minute for Arsenal in his first three years at the club.",
      "His composure on the ball is such that Arsenal's build-up goes through him, not around him.",
    ],
  },
  "e-def-4": {
    bio: "Germany's enforcer. Antonio Rüdiger makes the kind of last-ditch blocks that win Champions League knockouts — and at Real Madrid, he's turned himself into a big-occasion specialist.",
    funFacts: [
      "Won the Champions League with both Chelsea and Real Madrid.",
      "Has the focus-stare celebration down to a meme — fans call it \"the Rüdiger stance\".",
    ],
  },
  "e-def-5": {
    bio: "Croatia's modern defender. Joško Gvardiol slots across the back line or wide left, carries the ball into midfield, and defends like a throwback when he has to.",
    funFacts: [
      "Wore a protective face mask at the 2022 World Cup after breaking his nose weeks before — kept it as a signature look.",
      "Scored RB Leipzig's goal of the season from his own half before moving to City.",
    ],
  },
  "e-def-6": {
    bio: "England's crossing wizard. Trent Alexander-Arnold's right foot has more assists than most midfielders — Liverpool's set-piece takers might as well be a one-man act.",
    funFacts: [
      "Played as a midfielder in Liverpool's academy before Klopp converted him to right-back.",
      "Once completed a corner routine so fast that the opposing keeper was mid-drink of water.",
    ],
  },
  "e-def-7": {
    bio: "Morocco's rocket. Achraf Hakimi attacks more than he defends — and at PSG, that's a feature not a bug. The engine of Morocco's historic 2022 semifinal run.",
    funFacts: [
      "Started at Real Madrid's academy before making his name at Dortmund and Inter.",
      "Morocco beat Spain, his childhood-neighbor national team, in the 2022 Round of 16.",
    ],
  },

  // ---- Goalkeepers ----
  "e-gk-1": {
    bio: "Belgium's 6'6\" wall. Thibaut Courtois plays the penalty area from the back post to the front — and on his biggest nights (Liverpool in the 2022 UCL final) he puts on the kind of shot-stopping clinic that wins trophies on its own.",
    funFacts: [
      "Made 9 saves in the 2022 Champions League final — the most by any keeper in a UCL final this century.",
      "Started his career at Genk, went to Atlético on loan, won La Liga there before he'd officially joined Chelsea.",
    ],
  },
  "e-gk-2": {
    bio: "Brazil's last line. Alisson Becker is the complete keeper — shot-stopping, distribution, command of his area, and the odd 95th-minute headed goal thrown in.",
    funFacts: [
      "Scored a stoppage-time winner for Liverpool vs West Brom in 2021 — a keeper's header from a corner.",
      "His older brother Muriel is also a professional goalkeeper.",
    ],
  },
  "e-gk-3": {
    bio: "Argentina's penalty specialist. Emiliano Martínez talked his way into Lionel Messi's World Cup story — and stopped the decisive penalty in the 2022 final.",
    funFacts: [
      "Lifted the 2022 Golden Glove and did an unrepeatable celebration with the trophy.",
      "Started his career on loan in the English second tier before breaking through at Aston Villa.",
    ],
  },
}

export function getPlayerBio(playerId: string): PlayerBio | null {
  return PLAYER_BIOS[playerId] ?? null
}

/** Stable-random fun fact for a given player+card pair. Same card always
 *  shows the same fact on reload — avoids flicker when the modal reopens. */
export function pickFunFact(playerId: string, seed: string): string | null {
  const entry = PLAYER_BIOS[playerId]
  if (!entry || entry.funFacts.length === 0) return null
  // Deterministic index from a simple hash of seed.
  let h = 0
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) | 0
  }
  const index = Math.abs(h) % entry.funFacts.length
  return entry.funFacts[index]
}
