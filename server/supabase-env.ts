/**
 * The two Supabase settings that are safe in the browser. Vercel's Supabase integration
 * sets SUPABASE_*. The VITE_ names also work and win when both are set.
 */
export const PUBLIC_SUPABASE = {
  url: ['VITE_SUPABASE_URL', 'SUPABASE_URL'],
  key: ['VITE_SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_PUBLISHABLE_KEY'],
};

/** The first of these variables that has a value, or an empty string. */
export const firstEnv = (names: string[]) => names.map((n) => process.env[n]?.trim()).find(Boolean) ?? '';

/** Stops the build if a key with full database access is about to be put in the browser. */
export function assertPublicKey(key: string): string {
  let role = '';
  try { role = JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString()).role; } catch { /* not an older, JWT style key */ }
  if (key.startsWith('sb_secret_') || role === 'service_role') {
    throw new Error('A Supabase secret key is set where the publishable key belongs. Correct SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_PUBLISHABLE_KEY.');
  }
  return key;
}
