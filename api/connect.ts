import { createMcpHandler } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { allow, AllowRequest, appOfKey, connectedApps, mcpUrl, OAuthError, register, resourceInfo, serverInfo, token, workingNow } from '../server/app-links.js';
import { claudeStarts } from '../server/claude-run.js';
import { appServer } from '../server/app-tools.js';
import { appUrl, hasEnv, HttpError } from '../server/env.js';
import { geminiSince } from '../server/ai.js';
import { groqConnected } from '../server/groq.js';
import { adminDb, handle, json, must, requireOwner } from '../server/http.js';

// Everything the owner's AI apps need, in one file, because Vercel's free plan allows 12 server functions.
// vercel.json sends /mcp, /oauth/* and /.well-known/oauth-* here.

type Part = 'mcp' | 'register' | 'token' | 'resource' | 'server' | 'apps';
function partOf(request: Request): Part {
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === '/mcp') return 'mcp';
  if (pathname.startsWith('/.well-known/oauth-protected-resource')) return 'resource';
  if (pathname.startsWith('/.well-known/oauth-authorization-server')) return 'server';
  if (pathname === '/oauth/register') return 'register';
  if (pathname === '/oauth/token') return 'token';
  return (searchParams.get('part') as Part) ?? 'apps';
}

async function mcp(request: Request): Promise<Response> {
  const db = adminDb();
  const app = await appOfKey(request, db);
  if (!app) return Response.json({ error: 'invalid_token' }, { status: 401, headers: { 'Cache-Control': 'no-store', 'WWW-Authenticate': `Bearer resource_metadata="${appUrl()}/.well-known/oauth-protected-resource/mcp"` } });
  return createMcpHandler(() => appServer(db, app), { responseMode: 'json', onerror: (e) => console.error('mcp', e.message) }).fetch(request);
}

async function oauth(run: () => unknown, status = 200): Promise<Response> {
  try { return json(await run(), status); }
  catch (e) { if (e instanceof OAuthError) return json({ error: e.code, error_description: e.message }, 400); throw e; }
}

export const GET = handle(async (request) => {
  switch (partOf(request)) {
    case 'mcp': return mcp(request);
    case 'resource': return json(resourceInfo());
    case 'server': return json(serverInfo());
    case 'apps': {
      const db = await requireOwner(request);
      const [apps, working, since, groq, claude_starts] = await Promise.all([connectedApps(db), workingNow(db), geminiSince(db), groqConnected(db), claudeStarts(db)]);
      return json({ address: mcpUrl(), apps, working, gemini: since ? (hasEnv('GEMINI_API_KEY') ? 'hosting' : 'saved') : null, groq, claude_starts });
    }
    default: throw new HttpError(405, 'Not allowed.');
  }
});

export const POST = handle(async (request) => {
  switch (partOf(request)) {
    case 'mcp': return mcp(request);
    case 'register': return oauth(async () => register(await request.json().catch(() => null)), 201);
    case 'token': return oauth(async () => token(adminDb(), new URLSearchParams(await request.text())));
    case 'apps': {
      const db = await requireOwner(request);
      const parsed = AllowRequest.safeParse(await request.json().catch(() => null));
      if (!parsed.success) throw new HttpError(400, 'This request is not complete. Start again from the app.');
      return json({ url: await allow(db, parsed.data) });
    }
    default: throw new HttpError(405, 'Not allowed.');
  }
});

export const DELETE = handle(async (request) => {
  if (partOf(request) === 'mcp') return mcp(request);
  if (partOf(request) !== 'apps') throw new HttpError(405, 'Not allowed.');
  const db = await requireOwner(request);
  const id = z.object({ id: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!id.success) throw new HttpError(400, 'Choose an app.');
  must(await db.from('app_links').delete().eq('id', id.data.id).select('id'));
  return json({ ok: true });
});
