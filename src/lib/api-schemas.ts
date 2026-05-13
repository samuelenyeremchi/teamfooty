import { z } from "zod"

// =====================================================================
// Primitives
// =====================================================================
//
// `uuid` previously accepted any non-empty string — fine for safety
// (DB queries with a non-UUID string just don't match) but a missed
// validation surface and a footgun if any code path ever spreads the
// raw value into a downstream call. Now enforces real UUID format so
// abusive payloads fail at the boundary.
const uuid = z.string().uuid()

// Player IDs come from src/data/players.ts seed data (e.g. "e-fwd-1"),
// NOT from a UUID-generating column. Bound the length so the hash in
// playerIdToTokenId() never sees a megabyte of junk and the value
// can't be smuggled into log lines unbounded.
const playerId = z.string().min(1).max(50)

// Ethereum addresses — exactly 0x + 40 hex chars. Catches typos AND
// any "pending" / "unknown" sentinels that should never reach a
// chain call.
const walletAddress = z
  .string()
  .regex(/^0x[a-fA-F0-9]{40}$/, "must be a valid 0x-prefixed address")

const positiveNumber = z.number().positive()

// Duration bounds shared by listings, offers, and barters. Mirrors
// the resolveExpiresAt clamp inside marketplace/route.ts (1h–365d).
const durationDays = z.number().min(1 / 24).max(365)

// =====================================================================
// MARKETPLACE
// =====================================================================
//
// `.strict()` on the base propagates through `.extend()` so every
// marketplace + barter variant rejects unknown keys at parse time.
// Without it, a request body like
//   { action: "list", cardId: "...", price: 1, sellerId: "<other>" }
// would silently drop the smuggled sellerId, and any future code
// path that spread the un-parsed body into a Supabase update would
// leak that field into the DB. Strict mode forces the smuggle to
// fail at the boundary.

const marketplaceBase = z.object({ action: z.string(), userId: uuid }).strict()

export const marketplaceSchemas = {
  list: marketplaceBase.extend({ action: z.literal("list"), cardId: uuid, price: positiveNumber, durationDays: durationDays.optional() }),
  "update-price": marketplaceBase.extend({ action: z.literal("update-price"), cardId: uuid, price: positiveNumber, durationDays: durationDays.optional() }),
  cancel: marketplaceBase.extend({ action: z.literal("cancel"), cardId: uuid }),
  buy: marketplaceBase.extend({ action: z.literal("buy"), cardId: uuid, sellerId: uuid, price: positiveNumber }),
  offer: marketplaceBase.extend({
    action: z.literal("offer"),
    cardId: uuid.optional(),
    playerId: playerId.optional(),
    amount: positiveNumber,
    durationDays: durationDays.optional(),
  }),
  "update-offer": marketplaceBase.extend({
    action: z.literal("update-offer"),
    cardId: uuid.optional(),
    playerId: playerId.optional(),
    amount: positiveNumber,
    durationDays: durationDays.optional(),
  }),
  "cancel-offer": marketplaceBase.extend({
    action: z.literal("cancel-offer"),
    cardId: uuid.optional(),
    playerId: playerId.optional(),
    offerId: uuid.optional(),
  }),
  "accept-offer": marketplaceBase.extend({ action: z.literal("accept-offer"), offerId: uuid, cardId: uuid }),
  "decline-offer": marketplaceBase.extend({ action: z.literal("decline-offer"), offerId: uuid }),
  "get-offers": marketplaceBase.extend({ action: z.literal("get-offers"), cardId: uuid }),
  "get-my-offer-for-card": marketplaceBase.extend({ action: z.literal("get-my-offer-for-card"), cardId: uuid }),
  "get-my-outgoing-offers": marketplaceBase.extend({ action: z.literal("get-my-outgoing-offers") }),
  "get-my-incoming-offers": marketplaceBase.extend({ action: z.literal("get-my-incoming-offers") }),
  "create-open-offer": marketplaceBase.extend({ action: z.literal("create-open-offer"), playerId, pricePerCard: positiveNumber, quantity: z.number().int().min(1).max(10).optional() }),
  "cancel-open-offer": marketplaceBase.extend({ action: z.literal("cancel-open-offer"), offerId: uuid }),
  "fill-open-offer": marketplaceBase.extend({ action: z.literal("fill-open-offer"), offerId: uuid, cardId: uuid }),
  "get-open-offers": marketplaceBase.extend({ action: z.literal("get-open-offers"), playerId: playerId.optional() }),
  "retry-on-chain-trade": marketplaceBase.extend({ action: z.literal("retry-on-chain-trade"), tradeId: uuid }),
}

