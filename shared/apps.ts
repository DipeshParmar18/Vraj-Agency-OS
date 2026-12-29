/** The choices for who does the agents' work. Gemini works inside this app on the owner's free key. The others are apps of their own. */
export const AI_APPS = [{ id: 'gemini', name: 'Gemini' }, { id: 'claude', name: 'Claude' }, { id: 'chatgpt', name: 'ChatGPT' }, { id: 'antigravity', name: 'Antigravity' }] as const;
export type AppId = (typeof AI_APPS)[number]['id'];
export const appName = (id: AppId) => AI_APPS.find((a) => a.id === id)!.name;

/** The apps that may work as the agents, by the only addresses that a key is ever sent to. */
const APPS: { id: AppId; name: string; back: RegExp; local?: boolean }[] = [
  { id: 'claude', name: 'Claude', back: /^https:\/\/claude\.(ai|com)\/api\/mcp\/auth_callback$/ },
  { id: 'chatgpt', name: 'ChatGPT', back: /^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[\w-]{1,100})$/ },
  { id: 'antigravity', name: 'Google Antigravity', back: /^https:\/\/antigravity\.google\/oauth-callback$/ },
  // The ChatGPT computer app signs in this way. So can any other program, so the owner is told that the name is not checked.
  { id: 'chatgpt', name: 'App on your computer', back: /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?\/callback(\/[\w-]{1,200})?$/, local: true },
];
/** The app behind a return address, or undefined for any other address. */
export const appFor = (redirectUri: string) => APPS.find((a) => a.back.test(redirectUri));

/** The owner's choice, or the AI connected last when that choice is not connected. `apps` starts with the newest. */
export const workingApp = (apps: { app: AppId }[], chosen?: AppId | null): AppId | null =>
  (apps.find((a) => a.app === chosen) ?? apps[0])?.app ?? null;

/** An app on a computer picks a new port each time, so its port is not compared. */
export const sameReturn = (a: string, b: string) => {
  const plain = (u: string) => (appFor(u)?.local ? u.replace(/^(http:\/\/[^/:]+):\d+/, '$1') : u);
  return plain(a) === plain(b);
};

/** The name of the owner's scheduled task in Claude. The README has its text. */
export const CLAUDE_TASK = 'Agency tasks from the app';
/** What the owner types in the app to start work. */
export const START_WORDS = 'Do my open agency tasks';
/** Opens the computer app with the start words typed in, not sent. Antigravity has no such link, and Gemini needs none. */
export const startLink = (id: AppId): string | null => ({
  claude: `claude://claude.ai/new?q=${encodeURIComponent(START_WORDS)}`, // support.claude.com/en/articles/14729294
  chatgpt: `codex://new?prompt=${encodeURIComponent(START_WORDS)}`, // learn.chatgpt.com/docs/reference/commands
  gemini: null,
  antigravity: null,
})[id];
