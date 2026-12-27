# Nikhil & Shreya · Wedding day RSVP

This standalone guest page collects responses for the 3 February 2027 wedding, reception and lunch. Each reply is for one party. The host dashboard counts the lead guest and all additional guests on attending replies.

## Local review

Use Node.js 24 or later.

```sh
npm ci
npm start
```

- Guest page at [127.0.0.1:4317](http://127.0.0.1:4317/)
- Host dashboard at [127.0.0.1:4317/host](http://127.0.0.1:4317/host)
- Local reset password is `wedding-preview` unless `HOST_PASSWORD` is set in `.env.local`.

Local replies are stored in `.data/wedding-rsvps.sqlite`. The dashboard shows received times in India Standard Time and downloads every response as a native Excel workbook with UTC timestamps, attendance, additional guest counts, and total headcount.

Anyone with the dashboard link can view responses and download Excel. **Reset responses** requires the host password and a confirmation to delete all RSVPs from the current environment.

The dashboard flags possible duplicates by matching full names, ignoring differences in case and spacing. Guests can reopen their response in the original browser or copy a private edit link from the confirmation to use on another device. Anyone with that private link can edit the response. An edit updates the original row.

## GitHub Pages and Supabase

1. Create a dedicated Supabase project and run [wedding-day-rsvps.sql](supabase/wedding-day-rsvps.sql) in its SQL editor. The dedicated table has Row Level Security and grants access to the Supabase server role.
2. Configure Supabase Edge Function secrets `RSVP_HOST_PASSWORD` (a unique random password of at least 20 characters), `RSVP_SESSION_SECRET` (a separate random secret of at least 32 characters), and `RSVP_SITE_ORIGIN` (the exact Pages origin, such as `https://example.github.io`, without a path or trailing slash). Deploy the `wedding-rsvp` function with the Supabase CLI using `supabase functions deploy wedding-rsvp --project-ref PROJECT_REF --no-verify-jwt`. The function uses Supabase's built-in server credentials and enforces its own guest and host authorization.
3. In the standalone GitHub repository, select **GitHub Actions** as the publishing source under **Settings → Pages**. Run **Publish wedding RSVP** from the Actions tab, or push to `main`. The workflow publishes only the `public/` directory and uses the dedicated RSVP Supabase project. Set the Actions repository variable `RSVP_SUPABASE_PROJECT_URL` to override that project's URL.
4. Verify the Pages root and `host.html` under that same URL. The dashboard opens without sign-in. The page carries a noindex directive and is reached through its Pages URL. Share the Pages root with guests.

The local SQLite database is ignored by Git. The hosted app starts with the dedicated Supabase table and does not copy local preview replies.

## Standalone Vercel address

Import the RSVP repository into a separate Vercel project and use its production `.vercel.app` address. The checked-in Vercel configuration publishes the same static files and connects them to the existing Supabase RSVP API. The guest page is at the root and the host dashboard is at `/host`.

Set the Supabase `RSVP_SITE_ORIGIN` secret to a comma-separated list of the exact live site origins, such as `https://example.github.io,https://example.vercel.app`. Include only approved origins, without paths or trailing slashes. Neither host needs database credentials.
