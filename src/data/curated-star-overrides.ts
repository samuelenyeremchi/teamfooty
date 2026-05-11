// Curated player rating overrides — applied on top of the api-football
// seed when scripts/apply-star-overrides.ts runs. Use when bulk
// enrichment (sofifa scrape) is blocked or hasn't run yet.
//
// Why hand-curate: only ~30-50 players are recognizable enough that a
// wrong rating is jarring to users. Bench / rotation players inherit
// the heuristic rating from seed:api-football — close enough for
// practice mode and most users won't scrutinise.
//
// Key format: normalised player name (lowercase, diacritics stripped,
// dots/hyphens/apostrophes → spaces, whitespace collapsed). The
// applier normalises both sides so "Vinícius Júnior" matches
// "Vinicius Junior", "K. Mbappé" matches "Kylian Mbappe", etc.
//
// Source: EA FC 26 / FIFA 23-25 official ratings, lightly adjusted
// for current form. Best-effort — operator should override these as
// they see fit before launch.

export interface StarOverride {
  rating: number       // 1-99 overall
  // Optional 6-stat block. When omitted, the applier scales the
  // existing position-shaped placeholder stats up to the new rating.
  stats?: {
    pace: number
    shooting: number
    passing: number
    dribbling: number
    defending: number
    physical: number
  }
  // Optional shortName override — applied when the auto-derived
  // shortName (last token after suffix strip) reads wrong. Notable
  // cases: Brazilian players whose famous handle is the first name
  // (Vinicius, Neymar, Casemiro), or where api-football's full name
  // produces an ugly shortName.
  shortName?: string
}

/** Normalise a name to the same shape the applier uses for matching.
 *  Exported so tests / debug scripts can spot collisions. */
