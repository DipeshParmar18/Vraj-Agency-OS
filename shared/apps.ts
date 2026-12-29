/** The apps that may work as the agents, by the only addresses that a key is ever sent to. */
const APPS: { name: string; back: RegExp; local?: boolean }[] = [
  { name: 'Claude', back: /^https:\/\/claude\.(ai|com)\/api\/mcp\/auth_callback$/ },
  { name: 'ChatGPT', back: /^https:\/\/chatgpt\.com\/(connector_platform_oauth_redirect|connector\/oauth\/[\w-]{1,100})$/ },
  { name: 'Google Antigravity', back: /^https:\/\/antigravity\.google\/oauth-callback$/ },
  // The ChatGPT computer app signs in this way. So can any other program, so the owner is told that the name is not checked.
  { name: 'App on your computer', back: /^http:\/\/(127\.0\.0\.1|localhost)(:\d{1,5})?\/callback(\/[\w-]{1,200})?$/, local: true },
];
/** The app behind a return address, or undefined for any other address. */
export const appFor = (redirectUri: string) => APPS.find((a) => a.back.test(redirectUri));

/** An app on a computer picks a new port each time, so its port is not compared. */
export const sameReturn = (a: string, b: string) => {
  const plain = (u: string) => (appFor(u)?.local ? u.replace(/^(http:\/\/[^/:]+):\d+/, '$1') : u);
  return plain(a) === plain(b);
};

/** What the owner types in the app to start work. */
export const START_WORDS = 'Do my open agency tasks';
