import { describe, expect, it, vi } from 'vitest';
import { isYes, langOf, spokenPieces } from '../shared/voice.js';
import { spokenTools } from '../server/spoken.js';
import { needsYou } from '../src/lib/insights.js';

describe('voice', () => {
  it('takes only a clear yes as a yes', () => {
    for (const t of ['Yes', 'yes please', 'Yes, go ahead.', 'haan', 'haan ji', 'हाँ', 'हां करो', 'जी हाँ', 'હા', 'હા કરો']) expect(isYes(t), t).toBe(true);
    for (const t of ['', 'no', 'yesterday', 'yes but not today', 'yes change the date', 'ok', 'do it', 'नहीं', 'ના', 'haan nahi', 'what?']) expect(isYes(t), t).toBe(false);
  });

  it('changes nothing without a yes to what Jarvis said, and never approves', async () => {
    const run = vi.fn(async () => 'done');
    const tools = ['get_client', 'create_task', 'update_task', 'run_agent', 'add_lead', 'set_agent'].map((name) => ({ name, description: '', inputSchema: {} as never, run }));
    const use = (asked: boolean, message: string, name: string, input = {}) => spokenTools(true, asked, message, tools).find((t) => t.name === name)!.run(input);
    expect(await use(false, 'Hello', 'get_client')).toBe('done');
    for (const name of ['create_task', 'update_task', 'run_agent', 'add_lead']) await expect(use(true, 'Start Iron Man', name), name).rejects.toThrow('Nothing was changed');
    await expect(use(false, 'Yes', 'run_agent')).rejects.toThrow('Nothing was changed');
    for (const status of ['approved', 'done']) await expect(use(true, 'Yes', 'update_task', { status })).rejects.toThrow('on screen');
    expect(run).toHaveBeenCalledTimes(1);
    expect(await use(true, 'Yes', 'run_agent')).toBe('done');
    expect(spokenTools(true, true, 'Yes', tools).map((t) => t.name)).not.toContain('set_agent');
    expect(spokenTools(false, false, 'Start', tools)).toBe(tools);
  });

  it('reads plain words in short pieces, in the right language', () => {
    expect(spokenPieces('## Hello\n\n- **Two** drafts. See [this](https://a.co).\n\n---')).toEqual(['Hello', 'Two drafts.', 'See this.']);
    expect(spokenPieces('word '.repeat(200)).every((p) => p.length <= 180)).toBe(true);
    expect([langOf('Hi'), langOf('आज'), langOf('આજે')]).toEqual(['en-IN', 'hi-IN', 'gu-IN']);
  });

  it('says what needs the owner without an AI', () => {
    expect(needsYou([], [])).toContain('Nothing needs you');
    const text = needsYou([{ name: 'Acme', status: 'active', insights: [{ tone: 'bad', title: '1 task overdue', detail: '', to: '', action: '' }] }], [{ title: 'New title' }]);
    expect(text).toBe('1 draft is waiting for your decision. The newest is: New title. 1 flag needs a look. Acme: 1 task overdue.');
  });
});
