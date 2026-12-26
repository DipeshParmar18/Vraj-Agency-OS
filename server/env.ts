/** Reads a required setting. The error names the setting, never a value. */
export function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new HttpError(503, `Setup is not finished: ${name} is missing in your hosting settings.`);
  return v;
}
export const hasEnv = (name: string) => Boolean(process.env[name]?.trim());

/** The app cannot open without these. Supabase's Vercel integration adds them. Everything else is asked for where it is used. */
export const REQUIRED = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY'];

/** The live address with no slash at the end. Netlify and Vercel provide it, so APP_URL is optional. */
export function appUrl(): string {
  const { APP_URL, URL: netlify, VERCEL_PROJECT_PRODUCTION_URL: vercel } = process.env;
  const found = APP_URL?.trim() || netlify?.trim() || (vercel && `https://${vercel}`);
  if (!found) throw new HttpError(503, 'Setup is not finished: APP_URL is missing in your hosting settings.');
  return found.replace(/\/$/, '');
}

/** An error whose message is safe to show in the app. `retryAt` is when trying again will work. */
export class HttpError extends Error {
  constructor(public status: number, message: string, public retryAt?: Date) { super(message); }
}