export function normalizeForOverride(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.\-']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

// Several entries appear twice — once under the full normalized name
// ("kylian mbappe") and once under the iconic single-token form
// ("mbappe"). api-football sometimes ships players as just their
// surname (especially globally-known stars), so both keys are
// needed to catch every variant. Ambiguous surnames (silva, dias,
// martinez, fernandes…) are NOT given single-token aliases — those
// stay full-name-only so we don't mis-rank a different player who
// happens to share the surname.
export const STAR_OVERRIDES: Record<string, StarOverride> = {
  // ===== Forwards =====
  "kylian mbappe":     { rating: 91, stats: { pace: 97, shooting: 90, passing: 80, dribbling: 92, defending: 36, physical: 78 } },
  "erling haaland":    { rating: 91, stats: { pace: 89, shooting: 94, passing: 65, dribbling: 80, defending: 45, physical: 88 } },
  "vinicius junior":   { rating: 90, shortName: "Vinicius",  stats: { pace: 95, shooting: 86, passing: 78, dribbling: 91, defending: 29, physical: 68 } },
  "vinicius jr":       { rating: 90, shortName: "Vinicius",  stats: { pace: 95, shooting: 86, passing: 78, dribbling: 91, defending: 29, physical: 68 } },
  "lionel messi":      { rating: 88, stats: { pace: 78, shooting: 87, passing: 90, dribbling: 93, defending: 33, physical: 64 } },
  "harry kane":        { rating: 90, stats: { pace: 70, shooting: 93, passing: 82, dribbling: 81, defending: 50, physical: 84 } },
  "lautaro martinez":  { rating: 88, stats: { pace: 82, shooting: 89, passing: 73, dribbling: 84, defending: 35, physical: 79 } },
  "robert lewandowski":{ rating: 87, stats: { pace: 73, shooting: 91, passing: 74, dribbling: 84, defending: 41, physical: 81 } },
  "mohamed salah":     { rating: 89, stats: { pace: 89, shooting: 87, passing: 81, dribbling: 89, defending: 45, physical: 76 } },
  "sadio mane":        { rating: 85, stats: { pace: 88, shooting: 82, passing: 78, dribbling: 86, defending: 44, physical: 76 } },
  "victor osimhen":    { rating: 88, stats: { pace: 88, shooting: 88, passing: 70, dribbling: 80, defending: 40, physical: 84 } },
  "rafael leao":       { rating: 86, stats: { pace: 94, shooting: 80, passing: 73, dribbling: 87, defending: 32, physical: 76 } },
  "rafael leão":       { rating: 86, stats: { pace: 94, shooting: 80, passing: 73, dribbling: 87, defending: 32, physical: 76 } },
  "raphinha":          { rating: 86, stats: { pace: 87, shooting: 82, passing: 81, dribbling: 86, defending: 47, physical: 71 } },
  "rodrygo":           { rating: 85, stats: { pace: 88, shooting: 81, passing: 78, dribbling: 86, defending: 33, physical: 65 } },
  "cristiano ronaldo": { rating: 84, stats: { pace: 73, shooting: 90, passing: 73, dribbling: 81, defending: 35, physical: 75 } },
  "bukayo saka":       { rating: 87, stats: { pace: 86, shooting: 81, passing: 83, dribbling: 88, defending: 47, physical: 70 } },
  "phil foden":        { rating: 88, stats: { pace: 81, shooting: 82, passing: 86, dribbling: 89, defending: 50, physical: 65 } },
  "marcus rashford":   { rating: 83, stats: { pace: 90, shooting: 80, passing: 74, dribbling: 83, defending: 41, physical: 75 } },
  "lamine yamal":      { rating: 86, stats: { pace: 87, shooting: 79, passing: 81, dribbling: 89, defending: 36, physical: 64 } },
  "nico williams":     { rating: 84, stats: { pace: 92, shooting: 76, passing: 76, dribbling: 86, defending: 36, physical: 68 } },
  "khvicha kvaratskhelia": { rating: 86, stats: { pace: 87, shooting: 81, passing: 80, dribbling: 89, defending: 39, physical: 70 } },
  "antoine griezmann": { rating: 86, stats: { pace: 75, shooting: 84, passing: 86, dribbling: 86, defending: 56, physical: 67 } },
  "darwin nunez":      { rating: 81, stats: { pace: 88, shooting: 82, passing: 65, dribbling: 79, defending: 35, physical: 81 } },
  "alvaro morata":     { rating: 82, stats: { pace: 75, shooting: 84, passing: 70, dribbling: 78, defending: 40, physical: 80 } },

  // ===== Midfielders =====
  "kevin de bruyne":   { rating: 89, stats: { pace: 70, shooting: 86, passing: 93, dribbling: 87, defending: 64, physical: 74 } },
  "jude bellingham":   { rating: 90, stats: { pace: 80, shooting: 84, passing: 86, dribbling: 87, defending: 76, physical: 84 } },
  "rodri":             { rating: 91, stats: { pace: 60, shooting: 78, passing: 88, dribbling: 82, defending: 87, physical: 85 } },
  "pedri":             { rating: 88, stats: { pace: 75, shooting: 75, passing: 88, dribbling: 89, defending: 64, physical: 65 } },
  "gavi":              { rating: 84, stats: { pace: 77, shooting: 73, passing: 82, dribbling: 86, defending: 71, physical: 73 } },
  "federico valverde": { rating: 89, stats: { pace: 84, shooting: 84, passing: 85, dribbling: 82, defending: 79, physical: 86 } },
  "bruno fernandes":   { rating: 88, stats: { pace: 73, shooting: 87, passing: 88, dribbling: 84, defending: 70, physical: 75 } },
  "bernardo silva":    { rating: 87, stats: { pace: 78, shooting: 79, passing: 86, dribbling: 89, defending: 67, physical: 65 } },
  "florian wirtz":     { rating: 87, stats: { pace: 80, shooting: 80, passing: 85, dribbling: 89, defending: 52, physical: 65 } },
  "jamal musiala":     { rating: 86, stats: { pace: 82, shooting: 78, passing: 82, dribbling: 89, defending: 53, physical: 65 } },
  "declan rice":       { rating: 86, stats: { pace: 73, shooting: 76, passing: 81, dribbling: 79, defending: 84, physical: 86 } },
  "ilkay gundogan":    { rating: 84, stats: { pace: 65, shooting: 80, passing: 86, dribbling: 84, defending: 70, physical: 70 } },
  "frenkie de jong":   { rating: 86, stats: { pace: 75, shooting: 73, passing: 86, dribbling: 88, defending: 76, physical: 76 } },
  "luka modric":       { rating: 84, stats: { pace: 68, shooting: 77, passing: 88, dribbling: 87, defending: 70, physical: 65 } },
  "joshua kimmich":    { rating: 87, stats: { pace: 72, shooting: 78, passing: 88, dribbling: 80, defending: 84, physical: 76 } },

  // ===== Defenders =====
  "virgil van dijk":   { rating: 89, stats: { pace: 73, shooting: 60, passing: 73, dribbling: 73, defending: 91, physical: 88 } },
  "ruben dias":        { rating: 89, stats: { pace: 65, shooting: 40, passing: 75, dribbling: 71, defending: 90, physical: 87 } },
  "william saliba":    { rating: 86, stats: { pace: 84, shooting: 45, passing: 71, dribbling: 73, defending: 87, physical: 86 } },
  "antonio rudiger":   { rating: 87, stats: { pace: 82, shooting: 40, passing: 72, dribbling: 72, defending: 88, physical: 86 } },
  "achraf hakimi":     { rating: 87, stats: { pace: 91, shooting: 76, passing: 82, dribbling: 85, defending: 81, physical: 75 } },
  "joao cancelo":      { rating: 86, stats: { pace: 86, shooting: 73, passing: 85, dribbling: 87, defending: 78, physical: 70 } },
  "theo hernandez":    { rating: 85, stats: { pace: 91, shooting: 74, passing: 79, dribbling: 81, defending: 81, physical: 80 } },
  "alphonso davies":   { rating: 84, stats: { pace: 96, shooting: 70, passing: 76, dribbling: 84, defending: 78, physical: 75 } },
  "marquinhos":        { rating: 86, stats: { pace: 78, shooting: 47, passing: 78, dribbling: 72, defending: 87, physical: 79 } },
  "kyle walker":       { rating: 83, stats: { pace: 90, shooting: 55, passing: 73, dribbling: 73, defending: 81, physical: 79 } },

  // ===== Goalkeepers =====
  // GK stats: pace=diving, shooting=handling, passing=kicking,
  // dribbling=reflexes, defending=speed, physical=positioning.
  "thibaut courtois":  { rating: 90, stats: { pace: 88, shooting: 86, passing: 80, dribbling: 90, defending: 55, physical: 92 } },
  "alisson becker":    { rating: 89, stats: { pace: 86, shooting: 84, passing: 88, dribbling: 89, defending: 54, physical: 89 } },
  "alisson":           { rating: 89, stats: { pace: 86, shooting: 84, passing: 88, dribbling: 89, defending: 54, physical: 89 } },
  "emiliano martinez": { rating: 88, stats: { pace: 86, shooting: 83, passing: 75, dribbling: 89, defending: 54, physical: 88 } },
  "marc-andre ter stegen": { rating: 87, stats: { pace: 86, shooting: 84, passing: 88, dribbling: 88, defending: 50, physical: 88 } },
  "jordan pickford":   { rating: 84, stats: { pace: 82, shooting: 81, passing: 78, dribbling: 86, defending: 48, physical: 84 } },
  "manuel neuer":      { rating: 86, stats: { pace: 86, shooting: 82, passing: 91, dribbling: 88, defending: 60, physical: 86 } },
  "diogo costa":       { rating: 85, stats: { pace: 84, shooting: 82, passing: 79, dribbling: 88, defending: 50, physical: 84 } },

  // ===== BRAZIL =====
  "ederson":           { rating: 88 },
  "casemiro":          { rating: 82 },
  "bruno guimaraes":   { rating: 84 },
  "militao":           { rating: 84 },
  "eder militao":      { rating: 84 },
  "gabriel magalhaes": { rating: 84 },
  "neymar":            { rating: 85 },
  "lucas paqueta":     { rating: 81 },
  "endrick":           { rating: 79 },
  "antony":            { rating: 76 },
  "joelinton":         { rating: 79 },

  // ===== ARGENTINA =====
  "julian alvarez":    { rating: 86 },
  "enzo fernandez":    { rating: 84 },
  "alexis mac allister": { rating: 84 },
  "rodrigo de paul":   { rating: 83 },
  "lisandro martinez": { rating: 84 },
  "cristian romero":   { rating: 84 },
  "cuti romero":       { rating: 84 },
  "nicolas tagliafico": { rating: 79 },
  "leandro paredes":   { rating: 79 },
  "giovani lo celso":  { rating: 78 },

  // ===== FRANCE =====
  "mike maignan":      { rating: 86 },
  "ousmane dembele":   { rating: 86 },
  "eduardo camavinga": { rating: 83 },
  "aurelien tchouameni": { rating: 84 },
  "tchouameni":        { rating: 84 },
  "adrien rabiot":     { rating: 82 },
  "ibrahima konate":   { rating: 82 },
  "konate":            { rating: 82 },
  "bradley barcola":   { rating: 81 },
  "marcus thuram":     { rating: 82 },
  "jules kounde":      { rating: 82 },
  "kounde":            { rating: 82 },

  // ===== SPAIN =====
  "unai simon":        { rating: 84 },
  "dani carvajal":     { rating: 86 },
  "carvajal":          { rating: 86 },
  "robin le normand":  { rating: 81 },
  "dani olmo":         { rating: 84 },
  "mikel merino":      { rating: 82 },
  "fabian ruiz":       { rating: 84 },
  "alejandro grimaldo": { rating: 82 },
  "mikel oyarzabal":   { rating: 82 },

  // ===== ENGLAND =====
  "cole palmer":       { rating: 86 },
  "john stones":       { rating: 84 },
  "kobbie mainoo":     { rating: 80 },
  "marc guehi":        { rating: 81 },
  "trent alexander-arnold": { rating: 84 },
  "alexander-arnold":  { rating: 84 },
  "jordan henderson":  { rating: 76 },
  "morgan rogers":     { rating: 78 },
  "anthony gordon":    { rating: 80 },
  "ezri konsa":        { rating: 79 },
  "levi colwill":      { rating: 80 },
  "harry maguire":     { rating: 78 },
  "ollie watkins":     { rating: 81 },

  // ===== GERMANY =====
  "kai havertz":       { rating: 84 },
  "leon goretzka":     { rating: 81 },
  "jonathan tah":      { rating: 82 },
  "leroy sane":        { rating: 84 },
  "serge gnabry":      { rating: 81 },
  "robert andrich":    { rating: 79 },
  "nico schlotterbeck": { rating: 81 },
  "pascal gross":      { rating: 79 },
  "deniz undav":       { rating: 80 },

  // ===== PORTUGAL =====
  "diogo jota":        { rating: 84 },
  "pedro neto":        { rating: 81 },
  "vitinha":           { rating: 84 },
  "joao felix":        { rating: 80 },
  "joao palhinha":     { rating: 82 },
  "palhinha":          { rating: 82 },
  "nuno mendes":       { rating: 83 },
  "pepe":              { rating: 78 },
  "antonio silva":     { rating: 79 },
  "francisco conceicao": { rating: 79 },
  "goncalo ramos":     { rating: 80 },
  "pedro goncalves":   { rating: 80 },

  // ===== NETHERLANDS =====
  "memphis depay":     { rating: 82 },
  "xavi simons":       { rating: 84 },
  "cody gakpo":        { rating: 83 },
  "tijjani reijnders": { rating: 84 },
  "denzel dumfries":   { rating: 82 },
  "nathan ake":        { rating: 83 },
  "justin kluivert":   { rating: 79 },
  "bart verbruggen":   { rating: 79 },
  "stefan de vrij":    { rating: 81 },
  "joey veerman":      { rating: 78 },
  "ryan gravenberch":  { rating: 82 },
  "gravenberch":       { rating: 82 },

  // ===== UNITED STATES =====
  "christian pulisic": { rating: 84 },
  "pulisic":           { rating: 84 },
  "weston mckennie":   { rating: 80 },
  "mckennie":          { rating: 80 },
  "tyler adams":       { rating: 80 },
  "yunus musah":       { rating: 79 },
  "musah":             { rating: 79 },
  "folarin balogun":   { rating: 79 },
  "balogun":           { rating: 79 },
  "antonee robinson":  { rating: 80 },
  "tim weah":          { rating: 78 },
  "matt turner":       { rating: 78 },
  "sergino dest":      { rating: 79 },
  "tim ream":          { rating: 76 },
  "chris richards":    { rating: 78 },

  // ===== MEXICO =====
  "edson alvarez":     { rating: 81 },
  "hirving lozano":    { rating: 79 },
  "raul jimenez":      { rating: 79 },
  "santiago gimenez":  { rating: 81 },
  "guillermo ochoa":   { rating: 76 },
  "ochoa":             { rating: 76 },
  "cesar montes":      { rating: 78 },
  "luis chavez":       { rating: 77 },
  "orbelin pineda":    { rating: 76 },
  "luis romo":         { rating: 76 },

  // ===== CANADA =====
  "jonathan david":    { rating: 83 },
  "stephen eustaquio": { rating: 79 },
  "eustaquio":         { rating: 79 },
  "tajon buchanan":    { rating: 78 },
  "cyle larin":        { rating: 76 },
  "jonathan osorio":   { rating: 74 },

  // ===== URUGUAY =====
  "jose gimenez":      { rating: 84 },
  "ronald araujo":     { rating: 85 },
  "manuel ugarte":     { rating: 81 },
  "rodrigo bentancur": { rating: 81 },
  "bentancur":         { rating: 81 },
  "maxi araujo":       { rating: 78 },
  "facundo pellistri": { rating: 76 },

  // ===== COLOMBIA =====
  "luis diaz":         { rating: 86 },
  "james rodriguez":   { rating: 81 },
  "rodriguez":         { rating: 81 },
  "davinson sanchez":  { rating: 80 },
  "jhon duran":        { rating: 78 },
  "daniel munoz":      { rating: 78 },
  "richard rios":      { rating: 79 },
  "jefferson lerma":   { rating: 77 },
  "rafael santos borre": { rating: 75 },
  "camilo vargas":     { rating: 76 },

  // ===== ECUADOR =====
  "moises caicedo":    { rating: 86 },
  "caicedo":           { rating: 86 },
  "pervis estupinan":  { rating: 80 },
  "estupinan":         { rating: 80 },
  "piero hincapie":    { rating: 81 },
  "hincapie":          { rating: 81 },
  "enner valencia":    { rating: 78 },
  "kendry paez":       { rating: 76 },
  "hernan galindez":   { rating: 75 },

  // ===== PARAGUAY =====
  "gustavo gomez":     { rating: 80 },
  "miguel almiron":    { rating: 78 },
  "almiron":           { rating: 78 },
  "julio enciso":      { rating: 78 },
  "enciso":            { rating: 78 },
  "junior alonso":     { rating: 76 },
  "antony silva":      { rating: 73 },

  // ===== CROATIA =====
  "josko gvardiol":    { rating: 84 },
  "gvardiol":          { rating: 84 },
  "mateo kovacic":     { rating: 82 },
  "kovacic":           { rating: 82 },
  "ivan perisic":      { rating: 80 },
  "perisic":           { rating: 80 },
  "marcelo brozovic":  { rating: 80 },
  "brozovic":          { rating: 80 },
  "mario pasalic":     { rating: 79 },
  "andrej kramaric":   { rating: 79 },
  "luka sucic":        { rating: 76 },
  "borna sosa":        { rating: 77 },
  "dominik livakovic": { rating: 79 },

  // ===== CZECHIA =====
  "patrik schick":     { rating: 80 },
  "schick":            { rating: 80 },
  "tomas soucek":      { rating: 80 },
  "soucek":            { rating: 80 },
  "vladimir coufal":   { rating: 76 },
  "adam hlozek":       { rating: 76 },
  "hlozek":            { rating: 76 },
  "antonin barak":     { rating: 76 },
  "lukas provod":      { rating: 75 },

  // ===== NORWAY =====
  "martin odegaard":   { rating: 86 },
  "odegaard":          { rating: 86 },
  "alexander sorloth": { rating: 81 },
  "sorloth":           { rating: 81 },
  "antonio nusa":      { rating: 78 },
  "kristoffer ajer":   { rating: 77 },
  "sander berge":      { rating: 76 },
  "morten thorsby":    { rating: 75 },
  "fredrik aursnes":   { rating: 76 },

  // ===== SCOTLAND =====
  "andy robertson":    { rating: 84 },
  "robertson":         { rating: 84 },
  "scott mctominay":   { rating: 82 },
  "mctominay":         { rating: 82 },
  "john mcginn":       { rating: 80 },
  "mcginn":            { rating: 80 },
  "kieran tierney":    { rating: 79 },
  "tierney":           { rating: 79 },
  "billy gilmour":     { rating: 76 },
  "gilmour":           { rating: 76 },
  "lewis ferguson":    { rating: 77 },
  "angus gunn":        { rating: 75 },
  "ben doak":          { rating: 76 },

  // ===== SWEDEN =====
  "alexander isak":    { rating: 86 },
  "isak":              { rating: 86 },
  "viktor gyokeres":   { rating: 85 },
  "gyokeres":          { rating: 85 },
  "anthony elanga":    { rating: 79 },
  "elanga":            { rating: 79 },
  "dejan kulusevski":  { rating: 81 },
  "kulusevski":        { rating: 81 },
  "emil forsberg":     { rating: 78 },
  "lucas bergvall":    { rating: 76 },
  "jens cajuste":      { rating: 76 },

  // ===== SWITZERLAND =====
  "granit xhaka":      { rating: 82 },
  "xhaka":             { rating: 82 },
  "manuel akanji":     { rating: 83 },
  "akanji":            { rating: 83 },
  "yann sommer":       { rating: 82 },
  "sommer":            { rating: 82 },
  "breel embolo":      { rating: 79 },
  "embolo":            { rating: 79 },
  "xherdan shaqiri":   { rating: 77 },
  "shaqiri":           { rating: 77 },
  "ricardo rodriguez": { rating: 77 },
  "fabian schar":      { rating: 80 },
  "remo freuler":      { rating: 78 },

  // ===== TÜRKIYE =====
  "hakan calhanoglu":  { rating: 85 },
  "calhanoglu":        { rating: 85 },
  "arda guler":        { rating: 81 },
  "guler":             { rating: 81 },
  "kenan yildiz":      { rating: 80 },
  "yildiz":            { rating: 80 },
  "merih demiral":     { rating: 80 },
  "demiral":           { rating: 80 },
  "kerem akturkoglu":  { rating: 77 },
  "mert muldur":       { rating: 76 },
  "ferdi kadioglu":    { rating: 79 },
  "kadioglu":          { rating: 79 },
  "ugurcan cakir":     { rating: 79 },

  // ===== AUSTRIA =====
  "david alaba":       { rating: 84 },
  "alaba":             { rating: 84 },
  "marko arnautovic":  { rating: 78 },
  "arnautovic":        { rating: 78 },
  "marcel sabitzer":   { rating: 81 },
  "sabitzer":          { rating: 81 },
  "konrad laimer":     { rating: 81 },
  "laimer":            { rating: 81 },
  "christoph baumgartner": { rating: 79 },
  "baumgartner":       { rating: 79 },
  "stefan posch":      { rating: 78 },
  "patrick wimmer":    { rating: 76 },
  "patrick pentz":     { rating: 76 },

  // ===== BELGIUM =====
  "romelu lukaku":     { rating: 84 },
  "lukaku":            { rating: 84 },
  "jeremy doku":       { rating: 81 },
  "doku":              { rating: 81 },
  "youri tielemans":   { rating: 80 },
  "tielemans":         { rating: 80 },
  "amadou onana":      { rating: 81 },
  "onana":             { rating: 81 },
  "timothy castagne":  { rating: 79 },
  "castagne":          { rating: 79 },
  "yannick carrasco":  { rating: 79 },
  "carrasco":          { rating: 79 },
  "alexis saelemaekers": { rating: 78 },
  "wout faes":         { rating: 78 },
  "leandro trossard":  { rating: 80 },
  "trossard":          { rating: 80 },

  // ===== BOSNIA & HERZEGOVINA =====
  "edin dzeko":        { rating: 80 },
  "dzeko":             { rating: 80 },
  "sead kolasinac":    { rating: 76 },
  "kolasinac":         { rating: 76 },
  "miralem pjanic":    { rating: 76 },
  "pjanic":            { rating: 76 },
  "anel ahmedhodzic":  { rating: 78 },

  // ===== AUSTRALIA =====
  "mat ryan":          { rating: 78 },
  "aiden o neill":     { rating: 75 },
  "jackson irvine":    { rating: 76 },
  "irvine":            { rating: 76 },
  "riley mcgree":      { rating: 76 },
  "mitch duke":        { rating: 73 },

  // ===== IRAQ =====
  "aymen hussein":     { rating: 73 },
  "ali al-hamadi":     { rating: 73 },

  // ===== IRAN =====
  "mehdi taremi":      { rating: 82 },
  "taremi":            { rating: 82 },
  "sardar azmoun":     { rating: 78 },
  "azmoun":            { rating: 78 },
  "alireza jahanbakhsh": { rating: 74 },
  "ehsan hajsafi":     { rating: 72 },
  "saeid ezatolahi":   { rating: 72 },

  // ===== JAPAN =====
  "takefusa kubo":     { rating: 82 },
  "kubo":              { rating: 82 },
  "wataru endo":       { rating: 80 },
  "endo":              { rating: 80 },
  "daichi kamada":     { rating: 80 },
  "kamada":            { rating: 80 },
  "ritsu doan":        { rating: 79 },
  "doan":              { rating: 79 },
  "kaoru mitoma":      { rating: 82 },
  "mitoma":            { rating: 82 },
  "hidemasa morita":   { rating: 76 },
  "daizen maeda":      { rating: 77 },
  "maeda":             { rating: 77 },
  "takumi minamino":   { rating: 78 },
  "minamino":          { rating: 78 },
  "ko itakura":        { rating: 78 },
  "ayase ueda":        { rating: 76 },

  // ===== JORDAN =====
  "mousa al-tamari":   { rating: 78 },
  "al-tamari":         { rating: 78 },
  "yazan al-naimat":   { rating: 73 },

  // ===== QATAR =====
  "almoez ali":        { rating: 76 },
  "akram afif":        { rating: 78 },
  "afif":              { rating: 78 },
  "hassan al-haydos":  { rating: 73 },

  // ===== SAUDI ARABIA =====
  "salem al-dawsari":  { rating: 79 },
  "al-dawsari":        { rating: 79 },
  "mohamed kanno":     { rating: 75 },
  "ali al-bulayhi":    { rating: 74 },
  "mohamed al-owais":  { rating: 74 },

  // ===== SOUTH KOREA =====
  "son heung-min":     { rating: 86 },
  "heung-min son":     { rating: 86 },
  "son":               { rating: 86 },
  "kim min-jae":       { rating: 84 },
  "min-jae kim":       { rating: 84 },
  "lee kang-in":       { rating: 80 },
  "kang-in lee":       { rating: 80 },
  "hwang hee-chan":    { rating: 79 },
  "cho gue-sung":      { rating: 76 },
  "hwang in-beom":     { rating: 76 },
  "kim seung-gyu":     { rating: 76 },

  // ===== UZBEKISTAN =====
  "eldor shomurodov":  { rating: 75 },
  "shomurodov":        { rating: 75 },
  "abbosbek fayzullaev": { rating: 73 },

  // ===== ALGERIA =====
  "riyad mahrez":      { rating: 82 },
  "mahrez":            { rating: 82 },
  "ismael bennacer":   { rating: 79 },
  "bennacer":          { rating: 79 },
  "houssem aouar":     { rating: 78 },
  "aouar":             { rating: 78 },
  "aissa mandi":       { rating: 75 },
  "said benrahma":     { rating: 78 },
  "benrahma":          { rating: 78 },
  "rayan ait-nouri":   { rating: 78 },
  "ait-nouri":         { rating: 78 },

  // ===== CAPE VERDE =====
  "jovane cabral":     { rating: 75 },
  "cabral":            { rating: 75 },
  "garry rodrigues":   { rating: 73 },
  "ryan mendes":       { rating: 73 },
  "stopira":           { rating: 70 },

  // ===== DR CONGO =====
  "cedric bakambu":    { rating: 76 },
  "bakambu":           { rating: 76 },
  "yoane wissa":       { rating: 78 },
  "wissa":             { rating: 78 },
  "chancel mbemba":    { rating: 78 },
  "mbemba":            { rating: 78 },
  "yannick bolasie":   { rating: 73 },
  "axel tuanzebe":     { rating: 74 },

  // ===== IVORY COAST =====
  "sebastien haller":  { rating: 80 },
  "haller":            { rating: 80 },
  "franck kessie":     { rating: 80 },
  "kessie":            { rating: 80 },
  "wilfried zaha":     { rating: 78 },
  "zaha":              { rating: 78 },
  "serge aurier":      { rating: 76 },
  "aurier":            { rating: 76 },
  "eric bailly":       { rating: 75 },
  "bailly":            { rating: 75 },
  "nicolas pepe":      { rating: 76 },
  "simon adingra":     { rating: 77 },
  "adingra":           { rating: 77 },
  "evan ndicka":       { rating: 79 },
  "ndicka":            { rating: 79 },

  // ===== EGYPT =====
  "mohamed el shenawy": { rating: 75 },
  "hamdi fathi":       { rating: 73 },
  "mahmoud trezeguet": { rating: 76 },
  "trezeguet":         { rating: 76 },
  "mostafa mohamed":   { rating: 74 },
  "omar marmoush":     { rating: 80 },
  "marmoush":          { rating: 80 },

  // ===== GHANA =====
  "mohammed kudus":    { rating: 82 },
  "kudus":             { rating: 82 },
  "thomas partey":     { rating: 81 },
  "partey":            { rating: 81 },
  "antoine semenyo":   { rating: 76 },
  "semenyo":           { rating: 76 },
  "andre ayew":        { rating: 73 },
  "jordan ayew":       { rating: 75 },
  "tariq lamptey":     { rating: 78 },
  "lamptey":           { rating: 78 },

  // ===== MOROCCO =====
  "hakim ziyech":      { rating: 78 },
  "ziyech":            { rating: 78 },
  "brahim diaz":       { rating: 80 },
  "youssef en-nesyri": { rating: 79 },
  "en-nesyri":         { rating: 79 },
  "sofyan amrabat":    { rating: 79 },
  "amrabat":           { rating: 79 },
  "romain saiss":      { rating: 76 },
  "saiss":             { rating: 76 },
  "bilal el khannouss": { rating: 76 },
  "eliesse ben seghir": { rating: 76 },
  "yassine bounou":    { rating: 82 },
  "bounou":            { rating: 82 },
  "noussair mazraoui": { rating: 80 },
  "mazraoui":          { rating: 80 },

  // ===== SENEGAL =====
  "edouard mendy":     { rating: 78 },
  "kalidou koulibaly": { rating: 81 },
  "koulibaly":         { rating: 81 },
  "ismaila sarr":      { rating: 78 },
  "pape matar sarr":   { rating: 78 },
  "boulaye dia":       { rating: 78 },
  "idrissa gueye":     { rating: 77 },
  "gueye":             { rating: 77 },
  "iliman ndiaye":     { rating: 78 },
  "ndiaye":            { rating: 78 },
  "nicolas jackson":   { rating: 80 },
  "jackson":           { rating: 80 },

  // ===== SOUTH AFRICA =====
  "percy tau":         { rating: 75 },
  "tau":               { rating: 75 },
  "lyle foster":       { rating: 75 },
  "themba zwane":      { rating: 75 },
  "ronwen williams":   { rating: 75 },

  // ===== TUNISIA =====
  "wahbi khazri":      { rating: 76 },
  "khazri":            { rating: 76 },
  "hannibal mejbri":   { rating: 74 },
  "mejbri":            { rating: 74 },
  "aissa laidouni":    { rating: 75 },
  "laidouni":          { rating: 75 },
  "anis ben slimane":  { rating: 73 },
  "mohamed drager":    { rating: 73 },

  // ===== CURAÇAO =====
  "tahith chong":      { rating: 76 },
  "chong":             { rating: 76 },
  "leandro bacuna":    { rating: 74 },
  "bacuna":            { rating: 74 },
  "cuco martina":      { rating: 72 },

  // ===== HAITI =====
  "duckens nazon":     { rating: 72 },
  "frantzdy pierrot":  { rating: 71 },

  // ===== PANAMA =====
  "anibal godoy":      { rating: 73 },
  "godoy":             { rating: 73 },
  "adalberto carrasquilla": { rating: 74 },
  "carrasquilla":      { rating: 74 },
  "jose luis rodriguez": { rating: 73 },
  "eric davis":        { rating: 72 },

  // ===== NEW ZEALAND =====
  "chris wood":        { rating: 78 },
  "wood":              { rating: 78 },
  "marko stamenic":    { rating: 76 },
  "stamenic":          { rating: 76 },
  "sarpreet singh":    { rating: 75 },
  "liberato cacace":   { rating: 75 },
}

// Surnames that appear on multiple players across the WC 26 roster —
// never auto-alias these as single-token keys, since the wrong player
// would pick up an iconic star's rating (e.g. "fernandes" could land
// on Bruno Fernandes OR Mateus Fernandes OR Tomás Fernandes).
const AMBIGUOUS_SURNAMES = new Set([
  "silva", "santos", "costa", "alves", "souza", "lima", "pereira",
  "oliveira", "rocha", "carvalho", "ribeiro", "mendes", "fernandes",
  "dias", "ferreira", "rodrigues", "martins", "gomes", "lopes",
  "garcia", "rodriguez", "martinez", "lopez", "gonzalez", "perez",
  "sanchez", "ramirez", "torres", "diaz", "hernandez", "ruiz",
  "morales", "ortiz", "alvarez", "romero", "kim", "lee", "park",
  "choi", "yamamoto", "tanaka", "suzuki", "smith", "jones",
  "williams", "brown", "johnson",
])

// Auto-generate single-token aliases for every multi-word entry whose
// last token isn't on the AMBIGUOUS_SURNAMES list. Lets api-football
// short forms ("Haaland", "Bellingham", "Mbappé") hit the same
// override without needing each entry duplicated by hand. Particle
// surnames (Van Dijk, De Bruyne) skip auto-aliasing because their
// "last token" is just the second word and would mis-key — those
// stay full-name-only and the seed's shortName logic keeps them
// intact ("Van Dijk", "De Bruyne") anyway.
;(function autoAliasSingles() {
  const PARTICLES = new Set([
    "van", "von", "de", "der", "den", "do", "da", "dos", "des",
    "le", "la", "el", "al", "bin", "ibn", "ten", "ter", "di",
  ])
  for (const key of Object.keys(STAR_OVERRIDES)) {
    const tokens = key.split(/\s+/).filter(Boolean)
    if (tokens.length < 2) continue
    // Skip compound-particle surnames — their first surname token IS
    // a particle, so the compound stays the iconic form.
    if (PARTICLES.has(tokens[tokens.length - 2])) continue
    const last = tokens[tokens.length - 1]
    if (AMBIGUOUS_SURNAMES.has(last)) continue
    if (STAR_OVERRIDES[last]) continue   // already explicitly defined
    STAR_OVERRIDES[last] = STAR_OVERRIDES[key]
  }
})()

/** Rank for a given rating — kept in sync with the merge.ts heuristic. */
export function rankForRating(r: number): "world-class" | "elite" | "first-team" | "squad-player" {
  if (r >= 87) return "world-class"
  if (r >= 82) return "elite"
  if (r >= 75) return "first-team"
  return "squad-player"
}
