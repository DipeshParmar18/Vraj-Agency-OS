/** The apps that may work as the agents, by the only addresses that a key is ever sent to. */
const APPS: { name: string; back: RegExp }[] = [
  { name: 'Claude', back: /^https:\/\/claude\.(ai|com)\/api\/mcp\/auth_callback$/ },
  { name: 'ChatGPT', back: /^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[\w-]{1,100})$/ },
];
/** The app behind a return address, or undefined for any other address. */
export const appFor = (redirectUri: string) => APPS.find((a) => a.back.test(redirectUri))?.name;

/** What the owner types in the app to start work. */
export const START_WORDS = 'Do my open agency tasks';