// =====================================================================
// BARTER
// =====================================================================

export const barterSchemas = {
  "create-open-barter": marketplaceBase.extend({ action: z.literal("create-open-barter"), wantedPlayerId: playerId, offeredCardIds: z.array(uuid).min(1).max(10) }),
  "get-open-barters": marketplaceBase.extend({ action: z.literal("get-open-barters"), playerId: playerId.optional() }),
  "accept-open-barter": marketplaceBase.extend({ action: z.literal("accept-open-barter"), offerId: uuid, cardId: uuid }),
  negotiate: marketplaceBase.extend({ action: z.literal("negotiate"), offerId: uuid, offeredCardIds: z.array(uuid).min(1).max(10), message: z.string().max(500).optional() }),
  "accept-counter": marketplaceBase.extend({ action: z.literal("accept-counter"), offerId: uuid, cardId: uuid.optional() }),
  "get-thread": marketplaceBase.extend({ action: z.literal("get-thread"), offerId: uuid }),
  "cancel-open-barter": marketplaceBase.extend({ action: z.literal("cancel-open-barter"), offerId: uuid }),
  propose: marketplaceBase.extend({ action: z.literal("propose"), targetCardId: uuid, offeredCardIds: z.array(uuid).min(1).max(10) }),
  "retry-on-chain-barter": marketplaceBase.extend({ action: z.literal("retry-on-chain-barter"), offerId: uuid }),
}

// =====================================================================
// BURN / FORGE
// =====================================================================

// `tickets` is the optional Forge-ticket input alongside `cardIds` in
// an upward combine. Total inputs (cards + tickets) must land in
// [2, 10] — enforced in the route handler since zod can't easily
// express the cross-field sum constraint.
const ticketsField = z
  .object({
    wood: z.number().int().min(0).max(10).optional(),
    bronze: z.number().int().min(0).max(10).optional(),
    silver: z.number().int().min(0).max(10).optional(),
  })
  .strict()
  .optional()

export const burnSchemas = {
  upward: z
    .object({
      action: z.literal("upward"),
      userId: uuid,
      // Cards become optional once tickets can stand in — empty card
      // list is valid as long as ticket count brings the total to ≥2.
      cardIds: z.array(uuid).min(0).max(10).optional().default([]),
      tickets: ticketsField,
    })
    .strict(),
  downward: z.object({ action: z.literal("downward"), userId: uuid, cardIds: z.array(uuid).length(1) }).strict(),
  retirement: z.object({ action: z.literal("retirement"), userId: uuid, cardIds: z.array(uuid).length(1) }).strict(),
}

// =====================================================================
// USER
// =====================================================================

export const userPatchSchema = z.object({
  userId: uuid,
  displayName: z.string().min(1).max(30),
}).strict()

export const userPostSchema = z.object({
  // Privy DIDs are short (typically `did:privy:<25 chars>`); 100 is
  // a generous ceiling that still rejects abusive input.
  privyId: z.string().min(1).max(100),
  displayName: z.string().max(30).optional().nullable(),
  // Wallet address is optional at signup (Privy provisions async),
  // but if present must be a valid 0x address — no "pending" string
  // smuggled into a chain call.
  walletAddress: walletAddress.optional().nullable(),
  // Provider-supplied profile picture URL (Google / Twitter / Line /
  // Farcaster / Telegram). Capped at 2KB to keep bad input out of the
  // row; full URL validation is server-side opportunistic — invalid
  // URLs simply don't render.
  avatarUrl: z.string().max(2048).optional().nullable(),
}).strict()

