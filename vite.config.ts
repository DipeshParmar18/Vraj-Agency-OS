import react from '@vitejs/plugin-react';
import { existsSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';

/** Runs the files in /api during `npm run dev`, the same way Vercel does in production. */
function localApi(): Plugin {
  return {
    name: 'local-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const name = /^\/(mcp|oauth\/|\.well-known\/oauth-)/.test(req.url ?? '') ? 'connect' : req.url?.match(/^\/api\/([a-z-]+)(?:\?|$)/)?.[1];
        if (!name || !existsSync(`api/${name}.ts`)) return next();
        try {
          const mod = await server.ssrLoadModule(`/api/${name}.ts`);
          const fn = mod[req.method ?? 'GET'];
          if (!fn) { res.statusCode = 405; return res.end(); }
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const out: Response = await fn(new Request(`http://${req.headers.host}${req.url}`, {
            method: req.method, headers: req.headers as Record<string, string>, body: chunks.length ? Buffer.concat(chunks) : undefined,
          }));
          res.statusCode = out.status;
          out.headers.forEach((v, k) => res.appendHeader(k, v));
          if (out.body) for await (const part of out.body) res.write(part);
          res.end();
        } catch (e) { next(e); }
      });
    },
  };
}

export default defineConfig(({ command, mode }) => {
  if (mode !== 'test') Object.assign(process.env, { ...loadEnv(mode, process.cwd(), ''), ...process.env });
  return {
    plugins: [react(), localApi()],
    build: { target: 'es2023' },
    // The preview with sample data: on request, or on your computer before setup. No setting or key reaches the browser.
    define: { 'import.meta.env.VITE_DEMO': JSON.stringify(process.env.VITE_DEMO === '1' || (command === 'serve' && mode === 'development' && !process.env.SUPABASE_URL) ? '1' : '') },
  };
});
