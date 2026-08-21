// A minimal sorted-pair merkle tree, matching OpenZeppelin's
// `MerkleProof.verify`.
//
// The pool's leaf format is `keccak256(abi.encodePacked(claimant,
// cumulative))` and OZ's `_hashPair` sorts the two hashes before
// hashing, so the tree here must sort too — an unsorted tree produces
// proofs that verify off-chain and fail on-chain, which is exactly the
// class of bug the claim tests exist to catch.
//
// Deliberately not merkletreejs: the tree is six lines, and a
// dependency that builds the tree with the same assumptions as the
// verifier would prove nothing about the verifier.

import { keccak256, encodePacked, type Hex } from "viem"

export type Leaf = { claimant: `0x${string}`; cumulative: bigint }

export function leafHash({ claimant, cumulative }: Leaf): Hex {
  return keccak256(encodePacked(["address", "uint256"], [claimant, cumulative]))
}

function hashPair(a: Hex, b: Hex): Hex {
  const [lo, hi] = BigInt(a) < BigInt(b) ? [a, b] : [b, a]
  return keccak256(encodePacked(["bytes32", "bytes32"], [lo, hi]))
}

/** Builds the tree bottom-up and returns each level, leaves first. */
function levels(leaves: Hex[]): Hex[][] {
  if (leaves.length === 0) throw new Error("empty tree")
  const out: Hex[][] = [leaves]
  let level = leaves
  while (level.length > 1) {
    const next: Hex[] = []
    for (let i = 0; i < level.length; i += 2) {
      // An odd node is promoted unchanged rather than paired with
      // itself — self-pairing is a known proof-forgery footgun.
      next.push(i + 1 < level.length ? hashPair(level[i], level[i + 1]) : level[i])
    }
    out.push(next)
    level = next
  }
  return out
}

export function merkleRoot(leaves: Leaf[]): Hex {
  const tree = levels(leaves.map(leafHash))
  return tree[tree.length - 1][0]
}

export function merkleProof(leaves: Leaf[], index: number): Hex[] {
  const tree = levels(leaves.map(leafHash))
  const proof: Hex[] = []
  let idx = index
  for (let d = 0; d < tree.length - 1; d++) {
    const level = tree[d]
    const sibling = idx % 2 === 0 ? idx + 1 : idx - 1
    if (sibling < level.length) proof.push(level[sibling])
    idx = Math.floor(idx / 2)
  }
  return proof
}
