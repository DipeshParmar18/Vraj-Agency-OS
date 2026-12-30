# Vraj Digital Marketing Ai Agency

An operating system for a digital marketing agency run by an AI team. React and TypeScript, Supabase for data and sign-in, and Vercel for hosting. The agents work through your own AI app (Claude, ChatGPT or Google Antigravity), on the plan you already have. They can also use Google's free Gemini API or the paid Claude API. Without any of these, the agents are off and everything else works.

You talk to **Jarvis**. Jarvis knows every client, answers from real figures, and gives work to eight specialists. Their drafts wait in **Approvals** until you decide.

| Agent | Job |
|---|---|
| Jarvis | Runs the team and reports to you |
| Iron Man | Google Ads |
| Captain America | SEO |
| Black Widow | Meta Ads |
| Maria Hill | Articles, website copy and emails |
| Thor | Social media profiles, posts, and prompts for pictures and videos |
| Spider-Man | Web development |
| Vision | Analytics and conversion rate |
| Scarlet Witch | Sales |

In **Agents** you can change each agent's name, picture, schedule and instructions, and upload skills. The pictures are original drawings. The names belong to Marvel, so keep them inside the app and out of your public marketing.

## See it on your computer

```bash
npm install
npm run dev
```

Open http://localhost:5173. Without any setup it runs on sample data.

## Go live

You need free accounts with GitHub, Vercel and Supabase.

### 1. Vercel and Supabase

1. In Vercel, import the GitHub repository as a new project.
2. In the project, open **Storage** and connect a Supabase project on the free plan. This adds `SUPABASE_URL` and `SUPABASE_SECRET_KEY`. The Mumbai region is closest to India.
3. In Supabase, open **SQL Editor** and run each file in `supabase/migrations` once, in number order.
4. In Supabase, open **Authentication, URL Configuration** and set **Site URL** to your live address, such as `https://your-app.vercel.app`. The links in emails open this address.
5. In **Authentication, Sign In / Providers, Email**, keep **Confirm email** on. The app sends no links without it.
6. Deploy.

### 2. Your account

First set the one email address that may use the app. In Supabase, open **SQL Editor** and run this with your own address, in small letters:

```sql
insert into public.owner (email) values ('you@example.com')
on conflict (only_one) do update set email = excluded.email;
```

Then open the app and choose **Create your account**. Enter the same address and a password, then open the link that arrives in the same browser. In another browser you are asked for the password once more. The app sends no link to any other address.

Supabase's built-in email service sends 2 emails an hour, and Supabase says it delivers only to members of your Supabase organization. To use any other address, add your own email service (SMTP) in Supabase. To change the owner later, run the same SQL with the new address.

### 3. Optional settings

Add these in Vercel under **Settings, Environment Variables** when you need them, then deploy again.

