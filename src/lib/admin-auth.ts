// Admin endpoint authorization.
// Accepts ADMIN_API_SECRET (preferred) or CRON_SECRET (legacy).
// Never accept any prefix of ADMIN_PRIVATE_KEY — the private key must
// only ever be used to sign transactions, not as an HTTP secret.

export function isAdminSecretValid(secret: unknown): boolean {
  if (typeof secret !== "string" || secret.length === 0) return false
  const adminApi = process.env.ADMIN_API_SECRET
  const cron = process.env.CRON_SECRET
  if (adminApi && secret === adminApi) return true
  if (cron && secret === cron) return true
  return false
}
