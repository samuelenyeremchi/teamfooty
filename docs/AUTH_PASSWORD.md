# Password gate (future)

Privy currently authenticates users via email / OAuth / passkey. We
intend to add an account password as an additional factor for
sign-up and sign-in once Season 1 (2026/27) ships.

When that ships, the **recovery phrase / private key reveal** on
`/settings/keys` must additionally require the user's account password
before Privy's `exportWallet` modal opens. The wallet address row stays
unchanged — addresses are public and don't need gating.

Implementation sketch:

1. Reuse the existing `ConfirmModal` to collect the password before
   calling `exportWallet`. Replace the current "Are you on a private
   device?" copy with a password input.
2. Verify the password via the same path used for sign-in. On success,
   call `exportWallet`. On failure, leave the modal open with an error.
3. Bail out if the wallet has been embedded for less than the cooldown
   threshold the team picks (anti-phishing).

No work needed before password sign-in lands.