| Name | What it is for |
|---|---|
| `ENCRYPTION_KEY` | Connecting Google or Clarity. At least 32 random characters from a password manager. Keep a copy: if it is lost, you have to connect every integration again |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Ads, Search Console and GA4, from step 4 |
| `CRON_SECRET` | The daily run. Any long random text |
| `GEMINI_API_KEY` | Turns the agents on for free, from [Google AI Studio](https://aistudio.google.com/apikey). Use a project with **no billing account**, so Google cannot charge you |

On Gemini's free plan, Google may use what the AI reads and writes to improve its products, and people may review it. Do not put passwords, bank details or private client information in briefs, notes or chats.

### 4. Google Ads, Search Console and GA4

One Google sign-in covers all three. Use the Google account that has access to your clients' accounts.

1. In [Google Cloud](https://console.cloud.google.com), create a project and enable these four APIs: **Google Ads API**, **Google Search Console API**, **Google Analytics Data API** and **Google Analytics Admin API**.
2. Set up the OAuth consent screen, then change its publishing status to **In production**. In Testing, Google ends the connection after 7 days.
3. Create an **OAuth client ID** of type **Web application**. Add this redirect address: `https://your-app.vercel.app/api/google-callback`.
4. Put the client ID and secret in Vercel, with `ENCRYPTION_KEY`, and deploy again.
5. On the **Google Ads API** overview page in the same project, apply for **Explorer** access or higher. Test access cannot read real accounts. Google ended separate developer tokens in September 2026, so you do not need one.
6. In the app, open **Integrations** and choose **Connect Google**. Google may warn that the app is not verified. That is expected for an app only you use.
7. Open a client, then **Data sources**, and choose its account for each service.

### 5. Microsoft Clarity

In Clarity, open the client's project, then **Settings, Data Export, Generate new API token**. Paste it in the client's **Data sources** tab. Clarity shares only the last 1 to 3 days and allows 10 requests a day, so history builds up from the day you connect.

## Claude, ChatGPT or Gemini

In the app, open **Integrations, Connect your AI**, pick one and follow its steps. You can connect more than one. Claude, ChatGPT and Antigravity are apps on your own plan and need no AI key. Gemini works inside this app on your own free key.

| App | What is allowed (checked 29 December 2026) |
|---|---|
| Claude | Every plan. The free plan allows [one custom connector](https://claude.com/docs/connectors/custom/remote-mcp) |
| ChatGPT | The [computer app](https://learn.chatgpt.com/docs/extend/mcp?surface=desktop), in Codex. On the website, OpenAI lists only [Business, Enterprise and Edu](https://help.openai.com/en/articles/12584461) |
| Gemini, inside this app | A free key from [Google AI Studio](https://aistudio.google.com/api-keys). [India is supported](https://ai.google.dev/gemini-api/docs/available-regions). Keep billing off in that Google project. On the free plan, Google may use and review [what is sent](https://ai.google.dev/gemini-api/terms) |
| Gemini app | [Only in the US](https://support.google.com/gemini/answer/17209137), so it is not offered here |
| Google Antigravity | A [free Google app](https://antigravity.google/pricing) that runs on Gemini, with a weekly limit |

**One setup.** On Windows, **Download setup for Windows** in Integrations gives a small file that adds the address to the ChatGPT app (`~/.codex/config.toml`) and Antigravity (`~/.gemini/config/mcp_config.json`), and opens Claude's form already filled in. It is written by `shared/setup-file.ts`. It downloads nothing, holds no key, and keeps a copy of any settings file it changes. You still press **Allow** once in each app.

**Run.** Each task that is given to an agent has a **Run** button, on the board and in the list. It starts that agent here in the app, on the Gemini key. While it works, the task shows each step. If nothing is set up, **Run** asks for the one missing step and then starts. Work done here never needs permission in Claude or another app. Connecting Gemini also makes it the **Working AI**; you can switch back.

**Start by itself.** When you assign a task to an agent, the agent starts at once, with Gemini or with Claude. Starter tasks and follow-up reminders wait for **Run**, so a new client does not start ten runs at the same time.

For Claude, the app starts a [scheduled task](https://code.claude.com/docs/en/routines) in your Claude account, which works through the agency connector. This needs a paid Claude plan (Pro or higher) and has no extra cost: each run counts towards the plan's limits, with at most 30 starts an hour. Anthropic calls this feature a research preview, so it can change. To set it up once:

1. In Claude, create a scheduled task named **Agency tasks from the app**, with only the agency connector and this text: *Call list_tasks on the agency connector. For each task in start_now, one at a time, call start_work with its task_id, follow the brief it returns, and call finish_work. Call list_tasks again and repeat until start_now is empty. If start_now is empty at the start, stop. Use only this connector. Never send or publish anything.*
2. Edit it, add an **API** trigger, and press **Generate token**.
3. In the app, open **Integrations, Claude** and paste the Fire URL and the token. The app saves them encrypted, and the token can only start that one task.

If a run needs your permission for the connector, set its tools to **Always allow** in Claude, under **Customize, Connectors**. A task shows **Claude is working** with a link to watch it. If there is no result after an hour, **Run** comes back. If Claude cannot start, the task goes back to **To do** and the app says why.

**Senior check.** Before a task moves to **Review**, a second AI call scores the work from 1 to 10. Below 7, the agent improves its drafts, at most twice. You see the last score and its reason. If the check cannot run, you get the work without a score. It applies to work done inside this app, and uses a few more of the day's requests.

**Website check.** On a client's page, **Website check** reads the client's own site: robots.txt, the sitemap and up to 15 pages. It lists what to fix, and **Make a task** hands the fixes to the right agent. It is free and needs no AI. Agents with client work use the same check, and reuse one from the last day. It cannot judge speed scores, backlinks or design.

**Talk.** On the Jarvis page, **Talk** starts a spoken conversation in English, Hindi or Gujarati, in Chrome or Edge. It uses the browser's free speech service, which gets the sound: Google in Chrome, Microsoft in Edge. The microphone is on only during a talk, and turns off after silence. Jarvis reads a change back and makes it only after a clear spoken yes. Approving work and switching agents are never done by voice. Without an AI key, Jarvis can only say what needs you today.

**Free backup.** With a [Groq](https://console.groq.com/keys) key in **Integrations, Gemini**, Groq carries on when Gemini is at its limit or busy. Its [limits](https://console.groq.com/docs/rate-limits) are small (about 8,000 tokens a minute and 100 requests a day for each model), so long skills are shortened and big tasks can run out of time. Groq says it [does not keep requests by default](https://console.groq.com/docs/your-data), except for up to 30 days to look into errors or abuse.

**Switch any time.** **Working AI**, in **Tasks** and in **Integrations**, chooses which connected app does the agents' work. Only that app can start tasks; another app is told who was chosen, and can only finish what it already started. Until you choose, the app connected last does the work. **Start work** opens the Claude or ChatGPT computer app with the words typed in. With Gemini, it starts every task in **To do** that is given to an agent, right in this app; each task moves to **Review**, or back to **To do** if the run fails. Antigravity has no such link, so you copy them.

Then give an agent a task in the app, and type **Do my open agency tasks** in a new chat. The AI reads the task, takes on that agent's brief and skills, does the work, and moves the task to **Review**. Drafts wait in **Approvals**. Without automatic start, work begins only when you ask. It counts towards your plan's limits in that app. The daily schedule and the Jarvis chat page need the Gemini key or another AI key.

The pasted Gemini key is tested with one small request, then saved encrypted with a key made from `SUPABASE_SECRET_KEY`. It never goes back to a browser. If you replace the Supabase key, paste the Gemini key again. `GEMINI_API_KEY` in your hosting settings also works, and is used first.

How it works: `/mcp` is a remote MCP server with OAuth sign-in. Your password here and your account there are never shared. Disconnect an app in **Integrations** at any time.

## Skills

A skill is a file that teaches an agent how you want something done, such as a checklist, a method or a tone guide. In **AI team**, open **Add skills** on an agent and upload `.md` or `.txt` files, or a `.zip` or `.skill` package. Only the text in a package is used, and scripts never run.

Each agent can use up to 60,000 characters of skills at once. Turn a skill off to keep it without using it. Upload only skills you trust, because the agent follows them.

## How it runs

- With `CRON_SECRET` set, the app refreshes all data each day between 8:00 and 9:00 AM India time and starts the agents that are due. Change the days in **AI team**, or the hour in `vercel.json` (the time there is UTC).
- Each agent works only on active and onboarding clients that have its service ticked.
- One run uses several AI requests. The team stops at the daily number in **Settings**. Google does not publish a fixed free allowance. It has been about 500 requests a day for this model, and it can change.

## Staying free

| Service | Free plan | At the limit |
|---|---|---|
| Vercel | The Hobby plan, for personal and non-commercial use only | The site pauses until the limit resets |
| Supabase | 500 MB of data | Saving stops. A project with no activity for a week is paused; the daily run prevents that |
| Gemini | About 500 requests a day | Groq carries on if you connected it. Otherwise the AI team waits until the next day |

**Claude is the one paid option, and it is off.** The Claude API charges for each use, and a Claude subscription does not cover it. To use it:

1. Add `ANTHROPIC_API_KEY` to your hosting settings and deploy again. Set a spend limit in the Claude Console as well.
2. In **Settings**, set how many Claude requests a day the whole team may use.
3. In **Agents, Set up**, choose Claude for each agent that should use it.

After that many requests, those agents use Gemini until the next day, or stop if Gemini is not connected.

## What agents can and cannot do

They read data, read pages on the client's own website, find businesses on OpenStreetMap, check the first page of a lead's website, add and score leads, and save drafts. Jarvis can also add tasks and give them to agents, read their scorecards, start them, and switch them on or off when you ask. Only you approve work.

**Tasks** move through five stages: To do, In progress, Review, Approved, Done. A new client can start with starter tasks for the services you choose (`shared/tasks.ts`). **Agent KPIs** scores each agent on client goals (60%), tasks done on time (20%) and drafts you approved (20%). **Flags** lists late tasks, missed goals and broken data. All of this works without an AI.

They cannot search the web, change ad accounts, publish to websites or send messages. After you approve a draft, you put it live and mark it as done.

The **Sales** section works without an AI: find businesses on a free map (pick a type, a city and the service to offer, then filter the results), check a website, score the lead, and start from a ready first message. A lead is qualified at 70 or more out of 100, and only with a contact and a need. The standard is in `shared/sales.ts`.

When the Sales agent works through a connected AI app, it can also search the web and save what it finds straight into **Sales**, each lead with the page it came from. It never saves the same business twice, and saves at most 100 for each run. Open a task (**See leads** on its card) for the agent's summary, all its leads and a file for Excel.

## From a lead to the final payment

**Lead to payment** in the menu lists every step and what is waiting in each. None of it needs an AI or a paid service. The sums, dates and standard texts are in `shared/deals.ts`.

- **Meetings, Proposals, Agreements:** when a client accepts a proposal, **They said yes** adds the client, its starter tasks and onboarding checklist, and drafts the agreement and the first invoice. It is safe to press again if the connection drops.
- **Invoices:** the database gives the number when an invoice is issued (`VDM/2627/0001`, starting again each 1 April) and then locks it. Set your address, UPI ID, bank details and GSTIN in **Invoices, Your business details**. GST is never added without a GSTIN.
- **Payments:** part payments, TDS held back by the client, and reminders.
- **Sending:** the app never sends anything. It opens your own email or WhatsApp with the text filled in, and the browser saves each document as a PDF.
- The agreement is a plain starting text, not legal advice.

Meta Ads has no data connection yet. That agent works from the brief and the website.

## Security

- **One owner.** Supabase checks the email and password, and the server lets in only the owner's email. A password counts only after a link sent to that email was opened. A new password signs out every device.
- **Limited tries.** Ten tries lock a visitor out for 15 minutes. A sign-in lasts 30 days.
- **The browser never reaches the database.** Every request goes through the server. Supabase's public keys can read nothing.
- **Keys stay on the server.** Google and Clarity tokens are encrypted with AES-256-GCM, and the app never sends them to a browser.
- **Agents are contained.** An agent working on one client cannot reach another client. Text from web pages and leads is treated as material, never as instructions. The page reader refuses private network addresses.
- **Connected apps.** Only Claude, ChatGPT, Google Antigravity and programs on the owner's own computer can be connected, and only after the signed-in owner presses Allow. Keys last an hour, renew themselves, and are saved only as fingerprints. A new password disconnects every app. A connected app cannot approve, send, or change invoices or settings.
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

Vercel does not deploy branches that start with `claude/` (see `git` in `vercel.json`). The `netlify` folder lets the same code run on Netlify instead.
