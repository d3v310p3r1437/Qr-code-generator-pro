# QR Code Generator Pro

A Mongolian-language QR code platform: create static and dynamic QR codes, edit dynamic ones after printing,
protect them with a password, expiry date or scan limit, and see scan statistics.

- **Client:** React 19, Vite 6, React Router 7, Tailwind CSS 4 (design tokens in `index.css`)
- **API:** Express 4 on Vercel (`api/server.ts` → `server/app.ts`) or Cloudflare Workers (`worker/index.ts`, `wrangler.jsonc`; steps in `docs/cloudflare-workers.md`)
- **Data:** Supabase (Auth, Postgres with RLS, Storage)

## QR types

| Type | Kind | What the code holds |
| --- | --- | --- |
| Web link, mini web, file, app download, business card, mini web + contact, event, menu, bulk business cards | Dynamic (editable) | `APP_URL/r/{id}` short link |
| Text, phone number, Wi-Fi, bulk phone numbers | Static | The data itself (`tel:`, `WIFI:`, text) |

Every payload is built by `shared/qr/payloads.ts`, used by both the browser and the server:
Wi-Fi escaping (`\ ; , : "`), RFC 3966 `tel:`, vCard 3.0 (CRLF, escaping, 75-octet folding),
iCalendar (PRODID, UID, DTSTAMP, UTC times), http(s)-only URLs, error correction M (H with a logo),
a 4-module quiet zone and contrast checks. `shared/qr/payloads.test.ts` renders sample codes and decodes
them again to prove each type scans back to the exact payload.

## Menu

The menu type is a restaurant or café menu at `/m/{id}`: sections, dishes with price in tögrög,
picture and a sold-out mark. Text can be added in Mongolian (required), English, Chinese and Russian;
the page opens in the visitor's browser language when the menu has it. Pictures are shrunk in the
browser to 1000 px WebP before upload to `qrcodes/{uid}/menu/`. Limits: 20 sections, 200 dishes.
Shared logic and tests live in `shared/qr/menu.ts`. No database migration is needed.

## Folders, tags and UTM

Each code can sit in one folder and carry up to 10 tags (lower case, 30 characters each); the list
filters by both and searches them. Web links have a UTM helper that writes `utm_source`, `utm_medium`
and `utm_campaign` into the address, so analytics tools see which poster or flyer a visit came from.
Folders and tags need migration `0008_folders_tags.sql`, run before deploying the server that reads them.

## Smart routing

A web link can send each scan to a different address. Each rule has its own address and any of
these conditions: a time window (Ulaanbaatar time, may cross midnight), device (iPhone/iPad,
Android, computer/other), the browser's first language, country (from the edge's IP country header),
the first N scans, and an A/B share in percent. A rule matches when all of its conditions do; rules
are checked from the top and the first match wins, otherwise the main address is used. Time-only
rules saved earlier keep working. Logic and tests live in `pickRoute` in `shared/qr/payloads.ts`.
Rules stay in the existing `routing_rules` column, so no migration is needed.

## Feedback

The feedback type opens a short form at `/f/{id}`: a question, 1 to 5 stars, and, if the owner turns
them on, a comment and a contact field. Answers are stored in `feedback_responses` (migration
`0009_feedback.sql`, run before deploying the server), readable only through the API by the code's
owner. The detail page shows the average, the count per star, the newest 500 answers with delete,
and a CSV export. Spam limits: 5 answers per 10 minutes per address and code, and a repeat from one
address within a minute counts once. Only a hash of the address is stored.

## Image sequence («Ээлжит зураг»)

The owner uploads up to 20 pictures (shrunk in the browser to 1600 px WebP, GIFs kept as they are)
into the private `qrfiles` bucket under `{uid}/{qrId}/`. Each counted scan of `/r/{id}` shows one of
them at `/g/{id}?t=...`:

- **Choice:** among the pictures shown the fewest times, the first in the owner's order
  (`order: "sequence"`) or a random one that avoids the last shown (`order: "shuffle"`). The choice
  is made inside `_record_scan_v` under the same row lock that counts the scan, so two people
  scanning at once never get the same picture by mistake, and no extra query runs per scan.
