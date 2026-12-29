import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { claudeLink, setupFile } from '../shared/setup-file.js';

const ADDRESS = 'https://app.test/mcp';
const BLOCK = `[mcp_servers.agency]\r\nurl = "${ADDRESS}"\r\n`;

describe('the setup file', () => {
  it('fills in the Claude form with the address', () => {
    const q = new URL(claudeLink(ADDRESS)).searchParams;
    expect([q.get('modal'), q.get('connectorName'), q.get('connectorUrl')]).toEqual(['add-custom-connector', 'Agency', ADDRESS]);
  });
  it('downloads nothing and leaves script protection on', () => {
    const file = setupFile(ADDRESS);
    expect(file).not.toMatch(/bypass|unrestricted|invoke-|iex|curl|webclient/i);
    expect(file.replaceAll('\r\n', '')).not.toMatch(/[\r\n]|[^\x20-\x7e]/);
    expect(Math.max(...file.split('\r\n').map((l) => l.length))).toBeLessThan(8000); // the longest line that Windows runs
  });
  it('refuses an address that could carry a command', () => {
    for (const bad of ['http://app.test/mcp', 'https://app.test/mcp" & calc', 'https://app.test/%PATH%/mcp']) expect(() => setupFile(bad)).toThrow();
  });
});

// Runs the real file against made-up settings. Needs Windows, so .github/workflows/setup-file.yml runs it there.
describe.runIf(process.platform === 'win32')('the setup file on Windows', () => {
  const run = (prepare: (home: string) => void) => {
    const home = join(mkdtempSync(join(tmpdir(), 'setup-')), "O'Neil & Co (1)");
    mkdirSync(home);
    prepare(home);
    const file = join(home, 'Set-up-Agency.cmd');
    const text = setupFile(ADDRESS), open = /^start "" /m;
    expect(text).toMatch(open);
    writeFileSync(file, text.replace(open, 'echo OPENS ')); // shows the page's address instead of opening it
    const env: NodeJS.ProcessEnv = { ...process.env, USERPROFILE: home };
    delete env.CODEX_HOME;
    const go = () => spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', 'Set-up-Agency.cmd'], { cwd: home, env, input: '\r\n\r\n\r\n', encoding: 'utf8' }).stdout;
    return { home, go, out: go(), toml: join(home, '.codex', 'config.toml'), json: join(home, '.gemini', 'config', 'mcp_config.json') };
  };
  const folder = (...parts: string[]) => mkdirSync(join(...parts), { recursive: true });

  it('says so when no app is there, and still opens Claude', () => {
    const r = run(() => {});
    expect(r.out.match(/Not found/g)).toHaveLength(2);
    expect(r.out).toContain(`OPENS "${claudeLink(ADDRESS)}"`);
    expect(existsSync(join(r.home, '.codex')) || existsSync(join(r.home, '.gemini'))).toBe(false);
  });
  it('adds the address to apps without settings', () => {
    const r = run((h) => { folder(h, '.codex'); folder(h, '.gemini', 'antigravity'); });
    expect(readFileSync(r.toml, 'utf8')).toBe(`\r\n${BLOCK}`);
    expect(JSON.parse(readFileSync(r.json, 'utf8'))).toEqual({ mcpServers: { agency: { serverUrl: ADDRESS } } });
  });
  it('keeps the settings that are there, keeps a copy, and adds only once', () => {
    const toml = 'model = "x"\n[mcp_servers.other]\nurl = "https://other.test"';
    const json = { note: 'h\u00e9llo <b>', mcpServers: { other: { command: 'npx', args: ['-y'], env: {}, deep: { a: { b: { c: [1, { d: null }] } } } } } };
    const r = run((h) => {
      folder(h, '.codex'); writeFileSync(join(h, '.codex', 'config.toml'), toml);
      folder(h, '.gemini', 'config'); writeFileSync(join(h, '.gemini', 'config', 'mcp_config.json'), JSON.stringify(json));
    });
    const check = () => {
      expect(readFileSync(r.toml, 'utf8')).toBe(`${toml}\r\n${BLOCK}`);
      expect(JSON.parse(readFileSync(r.json, 'utf8'))).toEqual({ ...json, mcpServers: { ...json.mcpServers, agency: { serverUrl: ADDRESS } } });
      expect(readFileSync(`${r.toml}.before-agency`, 'utf8')).toBe(toml);
      expect(readFileSync(`${r.json}.before-agency`, 'utf8')).toBe(JSON.stringify(json));
    };
    check();
    expect(r.go().match(/Already added/g)).toHaveLength(2);
    check();
  });
  it('leaves settings alone that it cannot read', () => {
    const r = run((h) => {
      folder(h, '.codex'); writeFileSync(join(h, '.codex', 'config.toml'), 'mcp_servers = {}\n');
      folder(h, '.gemini', 'config'); writeFileSync(join(h, '.gemini', 'config', 'mcp_config.json'), '{ broken');
    });
    expect(r.out.match(/Could not add it/g)).toHaveLength(2);
    expect(readFileSync(r.toml, 'utf8')).toBe('mcp_servers = {}\n');
    expect(readFileSync(r.json, 'utf8')).toBe('{ broken');
  });
});
