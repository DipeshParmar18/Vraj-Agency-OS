# Vraj Digital Marketing Ai Agency

An operating system for a digital marketing agency run by an AI team. React and TypeScript, Supabase for data and sign-in, Vercel for hosting, and Claude for the agents.

You talk to **Jarvis**. Jarvis knows every client, answers from real figures, and gives work to seven specialists: Google Ads, SEO, Meta Ads, Content & Social, Web Development, Analytics & CRO, and Sales. Their drafts wait in **Approvals** until you decide.

## See it on your computer

```bash
npm install
npm run dev
```

Open http://localhost:5173. Without any setup it runs on sample data.

## Go live

Allow about an hour. You need accounts with GitHub, Supabase, Vercel, the [Claude Console](https://platform.claude.com) and Google Cloud.

### 1. GitHub

Create a **private** repository and upload everything in this folder except `node_modules`.

### 2. Supabase

1. Create a project. The Mumbai region is closest to India.
2. Open **SQL Editor**, paste all of `supabase/migrations/0001_init.sql`, and run it once.
3. Open **Authentication, Sign In / Providers** and turn **off** "Allow new users to sign up".
4. Open **Authentication, Users**, choose **Add user**, and create yourself with a long password.
5. Back in the SQL Editor, make yourself the owner. Use your own email:

   ```sql
   insert into public.members (user_id, role)
   select id, 'owner' from auth.users where email = 'you@example.com';
   ```

6. Open **Settings, API Keys** and copy the project URL, the **publishable** key and the **secret** key.

### 3. Vercel

1. Choose **Add New, Project** and import the GitHub repository. Vercel detects the settings. Use a **Pro** plan: Vercel's terms allow the free Hobby plan only for personal or non-commercial use.
2. Add these environment variables, then deploy:

| Name | Value |
|---|---|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key |
| `SUPABASE_SECRET_KEY` | Supabase secret key. Mark as sensitive |
| `ANTHROPIC_API_KEY` | From the Claude Console, under API keys. Mark as sensitive |
| `APP_URL` | Your live address, such as `https://your-app.vercel.app`, with no slash at the end |
| `ENCRYPTION_KEY` | Output of `openssl rand -base64 32`. Mark as sensitive |
| `CRON_SECRET` | Output of the same command, run again. Mark as sensitive |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From step 4 |

If you connect Supabase through Vercel's **Storage** tab, the three `SUPABASE_` values are added for you.

3. In Supabase, open **Authentication, URL Configuration** and set **Site URL** to the same address as `APP_URL`. Password reset links need it.
4. Sign in to your app, open **Settings** and turn on **two-factor sign-in**.

Keep a copy of `ENCRYPTION_KEY` in a password manager. If it is lost, you have to connect every integration again.

### 4. Google Ads, Search Console and GA4

One Google sign-in covers all three. Use the Google account that has access to your clients' accounts.

1. In [Google Cloud](https://console.cloud.google.com), create a project and enable these four APIs: **Google Ads API**, **Google Search Console API**, **Google Analytics Data API** and **Google Analytics Admin API**.
2. Set up the OAuth consent screen, then change its publishing status to **In production**. In Testing, Google ends the connection after 7 days.
3. Create an **OAuth client ID** of type **Web application**. Add this redirect address: `https://your-app.vercel.app/api/google-callback`.
4. Put the client ID and secret in Vercel and redeploy.
5. On the **Google Ads API** overview page in the same project, apply for **Explorer** access or higher. Test access cannot read real accounts. Google ended separate developer tokens in September 2026, so you do not need one.
6. In the app, open **Integrations** and choose **Connect Google**. Google may warn that the app is not verified. That is expected for an app only you use.
7. Open a client, then **Data sources**, and choose its account for each service.

### 5. Microsoft Clarity

In Clarity, open the client's project, then **Settings, Data Export, Generate new API token**. Paste it in the client's **Data sources** tab. Clarity shares only the last 1 to 3 days and allows 10 requests a day, so history builds up from the day you connect.

## How it runs

- Each day, between 8:00 and 9:00 AM India time, the app refreshes all data and starts the agents that are due. Change the days in **AI team**, or the hour in `vercel.json` (the time there is UTC).
- Each agent works only on active and onboarding clients that have its service ticked.
- The AI team stops when it reaches the monthly budget in **Settings**. The figure is an estimate from token prices. One run can go slightly past the limit. Set a spend limit in the Claude Console as well.

## What agents can and cannot do

They read data, read pages on the client's own website, search the web, score leads and save drafts. Jarvis can also add tasks and leads, and start other agents.

They cannot change ad accounts, publish to websites or send messages. After you approve a draft, you put it live and mark it as done.

Meta Ads has no data connection yet. That agent works from the brief and the website.

## Security

- **One owner.** Supabase refuses to read or write anything for anyone else, whatever the browser sends. The server checks the same rule again on every request.
- **Two-factor.** Once it is on, a password alone gets nothing from the database.
- **Keys stay on the server.** Google and Clarity tokens are encrypted with AES-256-GCM, in a table no browser can read.
- **Agents are contained.** An agent working on one client cannot reach another client. Text from web pages and leads is treated as material, never as instructions. The page reader refuses private network addresses.
- **Activity log.** Changes to clients, leads, drafts, connections and settings are recorded, and the app cannot edit the log.

If a key leaks, replace it at its source, update Vercel, and redeploy.

## Colors

All colors are at the top of `src/styles.css`, once for light and once for dark. The accent is orange: `#C2410C` in light mode and `#FF7A1F` in dark mode.

## For developers

| Folder | Contents |
|---|---|
| `src` | The React app |
| `api` | Server endpoints, one file each |
| `server` | Agent runtime, tools, integrations, encryption |
| `shared` | Agent definitions, metrics and health score, used by both sides |
| `supabase` | Database schema and security rules |
| `tests` | `npm test` runs the real schema and server code on an in-memory Postgres |

To change what an agent knows, edit its `playbook` in `shared/agents.ts`. Run `npm test` before you deploy. Vercel deploys every change to `main`. Branches that start with `claude/` are not deployed (see `git` in `vercel.json`).