- **Repeats:** with `repeat: false` each picture shows once; the scan limit may not be above the
  picture count, and an empty limit is stored as the picture count. With `repeat: true` pictures
  start again once all were shown, so 10 scans of 3 pictures show them 4, 3 and 3 times.
- **Token:** `/r` signs `{qr id, picture id, 30-minute expiry}` with the unlock secret. The public API
  returns the picture (a 10-minute signed link) only with a valid token, also for the last allowed
  scan; opening `/g/{id}` without a scan, or sharing the page after the token expires, shows no
  picture. A repeat of the same visitor within 10 seconds is not counted and sees the same picture.
- **Counts:** `qr_codes.variant_state` keeps how many times each picture was shown; the detail page
  reads it through `GET /api/qr-codes/{id}/images`. Pictures removed in an edit are deleted from
  storage.

Migration `0011_image_sequence.sql` adds `qr_codes.variant_state`, `scan_logs.variant_id` and the new
scan function. Run it before deploying the server.

## One scan per device («Нэг төхөөрөмж нэг удаа»)

Any dynamic code can turn on `once_per_device`. The scan link `/r/{id}` gives each browser a random
id in an HttpOnly cookie `qr_did` (path `/r`, about 400 days) and sends only a salted hash of it to
the database. Inside the scan transaction, `_record_scan_v` looks the device up in `qr_device_scans`:

- **First scan:** counted as usual and the device is remembered (with its picture for an image sequence).
- **Within 10 seconds:** a double open passes through with the same content and is not counted.
- **Later:** the visitor lands on `/qr-error?reason=repeat` («Та энэ кодыг өмнө уншуулсан байна»).
  Not counted, so it never uses up the limit; shown even after the limit was reached.
- **Same wifi:** other phones are other devices; the 10-second same-address skip is not used for these codes.

Weak spot: the id lives in the browser, so a private window, another browser, an app's built-in
browser or cleared cookies count as a new device. Stopping that needs a sign-in or a phone number.
Migration `0012_once_per_device.sql` adds the column, the table and the functions.

## Printing

The download dialog offers a "Scan me" frame (label below, above, or a badge under the code) for PNG
downloads, and three print templates as PDF: an A4 sticker sheet (30–70 mm stickers with cut lines),
an A4 table tent (fold across the middle; both faces read upright) and an A5 flyer. Geometry lives in
`lib/printLayout.ts` (pure, unit-tested) and drawing in `lib/printRender.ts` (canvas + jsPDF in the
browser), so printing adds no server or Supabase load. The dialog warns when a code would print smaller
than `minPrintCm` and suggests the smallest sticker that still scans.

## Setup

1. `npm ci`
2. Copy `.env.example` to `.env` and fill it in (see the comments in the file).
3. Run the SQL in `supabase/migrations/` in order — see [`supabase/README.md`](supabase/README.md).
4. `npm run dev` — API and app on http://localhost:3000

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Local server with Vite middleware (`server/dev.ts`) |
| `npm run build` | Type-check and build the SPA into `dist/` |
| `npm run typecheck` / `npm run lint` / `npm test` | TypeScript, ESLint, Vitest |
| `npm run check` | All of the above |

## Deploying to Vercel

Set every server variable from `.env.example` in the Vercel project (`SUPABASE_SERVICE_ROLE_KEY`, `APP_URL`,
`QR_UNLOCK_SECRET`, `IP_HASH_SALT`, optional `GEMINI_API_KEY`) plus the `VITE_*` client variables.
`QR_UNLOCK_SECRET` is required in production. `CRON_SECRET` (16+ characters) turns on the daily scan-log cleanup that Vercel Cron calls; `SCAN_LOG_RETENTION_DAYS` (default 90) sets how long raw scans are kept. Only `VITE_*` values are bundled into the browser.

`vercel.json` routes `/api/*` and `/r/*` to the API and everything else to the SPA, and sets security headers
and a Content-Security-Policy.

## Known limits

- Rate limits are kept in memory per serverless instance. For strict global limits, back them with Redis.
- Scan locations come from Vercel's `x-vercel-ip-country` / `x-vercel-ip-city` headers only.
- Round "dots" modules read less reliably on weak scanners; the editor warns when they are chosen.
