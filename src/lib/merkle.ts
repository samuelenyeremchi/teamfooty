// Merkle tree builder for the rewards-pool claim flow.
//
// Matches OpenZeppelin's MerkleProof.verify semantics (sorted-pair
// hashing) so the proofs we generate here verify against the on-chain
// `MerkleProof.verify(proof, root, leaf)` call inside
// TeamFootyRewardsPool.claim().
//
// Leaf format (set by the caller): `keccak256(abi.encodePacked(addr, cumulative))`.
// We hash leaves up the tree as `keccak256(sortedConcat(left, right))`,
// where `sortedConcat` always concatenates the smaller hash first.
// That mirrors `Hashes.commutativeKeccak256` used by OZ's verify.

import { keccak256, encodePacked } from "viem"

export type Hex = `0x${string}`

/** Build a leaf hash for (claimant, cumulative) — matches the pool
 *  contract's leaf format. `cumulative` is in token base units (USDC =
 *  6 decimals), passed as a bigint. */
export function leafFor(claimant: Hex, cumulative: bigint): Hex {
  return keccak256(encodePacked(["address", "uint256"], [claimant, cumulative]))
}

/** Concatenate-and-hash a node, smaller value first. */
function hashPair(a: Hex, b: Hex): Hex {
  const [lo, hi] = a < b ? [a, b] : [b, a]
  // encodePacked of two bytes32 = 64 bytes raw; equivalent to abi.encodePacked(bytes32,bytes32).
  return keccak256(encodePacked(["bytes32", "bytes32"], [lo, hi]))
}

export interface MerkleTree {
  root: Hex
  leaves: Hex[]
  /** Returns the merkle proof for the leaf at `index`. */
  proofAt(index: number): Hex[]
}

/** Build a sorted-pair merkle tree from an ordered list of leaves.
 *  Returns `{ root, leaves, proofAt }`. */
export function buildMerkleTree(leaves: Hex[]): MerkleTree {
  if (leaves.length === 0) {
    return {
      root: "0x0000000000000000000000000000000000000000000000000000000000000000",
      leaves,
      proofAt: () => [],
    }
  }
  if (leaves.length === 1) {
    return { root: leaves[0], leaves, proofAt: () => [] }
  }

  // Build the layered tree bottom-up. layers[0] = leaves; layers[i+1] is
  // the next level. Odd-count layers carry the dangling node up unchanged.
  const layers: Hex[][] = [leaves]
  while (layers[layers.length - 1].length > 1) {
    const cur = layers[layers.length - 1]
    const next: Hex[] = []
    for (let i = 0; i < cur.length; i += 2) {
      if (i + 1 === cur.length) {
        next.push(cur[i])
      } else {
        next.push(hashPair(cur[i], cur[i + 1]))
      }
    }
    layers.push(next)
  }

  const root = layers[layers.length - 1][0]

  function proofAt(index: number): Hex[] {
    if (index < 0 || index >= leaves.length) throw new Error("leaf index out of range")
    const proof: Hex[] = []
    let i = index
    for (let lvl = 0; lvl < layers.length - 1; lvl++) {
      const layer = layers[lvl]
      const isRight = i % 2 === 1
      const siblingIdx = isRight ? i - 1 : i + 1
      if (siblingIdx < layer.length) {
        proof.push(layer[siblingIdx])
      }
      // dangling node at end of an odd-count layer carries up unchanged
      i = Math.floor(i / 2)
    }
    return proof
  }

  return { root, leaves, proofAt }
}

/** Sanity-check helper: verify a (leaf, proof, root) triple using the
 *  same sorted-pair semantics as the on-chain contract. */
export function verifyProof(leaf: Hex, proof: Hex[], root: Hex): boolean {
  let computed: Hex = leaf
  for (const sibling of proof) {
    computed = hashPair(computed, sibling)
  }
  return computed === root
}

/** Stable bytes32 cycle / comp key from a string identifier.
 *  Mirrors `keccak256(abi.encodePacked("wc2026"))` etc. */
export function bytes32Key(label: string): Hex {
  return keccak256(encodePacked(["string"], [label]))
}
