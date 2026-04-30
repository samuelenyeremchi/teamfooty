import { z } from "zod"

// Reusable primitives
const uuid = z.string().min(1)
const positiveNumber = z.number().positive()

// ============================================
// MARKETPLACE
// ============================================

const marketplaceBase = z.object({ action: z.string(), userId: uuid })

export const marketplaceSchemas = {
  list: marketplaceBase.extend({ action: z.literal("list"), cardId: uuid, price: positiveNumber, durationDays: z.number().int().optional() }),
  "update-price": marketplaceBase.extend({ action: z.literal("update-price"), cardId: uuid, price: positiveNumber, durationDays: z.number().int().optional() }),
  cancel: marketplaceBase.extend({ action: z.literal("cancel"), cardId: uuid }),
  buy: marketplaceBase.extend({ action: z.literal("buy"), cardId: uuid, sellerId: uuid, price: positiveNumber }),
  offer: marketplaceBase.extend({
    action: z.literal("offer"),
    cardId: uuid.optional(),
    playerId: z.string().optional(),
    amount: positiveNumber,
    durationDays: z.number().int().optional(),
  }),
  "update-offer": marketplaceBase.extend({
    action: z.literal("update-offer"),
    cardId: uuid.optional(),
    playerId: z.string().optional(),
    amount: positiveNumber,
    durationDays: z.number().int().optional(),
  }),
  "cancel-offer": marketplaceBase.extend({
    action: z.literal("cancel-offer"),
    cardId: uuid.optional(),
    playerId: z.string().optional(),
    offerId: uuid.optional(),
  }),
  "accept-offer": marketplaceBase.extend({ action: z.literal("accept-offer"), offerId: uuid, cardId: uuid }),
  "decline-offer": marketplaceBase.extend({ action: z.literal("decline-offer"), offerId: uuid }),
  "get-offers": marketplaceBase.extend({ action: z.literal("get-offers"), cardId: uuid }),
  "get-my-offer-for-card": marketplaceBase.extend({ action: z.literal("get-my-offer-for-card"), cardId: uuid }),
  "get-my-outgoing-offers": marketplaceBase.extend({ action: z.literal("get-my-outgoing-offers") }),
  "get-my-incoming-offers": marketplaceBase.extend({ action: z.literal("get-my-incoming-offers") }),
  "create-open-offer": marketplaceBase.extend({ action: z.literal("create-open-offer"), playerId: uuid, pricePerCard: positiveNumber, quantity: z.number().int().min(1).max(10).optional() }),
  "cancel-open-offer": marketplaceBase.extend({ action: z.literal("cancel-open-offer"), offerId: uuid }),
  "fill-open-offer": marketplaceBase.extend({ action: z.literal("fill-open-offer"), offerId: uuid, cardId: uuid }),
  "get-open-offers": marketplaceBase.extend({ action: z.literal("get-open-offers"), playerId: z.string().optional() }),
}

// ============================================
// BARTER
// ============================================

export const barterSchemas = {
  "create-open-barter": marketplaceBase.extend({ action: z.literal("create-open-barter"), wantedPlayerId: uuid, offeredCardIds: z.array(uuid).min(1).max(10) }),
  "get-open-barters": marketplaceBase.extend({ action: z.literal("get-open-barters"), playerId: z.string().optional() }),
  "accept-open-barter": marketplaceBase.extend({ action: z.literal("accept-open-barter"), offerId: uuid, cardId: uuid }),
  negotiate: marketplaceBase.extend({ action: z.literal("negotiate"), offerId: uuid, offeredCardIds: z.array(uuid).min(1).max(10), message: z.string().max(500).optional() }),
  "accept-counter": marketplaceBase.extend({ action: z.literal("accept-counter"), offerId: uuid, cardId: z.string().optional() }),
  "get-thread": marketplaceBase.extend({ action: z.literal("get-thread"), offerId: uuid }),
  "cancel-open-barter": marketplaceBase.extend({ action: z.literal("cancel-open-barter"), offerId: uuid }),
  propose: marketplaceBase.extend({ action: z.literal("propose"), targetCardId: uuid, offeredCardIds: z.array(uuid).min(1).max(10) }),
}

// ============================================
// BURN / FORGE
// ============================================

export const burnSchemas = {
  upward: z.object({ action: z.literal("upward"), userId: uuid, cardIds: z.array(uuid).min(2).max(10) }),
  downward: z.object({ action: z.literal("downward"), userId: uuid, cardIds: z.array(uuid).length(1) }),
  retirement: z.object({ action: z.literal("retirement"), userId: uuid, cardIds: z.array(uuid).length(1) }),
}

// ============================================
// OTHER ROUTES
// ============================================

export const squadSchema = z.object({
  userId: uuid,
  squad: z.object({
    formationId: z.string().optional(),
    gk: z.string().nullable().optional(),
    def1: z.string().nullable().optional(),
    def2: z.string().nullable().optional(),
    def3: z.string().nullable().optional(),
    def4: z.string().nullable().optional(),
    mid1: z.string().nullable().optional(),
    mid2: z.string().nullable().optional(),
    mid3: z.string().nullable().optional(),
    mid4: z.string().nullable().optional(),
    fwd1: z.string().nullable().optional(),
    fwd2: z.string().nullable().optional(),
    fwd3: z.string().nullable().optional(),
    bench1: z.string().nullable().optional(),
    bench2: z.string().nullable().optional(),
    bench3: z.string().nullable().optional(),
    captainCardId: z.string().nullable().optional(),
  }),
})

export const userPatchSchema = z.object({
  userId: uuid,
  displayName: z.string().min(1).max(30),
})

export const userPostSchema = z.object({
  privyId: z.string().min(1),
  displayName: z.string().max(30).optional().nullable(),
  walletAddress: z.string().optional().nullable(),
  // Provider-supplied profile picture URL (Google / Twitter / Line /
  // Farcaster / Telegram). Capped at 2KB to keep bad input out of the
  // row; full URL validation is server-side opportunistic — invalid
  // URLs simply don't render.
  avatarUrl: z.string().max(2048).optional().nullable(),
})

export const packClaimSchema = z.object({
  userId: uuid,
})

export const balanceFaucetSchema = z.object({
  action: z.literal("faucet"),
  userId: uuid,
})

export const notificationSchemas = {
  "mark-read": z.object({ action: z.literal("mark-read"), userId: uuid, notificationId: uuid }),
  "mark-all-read": z.object({ action: z.literal("mark-all-read"), userId: uuid }),
  create: z.object({ action: z.literal("create"), userId: uuid, type: z.string().min(1), title: z.string().min(1), message: z.string().min(1), data: z.any().optional() }),
}

// ============================================
// HELPER: Parse body and return validated data or error response
// ============================================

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
