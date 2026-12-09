# Planner

Run on your laptop:

    npm install     # first time only
    npm run dev     # then open http://localhost:3000

Keys live in `.env.local` (see `.env.example`). Database setup is `supabase/schema.sql`.
The old plain-HTML version is in `legacy/` and can be deleted once you are happy.

The course tutor in Notes needs `GEMINI_API_KEY` in `.env.local` (and in Vercel).

## Shared folders (set up once, in this order)

1. Supabase > SQL Editor: run all of `supabase/sharing.sql`. The result must show **your** email as `planner_owner`.
2. Supabase > Authentication > Sign In / Providers: turn on "Allow new users to sign up" and turn off "Confirm email".
   Do this only after step 1, which is what limits sign-up to people with your invite link.
3. Deploy: `npx vercel --prod`.

Then on the online site open a folder in Notes > Share > Create invite link, and send it to one person.
