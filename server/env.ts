import { firstEnv } from './supabase-env.js';

/** Reads a required environment variable, from the first of these names that is set. The error names the variable, never a value. */
export function env(...names: string[]): string {
  const v = firstEnv(names);
  if (!v) throw new HttpError(503, `Setup is not finished: ${names.at(-1)} is missing in Vercel.`);
  return v;
}
export const hasEnv = (name: string) => Boolean(process.env[name]?.trim());

/** An error whose message is safe to show in the app. */
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
