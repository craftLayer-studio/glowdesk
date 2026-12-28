# GlowDesk

**Tagline:** Fill every chair, bring every client back.

GlowDesk is a QR-first front desk and repeat-business engine for Indian salons, spas, barbershops, beauty parlours and nail studios. A client scans the QR at reception or on the mirror, joins the walk-in queue or books a slot, picks a stylist and service, and opts in to WhatsApp. The owner gets a client CRM, stylist commission tracking and automatic "time for your next haircut" rebooking nudges.

## Who it is for (ICP)

- Independent salons and unisex parlours with 2–10 chairs in Tier 1–3 Indian cities.
- Barbershops with heavy walk-in traffic and weekend queues.
- Small spas and nail or lash studios that sell packages and memberships.
- Owner-operated, run on a register, a paper diary and personal WhatsApp today.

Not for: 20+ outlet chains that need full ERP (Zenoti's market), or solo home-service artists with no premises.

## Top features (MVP)

| Feature | Metric it moves |
|---|---|
| Mirror/reception QR: walk-in queue with live position on the client's phone | Activation |
| QR booking: service menu with prices, stylist choice, slot | Acquisition, revenue |
| WhatsApp reminders and rebooking nudges by service cycle | Retention |
| Stylist commission and daily sales report | Activation (staff adoption), retention |
| Packages and memberships with prepaid balance | Revenue (ARPU), retention |
| Rating link after each visit: every client gets the same private comment box and the same Google link | Acquisition |

Full list with P0/P1/P2 priorities: [docs/01-product-plan.md](docs/01-product-plan.md).

## Pricing (per outlet, INR excluding 18% GST)

| Tier | Monthly | Annual (2 months free) | For |
|---|---|---|---|
| Queue (free) | ₹0 | ₹0 | QR walk-in queue + menu, GlowDesk branding, 100 clients |
| Starter | ₹799 (~$9) | ₹7,990 | 1–3 chairs: booking, CRM, reminders, reviews |
| Growth | ₹1,499 (~$18) | ₹14,990 | 4–10 chairs: commissions, packages, rebooking nudges, inventory |
| Pro | ₹2,999 (~$35) | ₹29,990 | Multi-outlet, memberships, campaigns, before/after gallery |

WhatsApp messages are billed as prepaid credits at Meta's rate plus a margin. Details: [docs/05-pricing-and-revenue.md](docs/05-pricing-and-revenue.md).

## Why it can win

- Indian salon software sits at ₹799–₹2,500 per month (Invoay, DINGG, MioSalon, Salonist) but sells billing and POS first. GlowDesk sells **more repeat visits** first, measured in rupees on the dashboard.
- Global tools are priced for the US: Fresha's Team plan is $14.95 per bookable member per month; Zenoti is about $300 per month and up.
- The free Queue tier puts a QR on the mirror on day one and converts on visible results.

## Status

**MVP, demo data, simulated messaging and payments.** Live at [glowdesk.craftlayer.store](https://glowdesk.craftlayer.store) once deployed. Support: glowdesk@craftlayer.store. The demo salon ("Kesar Glow Unisex Salon", Indore) and all its clients are fictional and labelled Demo. WhatsApp and SMS go to an outbox table shown in the app; nothing leaves the machine. Payments are recorded by staff, with a free UPI QR and link; no gateway. "Recovered revenue" is shown only for the demo salon and is labelled demo data, because no nudge is really sent yet.

## How to run

Needs Node 20.9+ and pnpm 11.

```bash
pnpm install
cp .env.example .env.local   # set APP_URL=http://localhost:3141 and a SESSION_SECRET
pnpm dev --port 3141         # next dev --webpack; migrates and seeds ./.data/pglite on first request
```

| Command | What it does |
|---|---|
| `pnpm dev` / `pnpm build` / `pnpm start` | Next.js 16 with webpack |
| `pnpm typecheck && pnpm lint && pnpm test && pnpm build` | Quality gates (CI runs the same) |
| `pnpm exec astryx doctor --built .` | Astryx design-system check |
| `pnpm db:generate` | New SQL migration from `src/server/db/schema.ts` (drizzle-kit) |
| `pnpm db:seed` / `pnpm db:seed --reset` | Seed an empty DB / rebuild the demo salon |

Set `DATABASE_URL` to use real Postgres (node-postgres) instead of PGlite. `DEMO_MODE=false` hides OTP codes on screen.

## Deploy (Cloudflare Workers)

Built with [OpenNext for Cloudflare](https://opennext.js.org/cloudflare) and served at `https://glowdesk.craftlayer.store`. Config: `wrangler.jsonc`, `open-next.config.ts`.

| Command | What it does |
|---|---|
| `pnpm cf:build` | Build the Worker into `.open-next/` |
| `pnpm cf:preview` | Build and run it locally in workerd |
| `pnpm cf:deploy` | Build and deploy (lead only) |
| `pnpm cf-typegen` | Generate `cloudflare-env.d.ts` from `wrangler.jsonc` |
| `DATABASE_URL=... pnpm db:migrate` | Apply the committed SQL migrations (node-postgres) |
| `DATABASE_URL=... pnpm db:seed` | Seed the demo salon if the database is empty (safe to run twice) |

| Binding / setting | Kind | Value |
|---|---|---|
| `ASSETS` | Assets | `.open-next/assets` |
| `WORKER_SELF_REFERENCE` | Service | `glowdesk` (itself) |
| `HYPERDRIVE` | Hyperdrive | `REPLACE_WITH_HYPERDRIVE_ID` (Neon Postgres) |
| `APP_URL` | Var | `https://glowdesk.craftlayer.store` |
| `SESSION_SECRET` | Secret | 32+ random characters; signs the staff session cookie |
| `DEMO_MODE` | Var or secret (optional) | Defaults to demo mode (OTP codes on screen); set `false` for a real salon, which then requires `SESSION_SECRET` |

On Workers the app opens a node-postgres pool over `HYPERDRIVE` per request and never migrates or seeds at runtime; run `db:migrate` and `db:seed` against Neon first. PGlite is aliased to a stub in the Worker build, so its WASM is not shipped. No file uploads, no R2 bucket.

## Demo walkthrough

| Step | URL |
|---|---|
| Landing page | `/` |
| Client scans the reception QR: join queue, book a slot, menu | `/q/demo-kesar-glow-7Hq2xP` |
| Live ticket with queue position (after joining) | `/q/<qr>/t/<ticket>` |
| Booking page with cancel and opt-out | `/q/<qr>/b/<booking>` |
| Staff sign-in (phone + OTP, code shown on screen in demo) | `/login`: owner 98260 00001, reception 98260 00002 |
| Front desk: live queue, today's diary, checkout, clients CRM, dues, sell packages, close day | `/staff` |
| Owner: dashboard, close day, rebooking nudges, menu, stylists, packages, WhatsApp outbox, client import, shop setup, settings | `/owner` |
| Printable QR standees | `/owner/qr` |
| Rate a visit (link shown after each bill) | `/r/<token>` |
| An imported client says yes or no to messages (link in the owner's WhatsApp text) | `/p/<token>` |

**Try the checkout.** Sign in as the owner (98260 00001), open `/staff` and tap **Checkout** on the client in the chair.

1. Split: choose **Split**, type ₹100 in Cash, tap **Rest** next to UPI, then **Show UPI QR** and **Received**. The demo UPI ID is made up: do not pay.
2. Wait for UPI: on the QR screen tap **Not paid yet: save and wait**. The bill stays in "Waiting for UPI" on the desk until you tap **Finish**.
3. Dues: tap **Pay later: put it on dues**. Then open **Clients**, tap the line that says who owes money, open a client, and take a payment, write it off, or send a reminder from your own WhatsApp.
4. Discount, tip, another barber: open the line above the total. Reception (98260 00002) can give 10% at most.
5. Cancel a bill: in the client's visit history tap **Cancel** and type why. Only the owner sees this button.

**Try the day close.** Open **Close day** on `/staff` or `/owner`. The demo has six closed days; on one of them ₹150 is missing.

1. Under "Money paid out" save an expense: ₹40, Tea and snacks, "Tea". The amount that must be in the drawer goes down.
2. Type the cash you counted. More than ₹100 off needs a note. Tap **Close the day** and check the amounts.
3. Make a bill on the desk: it is in the next close, not in the closed one.
4. As the owner, tap **Open again** on the latest close, or **Share on WhatsApp**, or **Download as CSV**.

**Try the client import.** As the owner, open **Import clients** on `/owner`. The demo already has one old list with five clients.

1. Paste this and tap **Check this list**. One row is wrong on purpose:

   ```text
   Name,Phone,Last visit,Dues
   Neha Test,+91 98260 00031,5/12/2026,"₹1,500"
   Neha T,098260 00031,,
   Ravi Test,12345,,
   Old Uncle,,,
   ```

2. Check what each column is, then look at the rows: two are new, one is already in the list, one has a wrong phone number. Tap **Save 2 clients**.
3. Tap **Download 1 row to correct**. The last column says what is wrong.
4. Under "Ask them if you may message", tap **Ask on WhatsApp**. Your own WhatsApp opens with the text. The demo numbers are made up: do not send. The link in the text is the client's page.
5. Tap **Undo** next to the list. Clients with nothing new go. A client who has a bill, a booking or an answer since then stays.

**Try the shop setup.** Open **Shop setup** on `/owner`. The demo salon is already set up, so nothing new is ticked. A shop with an empty menu starts here: type of shop, prices, barbers, and it can make its first bill. A weekly day off (also in **Settings**) takes that day out of the booking page.

## Built vs planned

| Feature (docs/01 #) | Status |
|---|---|
| 1 QR walk-in queue with live position | Built. Shows "Ask at the shop" instead of a time when someone has been in a chair too long |
| 2 Service menu with prices, durations, category | Built |
| 3 Booking by service, stylist and slot; no overlaps per stylist (row lock + check) | Built |
| 4 DPDP consent: two unticked opt-ins, consent log (client or staff), opt-out | Built |
| 5 Client CRM: history, spend, favourite stylist, notes | Built |
| 6 WhatsApp confirmations and 24 h / 2 h reminders | Built (simulated outbox) |
| 7 Service-cycle rebooking nudges, follow-up, 2/month cap, recovered revenue | Built (simulated outbox; recovered revenue is demo data only until messages are really sent) |
| 8 Billing with cash/UPI/card/wallet; UPI QR first, paid when staff tap "Received" | Built. One bill takes up to 4 payments. A bill can also wait for its UPI money; it is not revenue until somebody confirms it |
| 8c Dues (udhaar): limit per client, oldest cleared first, write-off with a reason, WhatsApp reminder a person sends | Built |
| 8d Discount at the counter (staff limit), tip for one barber, another barber per service | Built. The tip is not part of the bill |
| 8e Cancel a bill or an unused package sale, owner only, with a reason | Built. The bill and its number stay. The app moves no money: the owner hands it back |
| 8f Day close: expected cash, counted cash, difference with a note, expenses, advances, tips handed over, past closes with CSV and a WhatsApp text | Built. The consolidated invoice for bills under ₹200 is not built (it needs feature 1 of [08](docs/08-build-spec.md)) |
| 8g Ready shop setup: shop type, ready menu with prices, barbers and shares, hours, weekly day off, optional prepaid plans | Built. There is no sign-up yet: a new shop is still added to the database by hand |
| 8h Client import: paste, CSV or phone contacts (.vcf), up to 2,000 clients at a time, preview, bad rows back as CSV, undo for 7 days | Built. Imported clients get no messages until they say yes on their own page |
| 8a GST: 5% and "Tax invoice" with a valid GSTIN, no tax and "Bill" without one | Built (added on top of menu prices) |
| 8b Menu prices that include GST, CGST/SGST split, yearly bill numbers | Planned ([08](docs/08-build-spec.md), feature 1) |
| 9 Stylist commission rules (percent/flat, service override, package sales), daily report | Built |
| 10 Ratings: same Google link and private comment box for every rating | Built |
| 11 Owner daily WhatsApp summary | Built (on demand; no scheduler yet) |
| 12 Packages and memberships with prepaid wallet | Built (P1, pulled forward) |
| Owner dashboard: chair utilisation, revenue by stylist, repeat rate | Built |
| P1/P2: inventory, loyalty, birthday offers, gallery, deposits, win-back, multi-outlet | Planned |

Not yet: real WhatsApp BSP, payment gateway, a cron for daily jobs (owner presses "Write due reminders and nudges"), sign-up for new salons, adding a phone number later to a client saved with only a name.

## Documents

| Doc | Contents |
|---|---|
| [AGENTS.md](AGENTS.md) | Brief for AI agents, glossary, decisions, open questions |
| [01 Product plan](docs/01-product-plan.md) | Vision, personas, journeys, features by phase, data model, metrics |
| [02 Problems and benefits](docs/02-problems-and-benefits.md) | Problem, solution, benefit per stakeholder |
| [03 Pros, cons, risks](docs/03-pros-cons-risks.md) | Risks, mitigations, kill criteria |
| [04 Market research](docs/04-market-research.md) | Market size, competitors, pricing, trends, regulation, sources |
| [05 Pricing and revenue](docs/05-pricing-and-revenue.md) | Tiers, add-ons, unit economics, 12-month scenarios |
| [06 Go-to-market and onboarding](docs/06-go-to-market-and-onboarding.md) | First 10 customers, sales script, onboarding checklist, retention |

Shared platform modules: [core](https://github.com/craftLayer-studio/craftlayer-core/blob/main/README.md).

## Licence

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Personal, educational, research and non-profit use is free. **Any commercial use requires a paid licence or written permission from CraftLayer Studio.** See [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md).

Part of the [CraftLayer Products](https://github.com/craftLayer-studio/craftlayer-products) portfolio.
