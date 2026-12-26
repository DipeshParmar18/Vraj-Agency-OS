/** Reads a required environment variable. The error names the variable, never a value. */
export function env(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new HttpError(503, `Setup is not finished: ${name} is missing in Vercel.`);
  return v;
}
export const hasEnv = (name: string) => Boolean(process.env[name]?.trim());

/** An error whose message is safe to show in the app. */
export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
