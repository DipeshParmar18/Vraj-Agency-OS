# Vraj Digital Marketing Ai Agency

An operating system for a digital marketing agency run by an AI team. React and TypeScript, Supabase for data, Google's free Gemini API for the agents (Claude is optional and paid), and Netlify for hosting. Everything it needs has a free plan.

You talk to **Jarvis**. Jarvis knows every client, answers from real figures, and gives work to seven specialists. Their drafts wait in **Approvals** until you decide.

| Agent | Job |
|---|---|
| Jarvis | Runs the team and reports to you |
| Iron Man | Google Ads |
| Captain America | SEO |
| Black Widow | Meta Ads |
| Maria Hill | Content and social |
| Spider-Man | Web development |
| Vision | Analytics and conversion rate |
| Scarlet Witch | Sales |

In **AI team** you can change each agent's name, picture, schedule and instructions, and upload skills. The pictures are original drawings. The names belong to Marvel, so keep them inside the app and out of your public marketing.

## See it on your computer

```bash
npm install
npm run dev
```

Open http://localhost:5173. Without any setup it runs on sample data.

## Go live

You need free accounts with GitHub, Supabase, Netlify and Google.

### 1. Supabase

1. Create a project on the free plan. The Mumbai region is closest to India.
2. Open **SQL Editor**. Run each file in `supabase/migrations` once, in number order.
3. Open **Settings, API Keys** and keep the page open for step 3. You need the project URL and the **secret** key.

You do not create any users. The app has one access password instead.

### 2. Gemini key

Open [Google AI Studio](https://aistudio.google.com/apikey) and create an API key in a project with **no billing account**. Without billing, Google cannot charge you.

On the free plan, Google may use what the AI reads and writes to improve its products, and people may review it. Do not put passwords, bank details or private client information in briefs, notes or chats.

### 3. Netlify

1. Choose **Add new project, Import an existing project**, and pick the GitHub repository. Netlify reads its settings from `netlify.toml`.
2. Add these environment variables before the first deploy:

| Name | Value |
|---|---|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SECRET_KEY` | Supabase secret key |
| `APP_PASSWORD` | The password you want to open the app with, at least 12 characters |
| `ENCRYPTION_KEY` | At least 32 random characters, from a password manager |
| `GEMINI_API_KEY` | The key from step 2 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From step 4. You can add them later |

3. Deploy, then open the address Netlify gives you. After you change a variable, deploy again.

Keep a copy of `ENCRYPTION_KEY` in your password manager. If it is lost, you have to connect every integration again.

### 4. Google Ads, Search Console and GA4

One Google sign-in covers all three. Use the Google account that has access to your clients' accounts.

1. In [Google Cloud](https://console.cloud.google.com), create a project and enable these four APIs: **Google Ads API**, **Google Search Console API**, **Google Analytics Data API** and **Google Analytics Admin API**.
2. Set up the OAuth consent screen, then change its publishing status to **In production**. In Testing, Google ends the connection after 7 days.
3. Create an **OAuth client ID** of type **Web application**. Add this redirect address: `https://your-site.netlify.app/api/google-callback`.
4. Put the client ID and secret in Netlify and deploy again.
5. On the **Google Ads API** overview page in the same project, apply for **Explorer** access or higher. Test access cannot read real accounts. Google ended separate developer tokens in September 2026, so you do not need one.
6. In the app, open **Integrations** and choose **Connect Google**. Google may warn that the app is not verified. That is expected for an app only you use.
7. Open a client, then **Data sources**, and choose its account for each service.

### 5. Microsoft Clarity

In Clarity, open the client's project, then **Settings, Data Export, Generate new API token**. Paste it in the client's **Data sources** tab. Clarity shares only the last 1 to 3 days and allows 10 requests a day, so history builds up from the day you connect.

## Skills

A skill is a file that teaches an agent how you want something done, such as a checklist, a method or a tone guide. In **AI team**, open **Add skills** on an agent and upload `.md` or `.txt` files, or a `.zip` or `.skill` package. Only the text in a package is used, and scripts never run.

Each agent can use up to 60,000 characters of skills at once. Turn a skill off to keep it without using it. Upload only skills you trust, because the agent follows them.

## How it runs

- Each day at about 8:00 AM India time, the app refreshes all data and starts the agents that are due. Change the days in **AI team**, or the hour in `netlify/functions/daily-run.mts` (the time there is UTC).
- Each agent works only on active and onboarding clients that have its service ticked.
- One run uses several AI requests. The team stops at the daily number in **Settings**. Google does not publish a fixed free allowance. It has been about 500 requests a day for this model, and it can change.

## Staying free

| Service | Free plan | At the limit |
|---|---|---|
| Netlify | 300 credits a month. Business use is allowed | The site pauses until next month |
| Supabase | 500 MB of data | Saving stops. A project with no activity for a week is paused; the daily run prevents that |
| Gemini | About 500 requests a day | The AI team waits until the next day |

**Claude is the one paid option, and it is off.** The Claude API charges for each use, and a Claude subscription does not cover it. To use it:

1. Add `ANTHROPIC_API_KEY` to your hosting settings and deploy again. Set a spend limit in the Claude Console as well.
2. In **Settings**, set how many Claude requests a day the whole team may use.
3. In **AI team, Set up**, choose Claude for each agent that should use it.

After that many requests, those agents use Gemini until the next day.

## What agents can and cannot do

They read data, read pages on the client's own website, score leads and save drafts. Jarvis can also add tasks and leads, and start other agents.

They cannot search the web, change ad accounts, publish to websites or send messages. After you approve a draft, you put it live and mark it as done.

Meta Ads has no data connection yet. That agent works from the brief and the website.

## Security

- **One password.** The server checks it and signs the browser in for 30 days. Ten wrong tries lock that visitor out for 15 minutes. Changing `APP_PASSWORD` signs out every device.
- **The browser never reaches the database.** Every request goes through the server. Supabase's public keys can read nothing.
- **Keys stay on the server.** Google and Clarity tokens are encrypted with AES-256-GCM, and the app never sends them to a browser.
- **Agents are contained.** An agent working on one client cannot reach another client. Text from web pages and leads is treated as material, never as instructions. The page reader refuses private network addresses.
- **Activity log.** Changes to clients, leads, drafts, agents, skills, connections and settings are recorded, and the app cannot edit the log.

If a key leaks, replace it at its source, update your hosting settings, and deploy again.

## Colors

All colors are at the top of `src/styles.css`, once for light and once for dark. The accent is orange: `#C2410C` in light mode and `#FF7A1F` in dark mode.

## For developers

| Folder | Contents |
|---|---|
| `src` | The React app |
| `api` | Server endpoints, one file each |
| `netlify` | Connects those endpoints, the background worker and the daily run to Netlify |
| `server` | Agent runtime, tools, integrations, encryption |
| `shared` | Agent definitions, metrics and health score, used by both sides |
| `supabase` | Database schema and security rules |
| `tests` | `npm test` runs the real schema and server code on an in-memory Postgres |

To change what an agent knows, edit its `playbook` in `shared/agents.ts`. Run `npm test` before you deploy.

The code also runs on Vercel: add the same variables plus `CRON_SECRET`. Vercel's free Hobby plan is only for personal or non-commercial use, so an agency needs its paid plan there. Vercel does not deploy branches that start with `claude/` (see `git` in `vercel.json`).