// =====================================================================
// BALANCE
// =====================================================================

export const balanceFaucetSchema = z.object({
  action: z.literal("faucet"),
  userId: uuid,
}).strict()

// =====================================================================
// PUSH NOTIFICATIONS
// =====================================================================
//
// /api/push/subscribe POST body. Web Push endpoints from real browsers
// max out around 200-300 chars; cap at 1KB so an attacker can't park a
// megabyte URL in the user_push_subscriptions table. p256dh keys are
// 88 chars of base64; auth keys are 24 chars of base64. Cap both at
// 256 to stay in the same shape regardless of base64 padding quirks.

export const pushSubscribeSchema = z.object({
  userId: uuid,
  subscription: z.object({
    endpoint: z.string().url().max(1024),
    keys: z.object({
      p256dh: z.string().min(1).max(256),
      auth: z.string().min(1).max(256),
    }).strict(),
  }).strict(),
}).strict()

// /api/push/subscribe DELETE query param. Same length cap as the
// endpoint above — the row is keyed on this value, so we want the
// same bounds on read and write.
export const pushDeleteQuerySchema = z.object({
  endpoint: z.string().url().max(1024),
}).strict()

// =====================================================================
// MINT
// =====================================================================
//
// /api/mint POST body. The .max(50) on cardIds is generous — a single
// pack drops 11 cards and the retry path mints all of them; even with
// the 22-card-per-user cap (CLAUDE.md game rules) we never need more
// than that in one call.

export const mintSchema = z.object({
  userId: uuid,
  cardIds: z.array(uuid).min(1).max(50),
  // Wallet address is optional: Privy embedded wallets provision async,
  // so the client may post "pending" before the address is ready. The
  // server resolves the canonical address from users.wallet_address in
  // that case. Validating shape here would reject the legitimate
  // "pending" sentinel — keep this string-typed and let the route do
  // the .startsWith("0x") check it already does.
  walletAddress: z.string().max(100).optional(),
}).strict()

// =====================================================================
// ADMIN
// =====================================================================
//
// All admin routes are gated by requireAdmin(secret) — these schemas
// just lock down the body shape so a malformed admin call surfaces a
// clear 400 instead of running through inline checks.

// Secret is high-entropy random hex; 256 covers reasonable values
// without leaking timing info on length.
const adminSecret = z.string().min(1).max(256)

export const adminSettleSchema = z.object({
  secret: adminSecret,
  stage: z.enum(["group", "final"]),
  compId: z.string().min(1).max(64).optional(),
}).strict()

export const adminPayoutSchema = z.object({
  secret: adminSecret,
  // Payout worker batch size — bound the upper end so a typo doesn't
  // attempt to drain 100k rows in one transaction.
  batchSize: z.number().int().min(1).max(500).optional(),
}).strict()

export const adminSettleCycleSchema = z.object({
  secret: adminSecret,
  // Same wallet-address regex as the user schema — the platform
  // wallet receives the 20% overflow slice on cycle settle.
  platformWallet: walletAddress,
}).strict()

// =====================================================================
// HELPER: Parse body and return validated data or error response
// =====================================================================

import { NextResponse } from "next/server"

// Overload: typed version for known schema
export function parseBody<T>(schema: z.ZodSchema<T>, body: unknown): { data: T; error?: never } | { data?: never; error: NextResponse }
// Overload: untyped validator (used when schema is looked up from a record — union types)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseBody(schema: z.ZodSchema<any>, body: unknown): { data: any; error?: never } | { data?: never; error: NextResponse }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseBody(schema: z.ZodSchema<any>, body: unknown): { data: any; error?: never } | { data?: never; error: NextResponse } {
  const result = schema.safeParse(body)
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
    return { error: NextResponse.json({ error: `Invalid input: ${issues}` }, { status: 400 }) }
  }
  return { data: result.data }
}
