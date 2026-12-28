# GlowDesk build spec

> **Status, 29 December 2026:** the safety fixes that need no database change are done. Where this file says what the code does "today", it means the code before those fixes; the [README](../README.md) says what is built now. Features that need new tables are built on branch `next`:
>
> | Feature | State | Migration |
> |---|---|---|
> | 3. Checkout that matches the counter | Finished on branch `next` | Needs `0002_checkout_payments.sql` |
> | 4. Day close | Finished on branch `next`, without the consolidated invoice | Needs `0003_day_close.sql` |
> | 5. Setup and client import | Finished on branch `next` | Needs `0004_shop_setup_import.sql` |
>
> The other features are not built yet.

This file turns [07 deep research](07-deep-research.md) into work. It was written on 2026-12-29 from reading the code, not the README. Figures marked **(estimate)** are our own choice and should be tuned in the pilot. Money is stored in integer paise. Times are IST. Every new table carries `org_id`.

## Gap table

| # | Need | Evidence in 07 | What the code does today | Gap | Priority |
|---|---|---|---|---|---|
| 1 | Correct GST on the bill | [GST on services](07-deep-research.md#gst-on-services) | `src/server/db/schema.ts` defaults `gst_percent` to 18. `src/server/store/admin.ts` accepts 0, 5, 12 or 18 | Wrong rate. The owner can pick an unlawful one | Must |
| 2 | A plain bill for an unregistered shop | [Below the threshold](07-deep-research.md#the-shop-below-the-threshold) | `src/domain/bill.ts` adds GST whenever the percent is above 0. No registered flag | A small shop would charge tax it may not collect | Must |
| 3 | Prices that include GST | [Money](07-deep-research.md#how-money-is-taken) | GST is always added on top | A ₹180 haircut is billed at ₹212.40 today | Must |
| 4 | Three taps per walk-in, no typing | [Who runs the screen](07-deep-research.md#who-runs-the-queue-screen-on-which-phone-and-in-how-many-taps) | `src/components/StaffApp.tsx`: about 12 taps, a name and a phone number | Unusable for a lone barber | Must |
| 5 | A queue that stays right | [Sunday rush](07-deep-research.md#does-a-qr-queue-help-on-a-sunday-rush) | `src/server/store/floor.ts`: no undo, skip or pause. `src/domain/queue.ts` counts every active stylist, present or not | Wrong waiting times | Must |
| 6 | Split payment, UPI QR before payment, dues | [Money](07-deep-research.md#how-money-is-taken) | `src/server/store/checkout.ts`: one method. The UPI link appears after the bill is saved as paid | Blocks everyday bills | Must |
| 7 | Cancel a wrong bill, with a trace | [Leaks](07-deep-research.md#where-money-leaks) | No void, no record of who billed | Wrong totals stay for ever | Must |
| 8 | Day close | [Leaks](07-deep-research.md#where-money-leaks) | `src/server/store/dashboard.ts` has no cash or UPI figure, only totals. There is no close, float or count | Owner cannot check the drawer | Must |
| 9 | Ready menu and client import | [First hour](07-deep-research.md#the-first-hour) | None. Services are typed one at a time | Owner leaves before the first bill | Must |
| 10 | Salary, target, chair rent, tips, advances | [Staff pay](07-deep-research.md#how-staff-are-paid) | `src/domain/commission.ts`: percent or flat, plus package percent | Cannot settle a real month | Should |
| 11 | Messages that really go out | [Where we can win](07-deep-research.md#where-we-can-win) | `src/server/adapters/messaging.ts` writes to a simulated outbox. Nudges are then counted as sent | "Recovered" rupees would be false | Must |
| 12 | Reviews within Google's policy | [Data and reviews](07-deep-research.md#client-data-and-reviews) | `src/domain/review.ts` sends only 4 and 5 stars to Google | Policy breach for the shop | Must |
| 13 | True consent record | [Data and reviews](07-deep-research.md#client-data-and-reviews) | `captureClient` in `src/server/store/public.ts` logs channel "qr" even when staff add the client. It also overwrites the saved name | False audit trail | Must |
| 14 | Products on the bill | [Stock](07-deep-research.md#consumables-and-product-stock) | `visit_lines.service_id` is required | No retail sale possible | Should |
| 15 | Stock counts and consumables | [Stock](07-deep-research.md#consumables-and-product-stock) | None | Accept for now | Later |
| 16 | Hindi on the chair screen | [First hour](07-deep-research.md#the-first-hour) | English only | Labels only, in feature 2 | Should |
| 17 | Work without internet | [Where we can win](07-deep-research.md#where-we-can-win) | None | State it openly to pilots | Later |

### Fixed early, without a database change

On 2026-12-29 these parts went out ahead of the features below. The table above describes the code before them.

| Gap | Done | Still to build |
|---|---|---|
| 1, 2 | 5% with a valid GSTIN, no tax and the heading "Bill" without one. `src/domain/gst.ts` decides. The owner cannot pick a rate | The "registered" setting, SAC code, CGST and SGST lines, bill numbers, turnover meter |
| 3 | Nothing. GST is still added on top of menu prices, so a registered shop bills a ₹180 haircut at ₹189 | "Menu prices include GST", in feature 1 |
| 5 | A stale chair hides the time and shows "Ask at the shop". "Stale" uses only the time in the chair | Barbers present, undo, skip, pause |
| 6 | UPI QR for the exact amount first. The bill is saved when staff tap **Received** | Nothing: the rest is in feature 3, on branch `next` |
| 11 | No screen says "sent" for a simulated message. Recovered rupees show only for the demo salon, labelled as demo data | "Today's messages" with **Sent**, in feature 7 |
| 12 | The 4-star rule is gone. New rows leave `reviews.route` empty | Asking 2 hours after the bill |
| 13 | Consent channel is "staff" when staff add the client. A public form never changes a saved name, and the ticket and booking pages no longer show the name | Keeping the different name as a note |

## Build next

Build in this order. Each one is a full slice: domain rule, store, API, screen and tests.

### 1. GST-correct bill

**User story.** As a shop owner, I get a lawful bill whether or not I am registered, so that I never charge the wrong tax. Metric: activation.

**Rules.**
- Setting "Are you registered for GST?" Default: no. Not registered: heading "Bill". No GSTIN, no tax line. `gst = 0`.
- Registered: a valid 15-character GSTIN is required. Heading "Tax invoice". Service rate is the constant `SALON_SERVICE_GST_PERCENT = 5`. The owner cannot edit it. Print SAC 999721 on hair and barber services. Other beauty services use other codes in group 99972: confirm them with an accountant.
- "Menu prices include GST" defaults to yes. Then `taxable = round(price × 100 / 105)`, and CGST and SGST are each `round(taxable × 2.5%)`. Any paisa left goes to "Round off". If prices exclude GST, add 5% to the net and round the total to the nearest rupee, half up. Commission is always worked out on `taxable`.
- Bill number: financial year plus a counter, for example `2627-000123`. It restarts on 1 April. It is unique per shop, and a clash is retried inside the transaction.
- Registered shop, bill under ₹200, no invoice asked for: short receipt now, one consolidated invoice at day close.
- A package or membership sale also gets a bill number. Our reading for a registered shop: tax a package of named services when it is sold, and not again at each session. Tax wallet money when it is spent. An accountant must confirm this before launch.
- Turnover meter: bills since 1 April, products included. Notices at ₹15 lakh and ₹18 lakh (estimate), and at ₹20 lakh. A setting changes the limit to ₹10 lakh for special category states. Old bills keep their stored numbers. New bills stop reading `orgs.gst_percent`.

**Data.** `orgs`: `gst_registered` boolean default false, `prices_include_gst` boolean default true, `gst_threshold_paise`. `visits`: `doc_type`, `bill_code`, `cgst`, `sgst`, `round_off`, and `status` (`awaiting_payment`, `paid`, `void`), which features 2 and 3 need. `customer_packages` and `memberships`: `bill_code`, `taxable`, `gst`. Unique index on (`org_id`, `bill_code`) where it is set. **Screens.** Settings card "GST". Bill page `/b/[token]` with print and share. Dashboard turnover meter.

**Acceptance checks.**
1. Unregistered shop, ₹300 haircut: total ₹300, tax 0, and the page contains neither "GST" nor "Tax invoice".
2. Registered, inclusive, ₹300: taxable 28571 paise, CGST 714, SGST 714, round off 1, total 30000.
3. Registered, exclusive, ₹150: 15750 paise becomes a ₹158 total, with round off 50.
4. The settings API refuses a service rate other than 5, and refuses "registered" without a valid GSTIN.
5. Twenty checkouts at once give 20 different bill codes.

### 2. Chair screen for the barber

**User story.** As a barber working alone, I add, serve and bill a walk-in in three taps, so that my list is right even on Sunday. Metric: activation and retention.

**Rules.**
- Screen mode is "Chair" for a barbershop and "Desk" (today's screen) for a salon. The owner can switch. Chair mode has one card per barber present. It shows the token in the chair, minutes passed, six service tiles, and the buttons **Cash**, **UPI** and **More**. An empty chair shows **Next**. Labels are in English and Hindi, and buttons are at least 56 px high (estimate).
- **+ Walk-in** adds a token with the shop's default service. No name, no phone, no consent box. It is stored against the shop's one hidden "Walk-in" client.
- **Cash** closes the bill for the tiles chosen and starts the next waiting token at that chair. **UPI** shows the QR first, and **Received** does the same. Split payment comes in feature 3. The next token is the oldest that asked for this barber or for anybody.
- **Undo** for 10 seconds after Cash, Received, Next or Skip, by the person who tapped. It restores the token, and voids the bill if there was one. **Skip** moves a token back one place. A second skip sets it to `left`.
- Queue states: `open`, `paused` (no new QR tokens, staff can still add), `closed`. It opens and closes with shop hours, and stays closed on the weekly off day.
- Waiting time uses barbers present now, not all active ones. Show a range of 0.8 to 1.3 times the estimate, rounded to 5 minutes (estimate).
- **Stale rule:** if someone is in a chair for more than 1.5 times the service time and at least 20 minutes, and nobody has tapped anything, hide the time and show "Ask at the shop" (estimate). Position stays visible.
- QR join: name optional, phone optional. Consent is asked only when a phone is given. One waiting token per browser. Refuse a new token when the queue is paused, closed or has 30 waiting (estimate).
- After joining, the ticket page may ask: "Want a reminder when your next haircut is due?" This is where the phone number is earned. The words "We will WhatsApp you" go away until a provider exists.

**Data.** `orgs`: `shop_type`, `screen_mode`, `queue_state`, `weekly_off_day`, `default_service_id`, `language`. `customers`: `is_walk_in` boolean default false (one hidden row per shop). `queue_entries`: `source`, `service_day`, `position`, `skips`, `device_key`. Unique index on (`org_id`, `service_day`, `ticket_no`) where the day is set. New table `attendance` (`stylist_id`, `day`, `in_at`, `out_at`). **Screens.** `/staff` in chair mode at 360 px width. Ticket page. QR page with a paused or closed state.

**Acceptance checks.**
1. An end-to-end test at 360 px adds, serves and bills a cash walk-in in 3 clicks with no typing.
2. Cash on token 5 sets it to `done`, creates one bill and starts token 6, in one transaction.
3. Undo within 10 seconds puts token 5 back in the chair, returns token 6 to waiting and marks the bill void.
4. Three active barbers with one present gives the one-barber waiting time. A stale chair returns a position and no time.
5. The hidden walk-in client never appears in the client list, nudges or reviews.

### 3. Checkout that matches the counter

**User story.** As the person at the counter, I take money the way clients pay it, so that the bill is always true. Metric: activation and revenue.

**Rules.**
- One bill takes 1 to 4 payments by cash, UPI, card or wallet. The wallet may cover part. Payments plus dues must equal the total.
- UPI: show a QR for the exact amount from `upiLink()`. The bill is `awaiting_payment` until staff tap **Received**. The last 4 digits of the UPI reference are optional. Nothing is marked paid by itself.
- **Dues (udhaar):** only for a named client with a phone. Default limit ₹500 for a barbershop and ₹2,000 for a salon (estimate). The owner can go over it with a confirm. A later payment clears the oldest due first. The owner can write off a due with a reason. A due reminder is a `wa.me` link that a person sends.
- Manual discount in rupees or percent, applied after package and membership, before tax. Staff limit 10% (estimate). Above that, the owner only. Tip is separate from the total: no tax, no shop revenue, one barber. Each bill line may name its own barber.
- Packages: one session per matching service, soonest expiry first. Show "4 of 6 left" before confirming, and print it on the bill. Sessions can never go below 0, even with two checkouts at once.
- **Void:** owner only, with a reason. It keeps the row and number, reverses payments, dues, sessions, wallet and commission, and shows in day close. Bills are never deleted or edited.

**Data.** New `payments` (`visit_id` nullable, `customer_id`, `kind` bill, plan_sale or due, `method`, `amount`, `upi_ref_last4`, `received_by`, `received_at`, `voided_at`). New `dues_ledger` (`customer_id`, `visit_id` nullable, signed `amount`, `reason` opening, bill, payment or write_off). `visits`: `manual_discount`, `tip`, `tip_stylist_id`, `created_by`, `voided_by`, `voided_at`, `void_reason`. `visit_lines`: `stylist_id` nullable. `orgs`: `dues_limit_paise`, `staff_discount_limit_percent`. Copy old bills into `payments` once. **Screens.** Checkout dialog: total, quick methods, "Split", "Add to dues", UPI QR sheet. Client page: dues and history.

**As built.** Two things differ from the text above. Old bills are not copied into `payments`: no migration rewrites data, so the code reads them from `visits.payment_method`. The main path still shows the QR first and saves on **Received**; "Not paid yet: save and wait" is the second choice, so a client who changes their mind does not use up a bill number. Added: `visits.tip_method` (a cash tip goes straight to the barber and never enters the drawer), `saved_actions` (a second tap saves nothing), cancel for an unused package sale and for a due payment, and "The shop owes" when a cancelled bill's due was already paid.

**Acceptance checks.**
1. ₹500 as ₹200 cash plus ₹300 UPI stores two payments that add up to 50000 paise.
2. ₹500 with ₹300 paid leaves a due of ₹200. A later ₹200 brings it to 0. The hidden walk-in client cannot have a due.
3. A void returns the package session and the wallet money, and keeps the bill number.
4. Two checkouts at once on the last package session: one succeeds, one gets a clear error.
5. A UPI bill does not count as revenue before **Received**.

### 4. Day close

**User story.** As an owner, I check the drawer in two minutes each night, so that missing cash shows the same day. Metric: retention.

**Rules.**
- A close covers everything since the last close, not a calendar day. Expected cash = opening float + cash payments (bills, plan sales, dues) − cash expenses − cash advances and pay − tips paid out in cash.
- The owner or a trusted staff member types the counted cash. The difference is stored. A note is required above ₹100 (estimate). Also show UPI, card and wallet totals, dues given and recovered, voids, discounts and bills per barber.
- UPI is shown as "check this against your UPI app", because we cannot verify it. Expenses need an amount, one of 6 types and a note. A registered shop also gets the consolidated invoice for bills under ₹200.
- Only the owner can reopen the latest close, with a reason. Older closes stay locked. "Share on WhatsApp" opens a `wa.me` summary for an owner who is away.

**Data.** New `day_closes` (`period_start`, `period_end`, `opening_float`, `expected_cash`, `counted_cash`, `difference`, `totals` JSON, `note`, `closed_by`, `reopened_at`). New `expenses` (`amount`, `method`, `type`, `note`, `created_by`). **Screens.** "Close day" on the staff and owner screens. List of past closes with CSV export.

**As built.** The consolidated invoice for bills under ₹200 waits for feature 1. The opening float is typed only for the first close; after that it is what was left in the drawer last time (`day_closes.left_in_drawer`). `expenses` also holds advances, pay and tips handed over (`kind`, `stylist_id`), and a mistake gets a second row with the opposite amount (`reverses_id`). Feature 6 can read the advances from there. The 6 expense types (our choice): products and supplies, tea and snacks, rent and electricity, repairs, taken by the owner or put in the bank, something else. A cash tip never enters the drawer; a UPI or card tip is listed until somebody hands it over. `orgs.books_closed_at` makes sure that a payment saved while somebody closes the day lands in the next close. A first close before 6 am also covers the day before (estimate).

**Acceptance checks.**
1. Float ₹500, cash bills ₹3,200, expense ₹150 and advance ₹1,000 give expected cash of ₹2,550.
2. A package sold for cash is included.
3. A bill made after closing falls in the next close.
4. A difference of ₹150 without a note is refused, and so is a reopen by staff.

### 5. Setup and client import

**User story.** As a new owner, I start with a ready menu and bring my clients safely, so that I make a real bill in the first hour. Metric: activation.

**Rules.** Setup: pick a shop type. A ready menu appears with every price editable on one screen. Add barbers by name and share. Only the shop name, type and one barber are required. The [setup section](#first-hour-setup-for-a-real-business) has the defaults. Import: one CSV (UTF-8, comma, semicolon or tab), one `.vcf` file, or lines pasted from a sheet or chat. At most 2,000 clients at a time and 2 MB (estimate).

| Column | Required | Accepted header names | Rule |
|---|---|---|---|
| `name` | Yes, unless a phone is given | Name, First Name with Last Name, Given Name, Client, Customer | 2 to 60 characters, as today. If blank, use "Client" plus the last 4 digits |
| `phone` | No | Phone, Mobile, Mobile phone, WhatsApp, Phone 1 - Value | Strip spaces, `+91`, `91` and a leading 0. Must be 10 digits starting 6 to 9. Several numbers in a cell: take the first valid one, put the rest in notes |
| `last_visit` | No | Last visit, Last appointment, Date | DD-MM-YYYY with `-`, `/` or `.`, or YYYY-MM-DD. Future dates are refused |
| `last_service` | No | Service, Last service | Matched to the menu, ignoring case. No match goes to notes |
| `birthday` | No | Birthday, DOB | Day and month kept, year dropped |
| `due_amount` | No | Due, Balance, Udhaar, Baki | Rupees, 0 or more. Creates an "opening" due |
| `package_name`, `sessions_left`, `package_expiry` | No, but all together | Same names | The package must exist first |
| `notes` | No | Notes, Client notes | Up to 500 characters |

- Steps: upload, match columns, preview (new, update, duplicate, bad), import, result. Duplicates match by phone only, never by name. A match fills blank fields and never overwrites a saved name.
- Rows without a phone become name-only clients: findable and billable, but with no dues or messages. `last_visit` is shown on the client page. Nudges start after the first real bill.
- For `.vcf` files nothing is ticked at first. The owner ticks real clients, because family and suppliers are mixed in. Bad rows never stop the good ones. They download with a reason column.
- Every imported client starts with marketing **off** and no consent record. A "Send notice" list gives one `wa.me` message each, with a link to agree or refuse.
- Undo works for 7 days (estimate) and removes only clients with no bill since. Escape cells that start with `=`, `+`, `-` or `@` on every CSV export.

**Data.** New `import_batches` (`source`, `file_name`, `row_counts` JSON, `status`, `created_by`, `undone_at`). `customers`: `source`, `import_batch_id`, `last_visit_on`, `last_service_id`, `birthday_md`, `preference_token`. `customers.phone` stays required: name-only clients get an internal value `none:<id>` that is never shown or messaged. **Screens.** Three-step setup. Import wizard. Public preference page.

**As built.** Setup has three screens (shop, prices, team) and can run again: it saves new prices, adds what is missing and removes nothing. `orgs` got `shop_type`, `weekly_off_day` and `setup_done_at`; nobody can book on the weekly day off. The Hindi labels show on the setup screen only, because feature 2 brings them to the chair screen. A name-only client is recognised in a second import by `customers.import_key`, a hash of the whole row. Two rows with the same phone are joined, but when the second one also has dues or a package it is refused, because adding up money would be a guess. Old dues are added only to a client who has no dues entries yet. An imported package is no sale: it counts in no total, and the owner can cancel it and import the right row again. Undo also keeps a client who has a booking, a payment or an answer to the notice. The preference page never turns offers back on after a "no".

**Acceptance checks.**
1. Choosing "Barbershop" and one barber lets a test make a bill with no other input.
2. `+91 98765 43210`, `09876543210` and `9876543210` import as one client.
3. A file with 3 good and 2 bad rows imports 3 and returns 2 with reasons.
4. An imported client gets no marketing nudge until consent is recorded.
5. Undo removes unbilled clients, keeps the one with a bill, and is refused to another shop.

### 6. Staff pay and settlement

**User story.** As an owner, I settle each barber from a slip we both can see, so that pay day has no argument. Metric: retention and revenue (Growth tier).

**Rules.** One pay plan per barber, with a start date. A change never alters past days.

| Plan | Formula for the period |
|---|---|
| Split | share % × own service revenue. Default 50% for a barbershop |
| Salary | fixed salary, less unpaid absent days × salary ÷ 30 |
| Salary plus commission | salary + % × service revenue |
| Salary plus target | salary + steps on revenue above the target. Target defaults to 3 × salary. Steps default to 10% on the first ₹20,000 above it, 15% on the next ₹20,000, then 20% |
| Chair rent | revenue − rent × days present, or − monthly rent. If the barber keeps his own cash, the slip shows only the rent he owes |

- Revenue means `taxable` on lines the barber did. Voided bills are out. Package sessions count at price ÷ sessions. Package and product sales use their own percent, 10% each by default (estimate). Today a package sale and each redemption can both pay commission. Keep that, but show the two percentages side by side.
- Tips are added in full, except those already handed over in cash.
- Advance: amount, date and method. Warn above 50% of what is earned so far (estimate). It is deducted at settlement, and any balance carries forward.
- Settlement states: `draft`, `agreed`, `paid`. A paid one is locked, and corrections go in the next one. A barber sees only his own slip, and never client phone numbers. This is not legal payroll: no PF, ESI or TDS.

**Data.** New `pay_plans` (`stylist_id`, `starts_on`, `mode`, `percent`, `salary`, `target`, `steps` JSON, `rent`, `rent_period`, `keeps_own_cash`, `product_percent`). New `pay_entries` (`stylist_id`, `kind` advance, bonus, deduction or payout, `amount`, `method`, `on_date`, `settlement_id`). New `settlements` (`stylist_id`, `from_on`, `to_on`, `status`, `lines` JSON, `net`, `paid_at`). Existing `stylists` commission columns become each barber's first plan. **Screens.** Team page with plan and advance. Settlement slip with print and `wa.me` share. "My earnings" for a barber.

**Acceptance checks.**
1. Split 50%, revenue ₹40,000, advance ₹3,000: net ₹17,000.
2. Salary ₹20,000, target ₹60,000, one 15% step, revenue ₹85,000, products ₹8,000 at 10%, tips ₹2,500: net ₹27,050. This is the worked example in the [SalaryBox guide](https://salarybox.in/blog/payroll-attendance-management-for-salons-spas-beauty-businesses-in-india-complete-guide-2026/), accessed 2026-12-29.
3. Default steps, salary ₹20,000, revenue ₹1,10,000: commission ₹7,000.
4. Chair rent ₹500 a day for 24 days, revenue ₹30,000: net ₹18,000.
5. A barber asking for another barber's slip gets 404.

### 7. Messages a person really sends, and fair reviews

**User story.** As an owner, I send today's reminders from my own WhatsApp, so that clients come back and the rupee figure is honest. Metric: retention and revenue.

**Rules.**
- "Today's messages" lists due nudges, tomorrow's bookings, dues and import notices. Each row has **Open WhatsApp** (`waMeLink()`) and then **Sent** or **Not sent**. States: `queued`, `opened`, `sent`, `skipped`. Only `sent` counts toward the 14-day recovery window and the limit of 2 marketing messages in 30 days.
- Marketing goes only to clients who agreed, with an opt-out link in every text. At most 20 rows a day, none from 9 pm to 9 am (estimate).
- Record consent as "staff" when staff add a client, and "qr" when the client does. Never overwrite a saved name from a public form. Store the new one as a note.
- Reviews: every rating sees the same Google link and the same private comment box. Remove the 4-star rule. No reward for a review. The request appears in the list 2 hours after the bill (estimate), not at the counter.

**Data.** `outbox`: more `status` values, `opened_at`, `sent_at`, `sent_by`, `due_at`. `reviews.route` stays for old rows, and new rows leave it empty. **Screens.** "Today's messages" on the owner and desk screens. Review page.

**Acceptance checks.**
1. A nudge that is only `opened` never creates recovered revenue. A `sent` one does, within 14 days.
2. A client without marketing consent never appears as a nudge.
3. Ratings 1 and 5 both return the Google link.
4. A client added by staff has consent channel "staff". A queue join with another name leaves the saved name as it was.

### 8. Product lines on the bill

**User story.** As a salon owner, I sell a shampoo on the same bill, so that retail money is counted. Metric: revenue.

**Rules.** A product has a name, a price and a GST rate of 5% or 18%. It never uses the service rate. Products and services sit in separate groups with separate tax totals. Membership discount does not apply unless the owner turns it on. Quantity is 1 to 20. Commission uses the product percent from the pay plan. An optional count goes down by one per sale and warns at 2 left (estimate). It never blocks a sale.

**Data.** New `products` (`name`, `price_paise`, `gst_percent`, `hsn`, `stock_qty` nullable, `active`). New `visit_product_lines` (`visit_id`, `product_id`, `name`, `qty`, `net`, `gst`, `stylist_id`, `commission`). **Screens.** Products tab in the menu. "Add product" at checkout.

**Acceptance checks.**
1. A registered shop with a ₹300 service and a ₹590 product at 18%, both inclusive, shows product tax of 9000 paise and service tax at 5%.
2. An unregistered shop shows no tax on either.
3. A void puts the count back, and product revenue counts toward the turnover meter.

## First-hour setup for a real business

Target: first real bill within 5 minutes, all of this within 60 (estimate).

| Minute | Step | Default |
|---|---|---|
| 0–3 | Shop name, city, type (barbershop, unisex salon, ladies' parlour, spa) | Barbershop: chair screen. Others: desk screen |
| 3–5 | Accept the ready menu, make one test bill, void it | GST registered: no. The owner is the first barber |
| 5–12 | Correct prices on one screen | Tables below |
| 12–18 | Add barbers and their pay | Barbershop: 50% split (sourced in 07). Salon: salary plus target, 3 × salary (sourced, vendor) |
| 18–22 | Hours and weekly off | Barbershop 8 am to 9 pm, salon 10 am to 8 pm (estimate). Weekly off is asked, with Tuesday suggested |
| 22–30 | UPI ID, then a ₹1 test scan. Print the QR sheet for the mirror | Cash works without a UPI ID. Queue open during shop hours |
| 30–50 | Import clients, or skip | Skip is a large button |
| 50–60 | Open the screen on each barber's phone, do 3 practice tokens, close the day | Float ₹500 (estimate) |

**Barbershop menu.** Prices are the Maharashtra association list of June 2026 ([source in 07](07-deep-research.md#the-small-barbershop-1-to-5-chairs)). Small towns charge less. Durations and repeat days are estimates.

| Service | Hindi label | Price | Minutes | Repeat days |
|---|---|---|---|---|
| Haircut (default) | बाल कटाई | ₹180 | 25 | 28 |
| Shave | शेव | ₹120 | 15 | 7 |
| Beard trim | दाढ़ी सेट | ₹150 | 15 | 14 |
| Haircut and beard | बाल और दाढ़ी | ₹300 (estimate) | 40 | 28 |
| Head massage | सिर की मालिश | ₹180 | 15 | none |
| Hair wash | बाल धुलाई | ₹120 | 10 | none |
| Facial | फेशियल | ₹700 | 45 | 30 |
| Hair spa | हेयर स्पा | ₹600 | 45 | 30 |

**Unisex salon menu.** All values are estimates, taken from our demo data in `src/server/db/seed.ts`.

| Service | Price | Minutes | Repeat days | Service | Price | Minutes | Repeat days |
|---|---|---|---|---|---|---|---|
| Men's haircut | ₹300 | 30 | 28 | Hair spa | ₹1,500 | 60 | 30 |
| Women's haircut | ₹700 | 45 | 45 | Facial | ₹1,200 | 60 | 30 |
| Root touch-up | ₹1,200 | 60 | 42 | Waxing | ₹500 | 30 | 21 |
| Global colour | ₹2,500 | 120 | 50 | Manicure | ₹600 | 40 | 21 |

A ladies' parlour starts from this list without men's rows. A spa starts from hair spa, facial and a body massage it prices itself (estimate). **Plans, off until the owner turns them on (estimate).** Hair spa, pay for 5 and get 6, valid 180 days. Barbershop pass: 4 haircuts for the price of 3.5, valid 150 days. Membership: pay ₹5,000, get ₹5,500 wallet credit, valid 365 days. A registered shop sees a note that GST may be due when the money is received.

**What we need from the shared foundation.** We name these and do not specify them: a sign-in for barbers without an email, such as a PIN on a shared shop phone; a "barber" role tied to one stylist record; plan limits by chair or outlet, not by staff login; and monthly plans, because yearly lock-in is a complaint in reviews. One pricing decision is for the owner of CraftLayer: allow billing on the free tier for a small shop, since free rivals already include it.

## Not now

| Leave out | Why |
|---|---|
| Stock by gram, suppliers, purchase orders | Needs discipline a new shop lacks. Product lines cover the sale |
| WhatsApp API sending, bots, AI receptionist | No provider account yet. `wa.me` is enough to prove rebooking |
| Online payment, automatic UPI confirmation | No gateway account. Staff confirm |
| Composition scheme and bill of supply | 6% is dearer than 5%, so few salons should choose it |
| Full payroll: PF, ESI, TDS, biometric attendance | A separate product. SalaryBox and others do it |
| Full offline mode | Large work. First show a clear "not saved, retrying" banner and never lose a tapped bill |
| Marketplace or salon discovery | Fresha is already there and free to join in India |
| Several branches, kiosk hardware, printer drivers, native app | Prove one shop first, with browser print and a shared link. No download is an advantage for customers |
| Voucher and gift card accounting | The tax treatment of packages is not settled. Ask an accountant first |
