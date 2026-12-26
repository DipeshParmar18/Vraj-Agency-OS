import { createClient, isAuthSessionMissingError, type AuthError, type SupabaseClient, type User } from '@supabase/supabase-js';
import { randomToken } from './crypto.js';
import { appUrl, env, HttpError } from './env.js';
import { must } from './http.js';

// Supabase Auth keeps the password and sends the emails. This app has one owner: the first person to
// confirm an email and choose a password through the emailed link. Supabase's built-in email service only
// sends to people in the Supabase organization, so a stranger cannot get that first link.

export const MIN_PASSWORD = 12;
const OLD_LINK = 'This link has expired or was already used. Ask for a new one.';

/** A separate client for each request, because signing in changes the client. */
const authClient = () => createClient(env('SUPABASE_URL'), env('SUPABASE_SECRET_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'implicit' },
}).auth;

const confirmed = (user: User | null) => (user?.email_confirmed_at && user.email?.toLowerCase()) || null;
/** The owner's email, or null before anyone has set up the account. */
async function ownerOf(db: SupabaseClient): Promise<string | null> {
  const { data, error } = await db.from('owner').select('email').maybeSingle();
  if (error) throw new Error(error.message);
  return data?.email ?? null;
}

/** Turns the errors the owner can do something about into plain words. */
function explain(error: AuthError): never {
  if (error.code === 'over_email_send_rate_limit') throw new HttpError(429, "Supabase's free email service has sent all it can for now (2 emails an hour). Try again in an hour.");
  if (error.code === 'email_address_not_authorized') throw new HttpError(503, "Supabase's free email service only sends to people in your Supabase organization. Use the email you have at Supabase, or add your own email service there.");
  if (error.code === 'weak_password') throw new HttpError(400, `Supabase did not accept this password. ${error.message}`);
  if (error.status === 429) throw new HttpError(429, 'Too many tries. Wait a few minutes, then try again.');
  throw error;
}

export async function checkPassword(db: SupabaseClient, email: string, password: string): Promise<void> {
  const auth = authClient();
  const { data, error } = await auth.signInWithPassword({ email, password });
  if (error && (!error.status || error.status >= 429)) explain(error);
  if (data.session) await auth.signOut({ scope: 'local' }); // the app keeps its own session
  const owner = await ownerOf(db);
  if (error || !owner || confirmed(data.user) !== owner) throw new HttpError(401, 'That email or password is not right.');
}

/** Emails a link for choosing a password: the first one, or a new one. Says nothing about other people's emails. */
export async function sendLink(db: SupabaseClient, email: string): Promise<void> {
  const owner = await ownerOf(db);
  if (owner && email.toLowerCase() !== owner) return;
  const settings = await fetch(`${env('SUPABASE_URL').replace(/\/$/, '')}/auth/v1/settings`, { headers: { apikey: env('SUPABASE_SECRET_KEY') } });
  if (!settings.ok) throw new Error(`Supabase Auth settings: status ${settings.status}`);
  if ((await settings.json()).mailer_autoconfirm) throw new HttpError(503, 'Turn on "Confirm email" in Supabase, under Authentication, Sign In / Providers, Email. Without it, Supabase does not check that the email is yours.');

  const auth = authClient();
  // The password is replaced as soon as the owner chooses one. Until then nobody knows it.
  const made = await auth.signUp({ email, password: `${randomToken()}aA1!`, options: { emailRedirectTo: appUrl() } });
  if (made.error && !['signup_disabled', 'user_already_exists', 'email_exists'].includes(made.error.code ?? '')) explain(made.error);
  // Supabase answers with no identities when the account is already there and confirmed.
  if (!made.error && made.data.user?.identities?.length) return;
  const { error } = await auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
  if (error) explain(error);
}

/** Sets the password for whoever opened the emailed link. The link then stops working. */
export async function setPassword(db: SupabaseClient, token: string, password: string): Promise<void> {
  const auth = authClient();
  const { data, error } = await auth.getUser(token);
  if (error && (!error.status || error.status >= 429)) explain(error);
  // Supabase has just checked the token, so its contents can be read as they are.
  const how = error ? [] : (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).amr ?? []) as { method: string }[];
  if (error || !how.length || how.some((h) => h.method === 'password')) throw new HttpError(401, OLD_LINK);
  const email = confirmed(data.user), notYours = new HttpError(403, 'This app already has an owner, with another email address.');
  if (!email || (await ownerOf(db) ?? email) !== email) throw notYours;
  const saved = await auth.admin.updateUserById(data.user!.id, { password });
  if (saved.error) explain(saved.error);
  must(await db.from('owner').upsert({ email }, { onConflict: 'only_one', ignoreDuplicates: true }).select('email'));
  if (await ownerOf(db) !== email) throw notYours; // someone else was first
  const ended = await auth.admin.signOut(token, 'global');
  if (ended.error && !isAuthSessionMissingError(ended.error)) throw ended.error; // the new password usually ends it already
}
