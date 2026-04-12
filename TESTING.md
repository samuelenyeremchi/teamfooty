# TeamFooty — Comprehensive Testing Schedule

## Pre-Deploy Testing (Run Locally + Staging)

---

### Phase 1: Auth & User Flow
**Goal:** Verify the entire auth lifecycle works end-to-end.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 1.1 | Privy login (email) | Click Sign In → enter email → verify OTP | Redirected to profile, displayName shown | |
| 1.2 | Privy login (Google) | Click Sign In → choose Google | Redirected to profile, Google name shown | |
| 1.3 | Demo mode (no Privy) | Remove PRIVY_APP_ID → click Sign In | Gets demo user ID, can use app | |
| 1.4 | User resolve | After login, check /api/user POST | Returns userId (UUID), not Privy ID | |
| 1.5 | Session persistence | Login → refresh page | Still logged in, cards/squad restored | |
| 1.6 | Logout | Click sign out → confirm | Store cleared, redirected to landing | |
| 1.7 | Display name edit | Profile → click edit → type name → Save | Name updates, persists on refresh | |
| 1.8 | Display name empty | Profile → edit → clear input → Save | Save button disabled, can't submit | |
| 1.9 | Token expiry | Wait for token to expire → make API call | Auto-logout, redirected to login | |

---

### Phase 2: Pack Claiming
**Goal:** Verify pack claim, opening animation, and card storage.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 2.1 | Claim first pack | Profile → Claim Free Pack | Loading state → 11 cards generated | |
| 2.2 | Pack rarity distribution | Check claimed cards | At least 1 of each position; rarities follow pull rates | |
| 2.3 | Double-claim prevention | Try claiming again | "Already claimed" error | |
| 2.4 | Concurrent claim (race) | Open 2 tabs → claim simultaneously | Only 1 succeeds, other gets error | |
| 2.5 | Card persistence | Claim → refresh page | All 11 cards still visible | |
| 2.6 | 48h marketplace lockout | Try listing a just-claimed card | "Card locked for X hours" error | |
| 2.7 | Mint trigger | After claim, check /api/mint response | Returns tokenIds (onChain: true/false depending on ADMIN_PRIVATE_KEY) | |

---

### Phase 3: Balance & Faucet
**Goal:** Verify balance display, faucet claiming, and cooldown.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 3.1 | Initial balance | New user → check profile | Balance shows $0.00 | |
| 3.2 | Claim faucet | Click "Claim $100" | Balance updates to $100.00, success message | |
| 3.3 | Faucet cooldown | Claim → immediately try again | "Faucet cooldown: try again in X hours" (429) | |
| 3.4 | Concurrent faucet (race) | Open 2 tabs → claim simultaneously | Only 1 succeeds (RPC lock), other gets cooldown | |
| 3.5 | Balance after 24h | Wait 24h (or adjust DB) → claim again | Balance updates to $200.00 | |

---

