import { isYes } from '../shared/voice.js';
import type { Tool } from './ai.js';

/** Added to Jarvis's brief when the owner speaks instead of types. */
export const SPOKEN = `The owner is speaking to you, and your reply is read aloud.
- Answer in the language the owner used: English, Hindi or Gujarati. Write Hindi and Gujarati in their own script.
- Use at most 60 words in short sentences. No tables, lists, links or symbols.
- The words come from speech recognition, so a name or number may be wrong. If something does not fit, ask.
- Before you change anything, say in one sentence exactly what you will do, with the client and the agent, and ask for a yes. Do it only after the owner's next message is a clear yes, and do exactly that and nothing more.`;

const READS = /^(get|read|list)_/;
const ON_SCREEN = new Set(['set_agent']);
/** One misheard word must not change anything. This holds whatever the model decides: a change needs a spoken yes to what Jarvis just said, and some changes are never made by voice. */
export function spokenTools(spoken: boolean, asked: boolean, message: string, tools: Tool[]): Tool[] {
  if (!spoken) return tools;
  const yes = asked && isYes(message);
  return tools.filter((t) => !ON_SCREEN.has(t.name)).map((t) => (READS.test(t.name) ? t : {
    ...t, run: async (input) => {
      if (t.name === 'update_task' && (input.status === 'approved' || input.status === 'done')) throw new Error('Approving and closing work is not done by voice. Tell the owner to press the button on screen.');
      if (!yes) throw new Error('Nothing was changed. Say in one sentence what you will do, and ask the owner to say yes.');
      return t.run(input);
    },
  }));
}
