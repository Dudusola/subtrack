# Subtrack

[![Tests](https://github.com/Dudusola/subtrack/actions/workflows/test.yml/badge.svg)](https://github.com/Dudusola/subtrack/actions/workflows/test.yml)
![Dependencies: 0](https://img.shields.io/badge/dependencies-0-2d6a4f)
![License: MIT](https://img.shields.io/badge/license-MIT-blue)

**Find every subscription hiding in your inbox, see what bills you next, and get an email before it does.**

[Live app](https://subtrack-vbzb.onrender.com/) · [Interactive demo](https://subtrack-vbzb.onrender.com/?demo=1)

The demo works without an account or mailbox. It uses sample subscriptions and a simulated receipt review; all changes are discarded on refresh or exit.

Subtrack reads your receipt emails, works out what you subscribe to, how much it costs and when it renews, and reminds you before each charge or before a free trial turns into a paid one. It's open source and can be hosted on free services. Sending email requires a configured transactional mail provider; subscription tracking and calendar reminders do not.

![Subtrack dashboard](docs/desktop.jpg)

<p>
  <img src="docs/mobile-dark.jpg" alt="Subtrack on a phone in dark mode" width="250">
  <img src="docs/scan.jpg" alt="Scanning an inbox with an app password" width="520">
</p>

## Features

- **Inbox scan, two ways.**
  - *App password* (free, no approval needed) for Gmail, Yahoo, iCloud, Zoho and AOL.
  - *Continue with Google* (optional, needs a Google OAuth app).

  Both read 13 months of billing mail, decode full receipts (HTML, base64, quoted-printable, `₦ $ € £ ₹`), pick out the amount actually charged, and work out the cycle from the gaps between charges. Nothing is tracked until you tick it.
- **Never keeps access to your mail.** App passwords are used once and never stored. Google tokens are revoked as soon as the scan ends.
- **Email reminders** 1, 3 or 7 days before each charge, sent once per charge as a single daily digest.
- **Free-trial alerts.** Mark a trial and you'll get "Your trial ends in 2 days, cancel before then" instead of a surprise bill.
- **Price changes.** When a rescan finds a new price for something you track, one tick updates it.
- **Accounts.** Sign-up and sign-in, password reset by email, and deleting your account erases everything.
- **Dashboard.** Your real monthly spend (currencies kept separate, never converted), the next 30 days as a timeline, and a 12-month projection.
- **Calendar feed.** A private, stable `.ics` feed for Google, Apple or Outlook calendars. Choose a calendar in settings to copy the link and open setup; subscribe once, then renewals update on the calendar provider’s own refresh schedule. Notification support varies by client.
- **Installable** on phones and desktops, with dark mode and offline loading. There's also JSON backup and restore.

## Deploy it for free

Everything below has a free tier.

| Piece | Free service | Why |
| --- | --- | --- |
| App | [Render](https://render.com) free web service | Runs the Node server |
| Database | [Turso](https://turso.tech) free plan | Free Render services have no disk, so data lives here |
| Email (optional) | Transactional HTTPS email API (Brevo) | Reminders and password resets, subject to provider limits |
| Daily job | GitHub Actions (this repo) | Sends reminders every morning and wakes the sleeping app |

1. **Database.** Sign up at turso.tech, create a database, then copy its URL (`libsql://…`) and an auth token.
2. **Email (optional).** Configure a verified sender and transactional API credentials. Free Render blocks outgoing SMTP ports; use the supported HTTPS transport instead ([Render outbound connection limits](https://render.com/docs/outbound-connections)). Without mail credentials, email reminders and password reset are unavailable.
3. **App.** Fork this repo. On Render choose **New → Blueprint** and pick your fork; `render.yaml` sets everything up. Fill in:
   - `BASE_URL`: your Render URL, e.g. `https://subtrack-xyz.onrender.com`
   - `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`
   - `BREVO_API_KEY`: transactional API credential. `MAIL_FROM`: a verified sender, e.g. `Subtrack <sender@example.com>`. Leave the API key unset to operate without outgoing email.
4. **Daily reminders.** Copy the generated `CRON_SECRET` from Render. In your fork, go to **Settings → Secrets and variables → Actions** and add two secrets: `APP_URL` (your Render URL) and `CRON_SECRET`. Run the *Daily reminders* workflow once by hand to check it works.

Free Render apps sleep after 15 minutes without visitors, so the first visit after a quiet spell takes about a minute. GitHub pauses scheduled workflows in repos with no activity for 60 days; one click re-enables them.

### Optional: "Continue with Google"

The app-password scan works without this. If you also want a Google sign-in button:
1. Create a Google Cloud project, enable the Gmail API, and set up the consent screen with the `gmail.readonly` scope.
2. Create a *Web application* OAuth client with the redirect URI `<BASE_URL>/api/gmail/callback`.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

It's free in *Testing* mode for up to 100 Google accounts you list. Opening it to everyone needs Google's paid security review, which is why the app-password route exists.

## Run it on your computer

Requires Node 22.13 or newer. There's nothing to install.

```bash
git clone https://github.com/Dudusola/subtrack.git
cd subtrack
cp .env.example .env
npm start
```

Open http://localhost:3000. Set `SMTP_HOST=console` in `.env` to print reminder and password-reset emails in the terminal instead of sending them.

Or with Docker:

```bash
docker build -t subtrack .
docker run -p 3000:3000 -v subtrack-data:/data -e BASE_URL=http://localhost:3000 subtrack
```

## Configuration

| Variable | Purpose |
| --- | --- |
| `BASE_URL` | Public URL. Used for cookies, the cross-site check, links in emails and the Google redirect |
| `PORT` | Port to listen on (default `3000`) |
| `DATABASE_PATH` | Local SQLite file (default `subtrack.db`), used when Turso isn't set |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | Use a free Turso database instead of a local file |
| `BREVO_API_KEY`, `MAIL_FROM` | Optional HTTPS email delivery with a verified sender. Use on free Render. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Optional outgoing SMTP over TLS on port 465, for hosts that allow SMTP. `SMTP_HOST=console` prints emails locally. |
| `CRON_SECRET` | Protects `POST /api/cron/reminders` |
| `TRUST_PROXY` | Set to `1` behind Render, Railway, Fly or nginx, so rate limits see each visitor's real IP address |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google sign-in for scanning |

## How it's built

There are no npm dependencies. Everything uses Node's standard library, and the front end is plain ES modules with no build step.

| File | What it does |
| --- | --- |
| `server.js` | The HTTP server and JSON API: auth, sessions, password reset, subscriptions, scans, reminders, the calendar feed |
| `db.js` | One async interface over `node:sqlite` or Turso's HTTP API, with all-or-nothing batches on both |
| `imap.js` | A small IMAP client: logs in with an app password, searches billing mail, fetches it without marking it read |
| `mailer.js` | SMTP and HTTPS transports for reminder and reset emails |
| `mime.js` | Decodes receipts: multipart, base64, quoted-printable, encoded headers, HTML to text |
| `detect.js` | Turns receipts into subscriptions: the amount charged, merchant grouping, cycle from charge gaps |
| `gmail.js` | The optional Google OAuth scan, with the token revoked afterwards |
| `public/core.js` | Date and money logic shared by server and browser |
| `public/app.js` | The front end |

**Security:**
- Passwords: scrypt hashing with constant-time comparison.
- Sessions: HttpOnly cookies. Every session is revoked when a password is reset.
- Single-use, hashed reset tokens that expire after an hour. A reset request gives the same answer whether or not the email exists.
- Rate limits on sign-in, reset and scans.
- A strict Content-Security-Policy, plus JSON-only changes and an Origin check to block cross-site requests.
- Every query is scoped to the signed-in user, and static files can't be read outside the `public` folder.

## Tests

```bash
npm test
```

40 tests on Node's built-in runner. They cover:
- demo data isolation and sample inbox review
- ungrouped receipt amounts and paid-total selection
- the IMAP and SMTP conversations, run against fake mail servers, and HTTPS mail transport using a mock provider
- the Turso protocol, run against a fake Turso server
- receipt decoding and amount picking, cautious recurrence detection, duplicate matching, and month-end and leap-year renewals
- account isolation and password reset
- reminder de-duplication and trial wording
- the proxy-aware rate limits and cross-site request rejection

CI runs the suite on Node 22 and 24.

## License

[MIT](LICENSE) © 2026 Dudusola
