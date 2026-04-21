// Shared formation catalog. Both the team-builder (client) and the
// /api/squad route (server) import from here so adding a new formation
// is a single-file change and the two sides never drift.
//
// Every formation uses 8 starters total: always 1 GK, always 7 outfield,
// distributed across DEF/MID/FWD. `slotKeys` enumerates which squad
// columns are populated; the squad API validates (a) only these slots
// carry card IDs, (b) extras are null, (c) each card's position matches
// the slot's required Position.

import type { Position } from "@/types"

export type FormationId = "1-3-3-1" | "1-3-2-2" | "1-2-3-2" | "1-2-2-3"

export interface FormationConfig {
  id: FormationId
  label: string
  description: string
  def: number  // number of DEF starters (1..4)
  mid: number  // number of MID starters (1..4)
  fwd: number  // number of FWD starters (1..3)
}

export const FORMATIONS: FormationConfig[] = [
  { id: "1-3-3-1", label: "1-3-3-1", description: "Balanced", def: 3, mid: 3, fwd: 1 },
  { id: "1-3-2-2", label: "1-3-2-2", description: "Solid defense, twin strikers", def: 3, mid: 2, fwd: 2 },
  { id: "1-2-3-2", label: "1-2-3-2", description: "Midfield control", def: 2, mid: 3, fwd: 2 },
  { id: "1-2-2-3", label: "1-2-2-3", description: "All-out attack", def: 2, mid: 2, fwd: 3 },
]

export const FORMATION_IDS: FormationId[] = FORMATIONS.map((f) => f.id)

export function getFormation(id: string): FormationConfig | null {
  return FORMATIONS.find((f) => f.id === id) || null
}

// All possible squad slot keys across all formations.
export const ALL_DEF_SLOTS = ["def1", "def2", "def3", "def4"] as const
export const ALL_MID_SLOTS = ["mid1", "mid2", "mid3", "mid4"] as const
export const ALL_FWD_SLOTS = ["fwd1", "fwd2", "fwd3"] as const

export type DefSlot = typeof ALL_DEF_SLOTS[number]
export type MidSlot = typeof ALL_MID_SLOTS[number]
export type FwdSlot = typeof ALL_FWD_SLOTS[number]
export type StarterSlot = "gk" | DefSlot | MidSlot | FwdSlot

export interface StarterSlotSpec {
  slot: StarterSlot
  position: Position
}

// Given a formation, return the exact starter slots it uses and the
// position each slot requires. Slots NOT in this list must be null in
// a squad saved for this formation.
//
// Loops are bounded by both the formation count AND the underlying slot
// array length so a future formation that overshoots (e.g., def: 5) can't
// produce undefined slot keys via out-of-range index.
export function getStarterSlots(formation: FormationConfig): StarterSlotSpec[] {
  const slots: StarterSlotSpec[] = [{ slot: "gk", position: "GK" }]
  const defCount = Math.min(formation.def, ALL_DEF_SLOTS.length)
  const midCount = Math.min(formation.mid, ALL_MID_SLOTS.length)
  const fwdCount = Math.min(formation.fwd, ALL_FWD_SLOTS.length)
  for (let i = 0; i < defCount; i++) {
    slots.push({ slot: ALL_DEF_SLOTS[i], position: "DEF" })
  }
  for (let i = 0; i < midCount; i++) {
    slots.push({ slot: ALL_MID_SLOTS[i], position: "MID" })
  }
  for (let i = 0; i < fwdCount; i++) {
    slots.push({ slot: ALL_FWD_SLOTS[i], position: "FWD" })
  }
  return slots
}

// String-only variant for callers that just want the slot keys (e.g.,
// the profile to-do list which counts empty starter slots). Resolves
// the formation by id; falls back to 1-3-3-1 if unknown.
export function getStarterSlotKeys(formationId: string): StarterSlot[] {
  const formation = getFormation(formationId) || FORMATIONS[0]
  return getStarterSlots(formation).map((s) => s.slot)
}

// The union of all DEF/MID/FWD slot keys — used by server validation to
// sweep every possible column and confirm only the formation-allowed
// ones are populated.
export const ALL_OUTFIELD_SLOTS: readonly StarterSlot[] = [
  ...ALL_DEF_SLOTS,
  ...ALL_MID_SLOTS,
  ...ALL_FWD_SLOTS,
]
