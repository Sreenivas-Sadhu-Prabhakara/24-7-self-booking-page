# 24/7 self-booking page

A login-free, after-hours intake page for a field-service firm — electrician, plumber, aircon
technician, appliance repair, pest control. A customer fills it in at any hour; it builds **one
complete, structured message** (job, appliance, preferred day, written address, contact) and hands
it to the customer to send from **their own WhatsApp or email**. The firm then replies to confirm
a time.

Part of [Open MSME](https://sreenivas-sadhu-prabhakara.github.io/openmsme/) — open-source tools for
micro and small businesses in India and the Philippines.

**Live page:** <https://sreenivas-sadhu-prabhakara.github.io/24-7-self-booking-page/>

---

## This page cannot reserve a slot, and never says it has

Read this part before anything else, because it governs every word in the interface.

There is no server, no database and no connection to the firm's diary. Nothing is shared between
two people who open the page. **Two customers can pick the same 9 a.m. and neither of them is
booked.** The page produces a *request*; the firm's reply is the booking.

So the interface never says "booked", "confirmed" or "your slot is reserved". It says the request
is *prepared*, then *opened in your app*, and the message the customer sends ends with the customer
stating, in their own words, that they understand no slot is held until the firm replies. A
customer who believes they hold a 9 a.m. appointment and nobody arrives is the worst thing this
tool could cause, and careless wording is all it would take.

If you re-word this page for your own firm, keep that straight.

## What it does

- Collects a structured request: service (from the firm's own list), appliance, what is wrong,
  preferred day and time of day, a written address, an optional location link, contact details.
- **Refuses to build a message until the request is actionable.** An incomplete request that
  reaches a firm as a message with blank lines is worse than none: nobody can act on it and nobody
  knows to ask. Every problem is listed at once, at the top of the form and beside the field.
- Normalises the customer's mobile number to one international form, so the firm gets one spelling
  of it however the customer typed it.
- Shows the customer the **exact text** that will be sent, before anything leaves their phone.
- Hands that text to the customer's own WhatsApp (`wa.me`) or email app (`mailto:`) — prefilled,
  not sent. The customer presses send.
- Carries the firm's own branding, service list, number and email **inside the link**, so a firm
  sets the page up once and shares one URL. There is nothing to host but this page, and nothing to
  log in to.

## Who it's for

Any field-service MSME that currently takes jobs by phone call and WhatsApp, loses the ones that
come in after hours, and gets intake like *"AC not working, come today"* with no address.

## The rules it enforces

This tool implements **no statutory rule** — a service booking carries none. The rules below are
the tool's own intake rules, and all of them are in one file, [`assets/booking.js`](assets/booking.js).

| Rule | What the page does |
|---|---|
| A request must be actionable | Service, fault description (10+ characters), name, mobile, street address, city, and a day and time window are all required before any message is built |
| One spelling of a phone number | India: 10 digits starting 6–9. Philippines: 10 digits starting 9. `+91`, `+63`, `00`, and a leading trunk `0` are all accepted and stripped; the message carries E.164 |
| No visit in the past | A day already gone is refused. Today is judged by when the chosen window *ends* — at 10 a.m. you can still ask for this morning; at 12:30 p.m. you cannot |
| No visit beyond the horizon | More than 90 days ahead is refused |
| Real calendar dates only | `2026-02-31` is refused, not rolled forward into March |
| A pin is not an address | A location link alone does not satisfy the address requirement; a written address is always required |
| Dropdown values are checked, never trusted | Every `<option>` carries an explicit `value`, and the submitted value is checked against the published list before it can enter the message |
| No blank fields in the message | Optional fields that were left empty are omitted from the message entirely, never sent as `Area:` with nothing after it |
| A missing destination fails loudly | If the firm's link has no working WhatsApp number or email for the chosen channel, the page says so and builds nothing |
| A damaged link fails loudly | A truncated or edited booking link reports that it is damaged, rather than quietly showing an unconfigured page |

## Install and run

No build step, no dependencies, no server.

```sh
git clone https://github.com/Sreenivas-Sadhu-Prabhakara/24-7-self-booking-page.git
cd 24-7-self-booking-page
open index.html          # or: python3 -m http.server 8000  and visit http://127.0.0.1:8000/
```

Tests (Node 18 or newer, no packages to install):

```sh
node --test
```

### Setting it up for your firm

1. Open the page and expand **Are you the business? Set up your own booking link**.
2. Enter your business name, country, WhatsApp number and/or booking email, and your services
   (one per line — this becomes the customer's dropdown).
3. Press **Make my booking link**, open it to check it, then share that URL: Google Business
   profile, WhatsApp away message, invoices, the van.

Your details travel in the part of the link after `#`, which browsers never send to the server
hosting the page. Host this page anywhere static — GitHub Pages, Netlify, Cloudflare Pages, a
folder on your own site — or just use the live URL above.

## Where the data goes

The form collects a name, a mobile number, a home address and possibly photos of someone's home.
That matters, so plainly:

- **Nothing is transmitted by this page.** It makes no network calls of any kind. Its
  `Content-Security-Policy` sets `connect-src 'none'` and `form-action 'none'`, so the browser
  itself blocks any attempt to, including one introduced by a future edit.
- **Nothing you type is stored.** No cookies, no server, no log. Closing the tab clears the form;
  so does the **Clear the form** button. The only thing the page keeps in the browser is your
  light/dark theme choice, in `localStorage` under `omsme-theme` — shared with the other Open MSME
  tools and containing nothing from the form.
- When the customer presses the send button, what they typed becomes the text of a message in
  **their own** WhatsApp or email app. From that point it is held by the customer, by whichever
  app they chose, and by the firm they send it to — each under their own terms. Whoever hosts this
  page never sees it. Neither does anyone else.
- **Photos are never part of the message this page builds.** See below.

## Scope and accuracy — what it does NOT do

- **It does not book, confirm, hold or reserve anything.** It cannot see the firm's diary or
  anyone else's request. Only the firm's reply arranges a visit.
- **It does not send the message.** It opens the customer's own app with the text prefilled. The
  customer presses send, from their own account. The page has no way to know whether they did —
  so it never shows a request as delivered. The "I pressed send" checkbox is the customer's own
  note to themselves, kept in that tab, and tells the firm nothing.
- **It does not upload photos — there is nowhere to upload them to.** Photos chosen on the page
  are shown back to the customer from their own device so they can check the fault is visible, and
  go no further. The customer attaches the same photos in WhatsApp or their email app after the
  message opens. The firm never receives an image from this page.
- **It embeds no map.** An address pin normally means a maps API, which means a network call and an
  API key that is necessarily visible to anyone who views the source of a static page. This tool
  ships neither. It captures a written address in structured fields, and optionally lets the
  customer paste a location link copied from their own map app — which then travels only inside
  the message they send. A written address with a landmark is what a technician actually uses at
  the gate.
- **It does not sync between devices.** There is no shared state at all; each person's form lives
  in their own tab for as long as that tab is open.
- **It does not validate that an address exists**, that a phone number is in service, or that the
  firm can actually make the requested day. Only the firm can.
- Phone validation covers Indian and Philippine **mobile** numbers. Landlines and other countries
  are not recognised; a firm outside those two markets would need the rules in
  `assets/booking.js` extended.

## Layout

```
index.html              the page — this IS the tool
assets/booking.js       all the logic: validation, phone normalisation, message composition, links
assets/app.js           DOM wiring only
assets/booking.css      page styles          assets/accent.css  the tool's accent colour
assets/style.css        shared Open MSME design system (identical across tools)
test/booking.test.js    node --test suite over assets/booking.js
```

## Licence

MIT — see [LICENSE](LICENSE).