### Phase 4: Squad Builder
**Goal:** Verify formation selection, card assignment, captain pick, and save.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 4.1 | Assign GK | Click GK slot → select a GK card | Card shows in slot | |
| 4.2 | Position enforcement | Click DEF slot → only DEF cards shown | No GK/MID/FWD cards in picker | |
| 4.3 | Captain selection | Click C on a starter | Captain badge shows, 1.5x label | |
| 4.4 | Change formation | Switch from 1-3-3-1 to 1-2-3-2 | Compatible cards carry over, incompatible slots cleared | |
| 4.5 | Bench assignment | Assign 3 bench cards | All 3 bench slots filled | |
| 4.6 | Save squad | Fill 8 starters + captain → Save | "Saved" toast, persists on refresh | |
| 4.7 | Save incomplete squad | Fill only 5 starters → Save | Save button disabled | |
| 4.8 | Listed card in squad | List a card on marketplace → check squad | Card still in squad (listing doesn't remove from squad) | |

---

### Phase 5: Marketplace — Buy/Sell
**Goal:** Verify listing, buying, balance changes, and price validation.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 5.1 | List a card | My Cards → click card → set price $10 → List | Card appears in Browse tab with price | |
| 5.2 | Cancel listing | Click listed card → Cancel Listing | Card removed from listings, price cleared | |
| 5.3 | Buy a card | User B → Browse → click card → Buy | Balance deducted, card transferred, seller credited (minus 5% fee) | |
| 5.4 | Insufficient balance | Try buying card with price > balance | "Insufficient balance" error with amounts shown | |
| 5.5 | Buy own card | Try buying your own listing | "Can't buy your own card" error | |
| 5.6 | Concurrent buy (race) | 2 users buy same card simultaneously | 1 succeeds, other gets "Card not listed" (RPC atomic) | |
| 5.7 | Price change | Seller changes price while buyer is buying | Buyer gets "Price has changed" (409) | |
| 5.8 | Card limit (30) | User with 30 cards tries to buy | "Max 30 cards per user" error | |
| 5.9 | Fee calculation | Buy card at $10 | Buyer pays $10, seller gets $9.50, $0.25 to prize pool | |
| 5.10 | Notifications | After buy completes | Both buyer and seller get notifications | |

---

### Phase 6: Marketplace — Offers
**Goal:** Verify offer creation, acceptance, expiry, and edge cases.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 6.1 | Make offer | Click card → Offer tab → enter $5 → Submit | Offer created, card owner sees it | |
| 6.2 | Accept offer | Card owner → view offers → Accept | Card transferred, balance updated (minus 5% fee) | |
| 6.3 | Decline offer | Card owner → view offers → Decline | Offer marked declined | |
| 6.4 | Duplicate offer | Make 2 offers on same card | "You already have a pending offer" error | |
| 6.5 | Offer on own card | Try offering on your own card | "Can't offer on your own card" error | |

---

### Phase 7: Marketplace — Open Offers (Buy Orders)
**Goal:** Verify open offer create/fill/cancel with fund reservation.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 7.1 | Create open offer | Offers tab → search player → $5 × 2 → Submit | Balance deducted by $10, offer appears | |
| 7.2 | Fill open offer | Seller with matching card → Fill | Card transferred, seller gets $4.75 (minus fee) | |
| 7.3 | Cancel open offer | Creator → Cancel | Remaining funds refunded to balance | |
| 7.4 | Partial fill then cancel | Fill 1 of 2 → Cancel | Only unfilled amount ($5) refunded | |
| 7.5 | Insufficient balance | Try creating offer > balance | "Insufficient balance" error | |
| 7.6 | Duplicate open offer | Create 2 open offers for same player | "You already have an open offer" error | |
| 7.7 | Concurrent cancel (race) | Cancel from 2 tabs simultaneously | Only 1 refund processed (RPC atomic) | |

---

### Phase 8: Marketplace — Barter
**Goal:** Verify card-for-card trading with no fees.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 8.1 | Create barter | Barter tab → want Mbappé → offer 2 cards → Submit | Barter offer posted, appears in list | |
| 8.2 | Accept barter | Card owner → view barter → Accept | Cards swapped, both users see new cards | |
| 8.3 | Counter-offer | Card owner → Negotiate → select different cards | Counter-offer created, original proposer notified | |
| 8.4 | Accept counter | Proposer → view counter → Accept | Cards swapped based on counter terms | |
| 8.5 | Cancel barter | Creator → Cancel | Offer removed, no cards moved | |
| 8.6 | Barter with listed card | Select a listed card for barter | Should work (or block — check behavior) | |
| 8.7 | Thread view | Open negotiation → view messages | Full conversation history shown | |
| 8.8 | Thread auth | Try viewing thread you're not part of | "Not a participant" error (403) | |

---

### Phase 9: Card Forge (Burn)
**Goal:** Verify all 3 burn modes with correct odds and card generation.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 9.1 | Combine (upward) | Select 3 Squad Players → Combine | 1 card returned, rank based on weight table | |
| 9.2 | Combine minimum | Select 1 card → Combine | "Combine requires 2-10 cards" error | |
| 9.3 | Combine World Class | Select a World Class card → Combine | "Cannot combine World Class cards" error | |
| 9.4 | Burn (downward) | Select 1 Elite card → Burn Down | 2-3 lower-rank cards returned, at least 1 First Team | |
| 9.5 | Burn Squad Player | Select Squad Player → Burn Down | "Cannot burn Squad Player cards down" error | |
| 9.6 | Replace (retirement) | Select 1 card → Replace | 1 same-rank different player returned | |
| 9.7 | Squad reference cleanup | Burn a card that's in your squad | Squad slot cleared to null, burn succeeds | |
| 9.8 | Listed card burn | Burn a card that's listed | Listing cancelled, card burned | |
| 9.9 | Card count after burn | Combine 3 → 1 | Card count decreases by 2 | |

---

### Phase 10: Leaderboard & Scoring
**Goal:** Verify leaderboard display and scoring pipeline.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 10.1 | Leaderboard loads | Navigate to /leaderboard | Shows ranked users by weighted_score | |
| 10.2 | Tab switching | Click Group Stage / Knockout tabs | Sorting changes, points column changes | |
| 10.3 | Your position | Logged in user with points | Highlighted row + position card at top | |
| 10.4 | Empty leaderboard | No users with points | "No scores yet" message | |
| 10.5 | Mock scoring | Dev page → Run Mock Scoring | match_scores populated, user scores updated | |
| 10.6 | Scoring cron | POST /api/scoring with mock=true | Returns success with scored matches count | |
| 10.7 | Scoring auth | POST /api/scoring without secret | Returns 401 Unauthorized | |

---

### Phase 11: Notifications
**Goal:** Verify notification creation, display, and mark-read.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 11.1 | Notification after buy | Buy a card | Bell icon shows count, notification appears | |
| 11.2 | Notification after offer | Receive an offer | Notification with offer details | |
| 11.3 | Mark all read | Click "Mark all read" | All notifications unbolded, count clears | |
| 11.4 | Notification polling | Wait 30s after new notification | Bell count updates automatically | |

---

### Phase 12: Dashboard
**Goal:** Verify dashboard data accuracy.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 12.1 | Top 10 display | Navigate to dashboard | Shows top 10 users by weighted_score | |
| 12.2 | Recent sales | After a trade completes | Trade appears in Recent Sales with correct price | |
| 12.3 | Stats banner | After trades | Total volume, trade count, prize pool update | |
| 12.4 | Your rank | User with points | Shows rank and top X% | |
| 12.5 | Loading state | Slow network | Skeleton rows shown while loading | |

---

### Phase 13: Mobile & Responsive
**Goal:** Verify all pages work on mobile viewport.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 13.1 | Mobile nav | Open on 375px wide | Bottom nav bar visible, top nav hidden | |
| 13.2 | Card grid | View collection on mobile | 2 columns, cards readable | |
| 13.3 | Marketplace filters | Open filter bar on mobile | Scrollable horizontally, all filters accessible | |
| 13.4 | Modal on mobile | Open card detail modal | Full-screen or near-full, no overflow | |
| 13.5 | Notification dropdown | Click bell on mobile | Dropdown visible, not cut off | |
| 13.6 | Squad builder pitch | View formation on mobile | Slots visible, tappable | |
| 13.7 | Barter card selection | Select cards for barter | Cards selectable by tap, ring highlight visible | |

---

### Phase 14: Edge Cases & Security
**Goal:** Verify the app handles adversarial inputs and edge cases.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 14.1 | XSS in display name | Set name to `<script>alert(1)</script>` | Rendered as text, not executed | |
| 14.2 | SQL injection in search | Type `'; DROP TABLE users;--` in search | No error, treated as text | |
| 14.3 | Negative price | Try listing card at -$5 | Zod validation rejects (positive number required) | |
| 14.4 | Zero price | Try listing at $0 | Zod validation rejects | |
| 14.5 | Huge price | List at $999,999,999 | Accepted or capped by schema (check max) | |
| 14.6 | Auth bypass attempt | Call POST /api/pack without auth header | 401 Unauthorized | |
| 14.7 | Other user's cards | Try burning cards you don't own | "You don't own all these cards" (403) | |
| 14.8 | Expired token | Make API call with old JWT | 401, auto-logout | |
| 14.9 | Missing userId | POST /api/marketplace without userId | "userId required" (400) | |
| 14.10 | Invalid UUID | Pass `not-a-uuid` as cardId | Supabase returns empty/error, handled gracefully | |

---

### Phase 15: Database Migrations
**Goal:** Verify all migrations run successfully on fresh Supabase.

| # | Test | Steps | Expected | Pass? |
|---|------|-------|----------|-------|
| 15.1 | Run all migrations | Execute 001-015 in order on fresh DB | All succeed without errors | |
| 15.2 | RPC functions exist | Query `pg_proc` for the 5 RPC functions | All 5 found | |
| 15.3 | Trigger exists | Check `check_max_cards` trigger | Limit is 30 (not 22) | |
| 15.4 | Prize pool trigger | Insert a trade → check prize_pool | `total_amount` incremented by `prize_pool_contribution` | |
| 15.5 | RLS policies | Query as anon role → try inserting trade | Blocked by RLS | |
| 15.6 | Balance constraint | Try setting balance to -1 | Check constraint blocks it | |

---

## Testing Order

1. **Phase 15 first** — Run migrations on Supabase, verify DB is correct
2. **Phase 1** — Auth must work before anything else
3. **Phase 2** — Pack claiming (generates cards for all other tests)
4. **Phase 3** — Balance (needed for marketplace tests)
5. **Phases 4-9** — Core features (can run in parallel with 2 test users)
6. **Phases 10-12** — Data display features
7. **Phase 13** — Mobile testing
8. **Phase 14** — Security/edge cases (run last, most destructive)

## Test Environment Setup

**Requirements:**
- 2 test accounts (User A and User B) on different browsers/incognito
- Supabase with all 15 migrations applied
- All env vars set (PRIVY_APP_SECRET, SUPABASE_SERVICE_ROLE_KEY, etc.)
- Network throttling tools for race condition tests (open multiple tabs)
