import type { Config } from '@netlify/functions';
import * as agents from '../../api/agents.js';
import * as connect from '../../api/connect.js';
import * as data from '../../api/data.js';
import * as googleCallback from '../../api/google-callback.js';
import * as googleStart from '../../api/google-start.js';
import * as jarvis from '../../api/jarvis.js';
import * as places from '../../api/places.js';
import * as session from '../../api/session.js';
import * as siteCheck from '../../api/site-check.js';
import * as sources from '../../api/sources.js';

type Handler = (request: Request) => Promise<Response>;
const ROUTES = new Map<string, Record<string, Handler>>(Object.entries({
  agents, connect, data, jarvis, places, session, sources, 'site-check': siteCheck, 'google-callback': googleCallback, 'google-start': googleStart,
}));

/** Every request from the app's pages. */
export default async (request: Request) => {
  const path = new URL(request.url).pathname;
  const handler = ROUTES.get(/^\/(mcp$|oauth\/|\.well-known\/)/.test(path) ? 'connect' : path.replace('/api/', ''))?.[request.method];
  return handler ? handler(request) : Response.json({ error: 'Not found.' }, { status: 404 });
};

export const config: Config = {
  path: ['/mcp', '/oauth/*', '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp', '/.well-known/oauth-authorization-server', '/api/connect', '/api/agents', '/api/data', '/api/jarvis', '/api/places', '/api/session', '/api/sources', '/api/site-check', '/api/google-callback', '/api/google-start'],
};
