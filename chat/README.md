# CoreOs.ai chat

The CoreOs.ai chat app: one React codebase for the website and, in Phase 5, the
Android app. It is separate from the company website in the folder above.

**Status: Phase 1 of 5.** Email-code sign-in, one live streamed chat with three
models, limits, spending cap, kill switch, legal pages and account deletion. History, markdown, Sorani, the
landing page, Netlify and Android come in later phases.

The app opens in English, with Arabic one tap away. Replies follow the language
the user writes in.

## Put in the models and the key

In the Supabase dashboard, open the `coreos-ai-chat` project, then
**Edge Functions > Secrets**, and add:

| Secret | What to paste |
| --- | --- |
| `OPENROUTER_API_KEY` | your key from https://openrouter.ai/keys |
| `VERANO_MODEL_ID` | model id for fast, everyday chat |
| `AURELIS_MODEL_ID` | model id for deeper reasoning |
| `CALYX_MODEL_ID` | model id for creative writing |

A model id is the `provider/model-name` text on its page at
https://openrouter.ai/models. To swap a model later, change its secret. No code
change or app update is needed.

**Check the price.** Each model has a price ceiling (below). OpenRouter refuses a
model that costs more, and the app shows "The reply failed". Raise the ceiling
in `model_limits` if you want a dearer model.

## Limits, spending cap and kill switch

In the dashboard's **Table Editor**. Changes apply to the next message.

`app_settings` (one row):

| Column | Now | Meaning |
| --- | --- | --- |
| `ai_enabled` | true | **Kill switch.** Set to false to stop all AI replies |
| `daily_cap_usd` | 5.00 | Most the AI may cost per day, all users together |
| `max_message_chars` | 4000 | Longest message |
| `max_context_chars` | 32000 | Most earlier chat sent along with a message |

`model_limits` (one row per model):

| Model | Messages per user per day | Longest reply (tokens) | Price ceiling per 1M, in / out |
| --- | --- | --- | --- |
| verano | 50 | 2000 | $0.50 / $2.50 |
| aurelis | 10 | 6000 | $3 / $15 |
| calyx | 20 | 3000 | $2 / $10 |

Days start at midnight in Baghdad. Before each AI call the most it could cost is
reserved, then replaced by the real cost, so the app can say "today's limit" a
little before the cap. Also set a credit limit on the key itself at OpenRouter,
as a second lock.

## Sign-in emails

Supabase sends a link by default, not a code. In **Authentication > Email
Templates**, paste `supabase/templates/code.html` into both **Magic link** and
**Confirm sign up**, and set the code length to 6 digits and expiry to 600 seconds.

Supabase's built-in email only reaches members of your Supabase team and sends 2
an hour. Before anyone else can sign in, connect your own email service under
**Authentication > SMTP**. That needs a domain you own.

## Owner page

Sign in, open the menu and tap **Owner settings** (`/owner`). It changes the model
behind each name, daily limits, price limits, the spending cap, the on/off switch
and the company facts. Changes apply to the next message, with no deploy.

It is only for the emails in the `admins` table. Add yours once, in lower case, in
the Supabase Table Editor. The app cannot change that list. The OpenRouter key is
not on this page; it stays in Supabase secrets.

## Publishing updates automatically

Link the Netlify project to this repository once, with the base directory `chat`
and the branch to publish. After that every push to the branch is built and put
online. `chat/netlify.toml` holds the settings. 
`https://coreos-ai-chat.netlify.app` is already allowed to use the chat function;
add any other address, such as your own domain, to the `ALLOWED_ORIGINS` secret.

## What the models know about CoreOs

All three read `app_settings.company_facts` before every reply. Edit it in the
Supabase Table Editor and the next message uses it. The text is not kept in this
repository. Put only public information there: users can often get an AI to repeat
what it was given. It is sent with every message, so shorter is cheaper.

## Legal pages

`/privacy`, `/terms`, `/support` and `/delete-account` are written in
`src/legal.ts`, in English and Arabic. They are drafts, not legal advice: have a
lawyer review them. Highlighted text in [square brackets] is a business fact that
must be filled in before launch. Users confirm they are 18 or older, and can
delete their account themselves on `/delete-account`.

## The live project

Supabase project `coreos-ai-chat` (Frankfurt), `https://uihvrkycenkzzanqdcfv.supabase.co`.
The tables and the `chat` function are deployed. After changing them here, run
`npx supabase link`, `npx supabase db push` and `npx supabase functions deploy chat`.

## Run it on a computer

Node 24 or newer:

```bash
cd chat
npm install
cp .env.example .env.local   # fill in the two public values
npm run dev                  # http://localhost:5173
```

## Demo file

`npm run build:demo` makes `coreos-ai-demo.html`: the same screens with sample
replies, in one file that opens in any browser, even offline. It needs no keys,
sends nothing and is labelled as a demo.

## Tests

```bash
npm run build           # type check and build
npm test                # database rules and the function, on a throwaway Postgres
npm run check:function  # type check the Edge Function
```

GitHub Actions also runs `scripts/full-stack-test.mjs` against the full Supabase
stack: real sign-in emails, access rules and streaming. The AI is a stand-in.

## Where things are

| Path | What |
| --- | --- |
| `supabase/migrations/` | tables, access rules, limits, spending cap |
| `supabase/functions/chat/models.ts` | names and system prompts of the 3 models |
| `supabase/functions/chat/handler.ts` | validation, streaming, cost accounting |
| `src/` | the app |

The browser holds only the public Supabase address and publishable key. Message
text is never logged.
