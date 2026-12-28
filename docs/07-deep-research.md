# GlowDesk deep research

Every link in this file was accessed 2026-12-29. Claims marked **(snippet only)** were seen in a search result and the page itself was not read. Claims marked **(estimate)** are our own reasoning. App store reviews are quoted exactly, spelling included. This file does not repeat the market size and list prices in [04 market research](04-market-research.md). The build plan that follows from it is in [08 build spec](08-build-spec.md).

## What we learned in ten lines

1. The GST rate in our code is wrong. Salon and barber services moved from 18% to 5% without input credit on 22 September 2025, and the 5% is mandatory. We default to 18%.
2. Most small barbershops should charge no GST at all. A shop below ₹20 lakh a year is not registered, and the law bars it from collecting tax.
3. A barbershop has no receptionist. The person cutting hair runs the screen, so three taps per customer is the ceiling. Our flow needs about twelve taps plus a typed name and phone number.
4. We found no independent evidence that Indian barbershop customers use a QR queue, and none that they ignore it. US walk-in chains prove remote check-in works, but they have counter staff who keep the list correct.
5. Queues fail in one way everywhere: the list stops matching the shop. A queue that the barber does not update is worse than no queue.
6. The barbershop pay norm we could source is a 50% split of the bill. Salons pay a salary plus commission above a target, usually three times the salary. Our code handles the first and not the second.
7. Our checkout takes one payment method per bill. It has no part payment, no credit (udhaar), no tip and no way to cancel a wrong bill.
8. Free rivals already give away what our paid Starter tier sells. Parlor Hisab offers two-tap bills, UPI QR with the exact amount, dues and commission, offline, for ₹0.
9. Fresha's India price page now shows its subscription as free. Our sales answer to "Fresha is free" is wrong for India.
10. Our review step sends only happy clients to Google. Google's policy bars that. It must change before a real shop uses it.

## A day in the business

### The small barbershop (1 to 5 chairs)

| Time | What happens | Source |
|---|---|---|
| Opening | One Bengaluru shop opens at 6.30 am and closes around 8 pm. A Delhi roadside barber works 8 am to 6 pm. | Deccan Herald (snippet only); [Al Jazeera](https://www.aljazeera.com/features/longform/2024/11/17/a-day-in-the-life-of-a-new-delhi-roadside-barber) |
| Weekday | Slow. The same Bengaluru shop reports 8 to 10 customers a day. | Deccan Herald (snippet only) |
| Sunday | Full. "A Sunday morning, you open the door to find the sofas and chairs occupied." | [A customer's essay](https://vikrchan.substack.com/p/banni-saar-aaytu) |
| Weekly off | Tuesday by tradition in much of India. Dakshina Kannada and Udupi moved to Sunday. | [Al Jazeera](https://www.aljazeera.com/features/longform/2024/11/17/a-day-in-the-life-of-a-new-delhi-roadside-barber); [Deccan Herald](https://www.deccanherald.com/india/karnataka/sunday-holiday-for-salons-in-dk-udupi-844511.html) (snippet only) |
| Closing | Count the drawer, look at the UPI app, pay the barbers their share. | (estimate, from what rival apps advertise) |

- **Size.** In Latur district, city salons have 3 to 4 chairs and each chair earned ₹400 to ₹500 a day in 2020. Shops elsewhere in the district had 2 to 3 chairs at ₹200 to ₹300 a day ([PARI](https://ruralindiaonline.org/articles/barbers-in-lockdown-a-hairs-breadth-from-ruin)).
- **Who works there.** Often family. One owner in that report has three chairs, and his two brothers run the other two.
- **Prices.** The Maharashtra barbers' association list from June 2026 is haircut ₹180, shave ₹120, beard trim ₹150, head massage ₹180 and hair wash ₹120 ([Business Today](https://businesstoday.in/latest/trends/story/haircuts-costlier-in-maharashtra-as-barbers-raise-prices-by-20-535263-2026-06-06)). A Delhi roadside barber charged ₹50 and ₹30 in 2024.
- **Loyalty is to the barber.** "Customers follow the barber, not the signboard" ([CalcGuru](https://calcguru.in/how-to-start-a-mens-salon-in-india/)). The customer essay agrees: "Some customers are very particular about who handles the job. They wait for long hours if need be".

What this means: speed on Sunday, a short price list, a weekly-off setting, and a queue that respects the preferred barber.

### The unisex salon (5 to 15 chairs)

- **Shifts.** Staff often work split shifts, for example 10 to 2 and 5 to 9 ([SalaryBox](https://salarybox.in/blog/payroll-attendance-management-for-salons-spas-beauty-businesses-in-india-complete-guide-2026/), a vendor).
- **Peaks.** The same guide says wedding season and festivals bring two to three times normal demand. This is a vendor claim. A Chennai parlour reported full chairs from Navaratri to Deepavali ([inkl](https://inkl.com/news/chennai-s-neighbourhood-beauty-parlours-now-customise-make-up-looks-and-saree-drapes-this-deepavali), snippet only).
- **Mixed pay under one roof.** A junior on a fixed salary, a senior on salary plus commission, and a freelancer on a 50% share (SalaryBox).
- **Sales mix.** Services, packages, memberships and retail products on one bill. Invoay, Salonist and MioSalon sell most of this bundle.

### Who runs the queue screen, on which phone, and in how many taps

**Answer: the owner-barber, on his own Android phone, standing at the chair. The ceiling is three taps per customer. No typing.**

| Step | Our app today | Target |
|---|---|---|
| Add a walk-in | Add walk-in, type name, type 10 digits, open service list, pick, tick consent, Add | One tap on "+ Walk-in". Default service, no name, no number |
| Start | Open stylist list, pick, Start | Happens by itself when the last bill closes, or one tap on "Next" |
| Bill | Checkout, pick method, Take, Done | One tap on "Cash" or "UPI" on the chair card |
| **Total** | **About 12 taps, one name and 10 digits** | **2 to 3 taps** |

The tap count comes from reading `src/components/StaffApp.tsx` and `src/components/CheckoutDialog.tsx`. The target matches rivals: Parlor Hisab promises "Make a bill in two taps" ([Play Store](https://play.google.com/store/apps/details?id=com.rightdevs.glowbook)), and TokenNo's desk "calls the next number with one tap" ([Play Store](https://play.google.com/store/apps/details?id=com.tokenno.business)).

Why three is the ceiling: a barber has wet or hairy hands and a customer in the chair (estimate). A US barber complained about exactly this kind of extra step, for a client who had not booked in the app: "I would have to manually book him making the whole process longer than it should be" ([Barbr Biz, App Store](https://apps.apple.com/us/app/id1550249560)).

A shared phone fixed near the mirror also works. In that case each chair needs its own large card, and nobody should have to log in and out.

### Does a QR queue help on a Sunday rush?

**Answer: unproven in India. Ship it as a second door, never as the only door. Test it in the pilot before selling it.**

Evidence that remote check-in works:

- Great Clips' app has 4.85 stars from 715,955 ratings, Sport Clips 4.82 from 88,818 and Supercuts 4.73 from 83,881 (Apple's US store data: [Great Clips](https://apps.apple.com/us/app/id414012602), [Sport Clips](https://apps.apple.com/us/app/id1403308360), [Supercuts](https://apps.apple.com/us/app/id529129647)).
- "I love the early check in and being able to see the wait times" (lefty301, Great Clips, 14 December 2026).
- These are chains with counter staff. That is the part a three-chair shop does not have.

Evidence of how it breaks:

- "the app tells me there are 0 people in line ahead of me then I get there and have to wait for 4 other people and an hour wait" (Bassfishn13, [Supercuts](https://apps.apple.com/us/app/id529129647), 14 July 2026).
- "I COULD SEE WAITING TOKENS BUT IT DOESN'T UPDATE COMPLETED TOKEN" (August 2025, [GoToken](https://play.google.com/store/apps/details?id=com.gotoken.userapp), an Indian clinic queue app).
- "my token number is 26 with an expected appointment time of 12:40 PM, but token number 17 is still going on at 1:00 PM" (MashaL pk, GoToken, 27 August 2025).
- "Why have actual queues with real people, when you can queue while not actually being there" (2017, [Slikr](https://apps.apple.com/au/app/id1083307349), an Australian barber queue app).

Evidence from Indian barber queue apps is thin. Baari shows 50+ installs and QueueCut 50+ ([Baari](https://play.google.com/store/apps/details?id=com.baari.app), [QueueCut](https://play.google.com/store/apps/details?id=io.queuecut.app)). Low use may mean low demand or no marketing. We cannot tell which.

Three rules follow:

1. The list must be right even if nobody scans. So every walk-in gets a token in one tap, and billing moves the queue forward by itself.
2. Show position first and time second. Hide the time when the list has gone stale.
3. No app and no forced phone number. A Great Clips user could not check in on the web: "it's forcing me to download the app" (Ajl1112, 9 December 2026). Our web page is an advantage. The required phone number is not.

Pilot test (estimate): five barbershops, four Sundays. Keep the QR on the mirror if 15% or more of Sunday tokens come from it by week four. Otherwise sell billing and day close, not the queue.

### How staff are paid

No survey of Indian salon pay was found. These are the patterns with a source:

| Pattern | Numbers found | Source | Our `src/domain/commission.ts` |
|---|---|---|---|
| Percentage split, no salary | 50% of the bill after training, daily wage during training | [The Hans India](https://www.thehansindia.com/posts/index/Andhra-Pradesh/2016-02-19/From-stone-cutting-to-cutting-hair/208261) (2016) | Works. Set 50 percent |
| Commission only | 35% to 50% | SalaryBox | Works |
| Fixed salary | Mumbai barber ad: ₹12,000 to ₹15,000 fixed, about ₹5,000 incentives | [Apna](https://apna.co/job/mumbai-bombay/barber-784166751) (expired ad) | Missing |
| Salary plus commission on everything | 10% to 15% of service revenue | [AgenticVani](https://agenticvani.pages.dev/blog/salon-management/salon-staff-commission-structure) | Commission works, salary missing |
| Salary plus commission above a target | Target is 3 times salary, then 10% to 20% in steps | SalaryBox | **Missing** |
| Chair rent | ₹500 to ₹2,000 a day, or ₹10,000 to ₹30,000 a month in metros and ₹5,000 to ₹15,000 in smaller cities | [DINGG](https://dingg.app/blogs/do-you-have-empty-chairs-how-to-easily-make-extra-passive-money-from-unused-salon-space) | **Missing** |
| Product commission | 5% to 10%, or 10% to 15% | AgenticVani; SalaryBox (they disagree) | **Missing** |
| Tips | Passed to the stylist in full | SalaryBox | **Missing** |
| Advances | A rival lists "Advances and expenses tracking" and "Settlement workflows" as features | [K Salon Billing](https://play.google.com/store/apps/details?id=com.komalsurwase.saloon) | **Missing** |

- The 50% split is the barbershop default. The owner quoted explains it: "This helps the worker to motivate himself to attend more customers."
- "Commission disputes are the most common fight in salons" (AgenticVani, a vendor). A visible line-by-line slip is the cure.
- Commission must be worked out before GST. On ₹4,00,000 including tax at 15%, paying on the gross costs ₹2,857 too much ([Petpooja](https://blog.petpooja.com/templates-checklist/salon-revenue-commission-calculator-template/)). Our code already does this correctly.
- Chair rental "raises separate employer and GST questions" (CalcGuru). The owner should ask an accountant.

### How money is taken

| Need | Evidence | Our checkout today |
|---|---|---|
| Part cash, part UPI | K Salon Billing, MySalonData and Parlor Hisab all advertise it | Not possible. One method per bill |
| Credit to regulars (udhaar) | Parlor Hisab lists pending dues, due dates and WhatsApp reminders | Not possible |
| UPI QR with the exact amount, shown before payment | Parlor Hisab | We save the bill as paid first, then show a link. No QR and no "money received" step |
| Package redemption | Sold by most paid rivals; Parlor Hisab has packages too | Works: one session per matching service, membership discount after that |
| Wallet that covers part of the bill | Follows from split payment (estimate) | Fails with "Wallet balance is too low for this bill" |
| Discount typed by the owner | Parlor Hisab, MySalonData | Not possible |
| Tip | SalaryBox | Not possible |
| Bill with no name or number | Implied by "Tap the services, then Cash or UPI - the bill is done" (Parlor Hisab) | Not possible. A client record is required |
| Cancel a wrong bill | MioSalon lists cancelled bills as a theft route | Not possible at all |

We found no source that measures how often Indian barbers give credit. Rivals building it is indirect evidence. Ask in the pilot.

### Where money leaks

MioSalon lists 24 kinds of salon theft ([MioSalon blog](https://blog.miosalon.com/salon-theft-exposed-24-revenue-leaks-every-owner-must-fix/), a vendor). The ones software can catch:

1. Cash taken with no bill.
2. A bill edited or cancelled after the cash is collected.
3. Another client's package session used.
4. A product sold but recorded as used in the salon.
5. The client list copied before a stylist resigns.

For us this means: count the drawer each night, never delete a bill, log who did what, show the client their remaining sessions, and hide phone numbers from staff.

## Competitors

Prices were read again on 2026-12-29 from the linked page. Setup time is given only where a source states it.

| Product | Fit | Price | Free tier limit | Setup | What is missing for our buyer |
|---|---|---|---|---|---|
| [Parlor Hisab](https://play.google.com/store/apps/details?id=com.rightdevs.glowbook) | Barbershop, parlour | ₹0. In-app items ₹799 to ₹999 for cloud backup and more phones | None found for billing | Starts without login, ready service menu | No QR self-join. 10+ installs, so unproven |
| [SalonSteps](https://play.google.com/store/apps/details?id=com.digitalsalon.app) | Small salon | In-app items ₹280 to ₹1,850 | Not stated | Not stated | A reviewer asks for product stock and memberships. 5K+ installs |
| [AgenticVani](https://agenticvani.com/pricing) | Small salon | ₹0; Pro ₹499; Ultimate ₹999 a month | "daily basics"; WhatsApp automation is paid | 30-day trial, no card | No proof of use found |
| [Invoay](https://invoay.com/pricing/) | Salon with a counter | Start ₹674 a month (₹8,089 a year), Grow ₹1,349, Expand ₹2,249 per branch, plus GST | No free tier | 60-minute onboarding, helps move old data | Yearly billing. Appointments and commission need Grow |
| [Zylu](https://zylu.co/pricing/) | Salon | Lite ₹799 a month (₹625 on annual), Standard ₹2,499 (₹1,999) | 14-day trial for ₹99 plus GST | Not stated | Lite stops at 4 staff and 300 bookings a month |
| [Salonist](https://salonist.io/pricing) | Salon | Essential ₹990, Advance ₹1,800, Expert ₹2,475 a month, billed yearly | Marketplace listing, 50 appointments a month, no POS | 7-day trial | [SoftwareSuggest](https://www.softwaresuggest.com/salonist) shows ₹5,310 a month. The two disagree |
| [DINGG](https://www.softwaresuggest.com/dingg) | Larger salon | ₹20,000, ₹30,000 or ₹50,000 a year plus GST | None | Demo call needed | Its own site shows no price |
| [Respark](https://www.softwaresuggest.com/respark) | Salon, chain | From ₹12,000 a year | None found | Not stated | A reviewer says the phone app has fewer features than the laptop |
| [MioSalon](https://www.miosalon.com/pricing/) | Salon, spa | From $5 a month, paid by module; from ₹250 a month per outlet on SoftwareSuggest | 7-day trial | Self-serve | Total cost is hard to predict |
| [Fresha](https://www.fresha.com/pricing) | Salon, barber | India page shows Independent and Team subscriptions as free, and the new-client fee as free | 20 free messages per team member a month, then ₹1.60 to ₹5.50 per WhatsApp | Self-serve import | No Indian barbershop queue. We did not test its GST bill |
| [Waitwhile](https://waitwhile.com/pricing/) | Queue only | From $31 a month | 50 visits a month | Self-serve | No billing, no UPI. Too dear |

Two readings of this table:

- **For a barbershop the price to beat is zero.** Free apps already bill, print, track dues and split commission. Our free Queue tier has no billing, so it loses that comparison.
- **For a unisex salon the band is about ₹670 to ₹2,500 a month.** Our ₹1,499 Growth tier fits it.

Squire, theCut and Booksy are US tools priced in dollars. We used them for owner reviews only and did not check their terms for India.

## What owners say

Owners and staff first, then customers.

| # | Quote | Who and where |
|---|---|---|
| 1 | "The common norm is that these will be paid on daily wage basis during training and post training they will receive 50 per cent of the bill paid the customer they have tended to." | Shankar, owner, Navya Hair Styles, Ongole. [The Hans India](https://www.thehansindia.com/posts/index/Andhra-Pradesh/2016-02-19/From-stone-cutting-to-cutting-hair/208261) |
| 2 | "In my village, 12 families are totally dependent on this business. We cannot eat unless we earn" | Uttam, salon owner, Latur district. [PARI](https://ruralindiaonline.org/articles/barbers-in-lockdown-a-hairs-breadth-from-ruin) |
| 3 | "we were compelled to revise them mid-term due to the sharp increase in the prices of consumables" | Shyam Askarkar, Maharashtra Nabhik Mahamandal. [Business Today](https://businesstoday.in/latest/trends/story/haircuts-costlier-in-maharashtra-as-barbers-raise-prices-by-20-535263-2026-06-06) |
| 4 | "my entire old data has not been updated properly" and "data got disappears on its own" | Binal Gada, 1 star, October 2023. [Salonist, App Store India](https://apps.apple.com/in/app/id1491659292) |
| 5 | "Regret taking the yearly subscription of this, money wasted." | 1 star, June 2023. [Salonist, App Store India](https://apps.apple.com/in/app/id1491659292) |
| 6 | "Hangs every moment, even the software doesn't work properly, everyday a new issue comes up" | Same review as 5 |
| 7 | "there should be inventory for selling shampoos and personal care items in the billing" | Reymar Sudharsan, 5 stars, June 2026. [SalonSteps](https://play.google.com/store/apps/details?id=com.digitalsalon.app) |
| 8 | "has reduced almost 90% of my manual workload" | Doyel Banik, 5 stars, November 2026. [SalonSteps](https://play.google.com/store/apps/details?id=com.digitalsalon.app). It reads like a promotion, so weigh it lightly |
| 9 | "some of the features are not available in apk compared to the laptop version. Good for owner to track the revenue on phone." | Preeti Padale, 4 stars, September 2026. [Respark](https://play.google.com/store/apps/details?id=com.relfor.respark) |
| 10 | "the only thing preventing me from giving this a 5 star is that I cannot print an invoice" | Kp. Kimesha, 4 stars, December 2021. [Salon Management & Booking App](https://play.google.com/store/apps/details?id=com.salon.managementapp) |
| 11 | "It helps me track my daily earnings and top-performing grooming services very easily now." | Uttam Sarkar, 5 stars, April 2026. [StyleQ Partner](https://play.google.com/store/apps/details?id=com.styleq.app) |
| 12 | "Squire leaves paying customers waiting days for a response and constantly passes them from one support agent to another." | Owner of a shop with 10+ barbers, 1 star, July 2026. [Squire](https://apps.apple.com/us/app/id957644357) |
| 13 | "I would have to manually book him making the whole process longer than it should be." | Barber, August 2026. [Barbr Biz](https://apps.apple.com/us/app/id1550249560) |
| 14 | "It used to be fairly accurate on wait times and check-in. Now it fluctuates like crazy." | Customer, 3 stars, December 2026. [Great Clips](https://apps.apple.com/us/app/id414012602) |
| 15 | "it puts you at the absolute end of the line" | Customer with an appointment, December 2026. [Sport Clips](https://apps.apple.com/us/app/id1403308360) |
| 16 | "If you enjoy being turned away from a deserted place of business because it's booked out before you arrive, with customers that are not actually there, this is the app for you." | Customer, 1 star, 2017. [Slikr, App Store Australia](https://apps.apple.com/au/app/id1083307349) |

What the quotes add up to:

- **Data loss and failed migration** hurt most (4, 5). Import must show a preview and allow an undo.
- **Phone first.** Owners check money on the phone (9, 11). Nothing important may be laptop-only.
- **Yearly lock-in** creates regret (5). Monthly billing is a selling point.
- **Paper still matters** (10). A shareable, printable bill is basic.
- **Support speed** decides reviews (12).

## Rules and tax

This is a product summary, not tax advice. Ask a chartered accountant before launch.

### GST on services

- **Rate: 5%, split 2.5% central and 2.5% state.** Notification 15/2025-Central Tax (Rate), dated 17 September 2025, serial 35, covers "Beauty and physical well-being services falling under Group 99972". Its condition is that "credit of input tax charged on goods and services used in supplying the service has not been taken" ([notification text](https://bcasonline.org/wp-content/uploads/2025/09/No.15-2025-Central-Tax-Rate.pdf)).
- **Barbers are named.** The GST Council FAQ says services "of health clubs, salons, barbers, fitness centers, yoga, etc. will attract GST rate of 5% without ITC. These services attracted 18% GST earlier" ([GST Council](https://gstcouncil.gov.in/sites/default/files/2025-09/faq.pdf)).
- **It is not a choice.** "Service providers do not have the option to charge 18% with ITC on these services" ([PIB](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2167151)).
- **Input credit.** None on goods and services used only for salon work. Credit on shared inputs is reversed in proportion (same PIB note).
- **Code to print.** SAC 999721 for hairdressing and barbers (CalcGuru).

### The shop below the threshold

- **Limit.** ₹20 lakh of yearly turnover for services ([GST Council booklet](https://gstcouncil.gov.in/sites/default/files/2024-02/sectoral-booklet-msme.pdf)), ₹10 lakh in special category states. Product sales count too ([Taxaj](https://www.taxaj.com/learn/gst-on-salon-and-beauty-services/)).
- **No tax on the bill.** Section 32(1): "A person who is not a registered person shall not collect in respect of any supply of goods or services or both any amount by way of tax under this Act" ([CGST Act](https://cbic-gst.gov.in/pdf/CGST-Act-Updated-30092020.pdf)).
- **What to print.** The heading "Bill" or "Cash memo", with shop name, bill number, date, services, amount and payment method. No GSTIN, no tax line, no words "Tax invoice".
- **Sources disagree on the heading.** Some guides tell unregistered shops to issue a "bill of supply". Section 31(3)(c) gives that document to registered persons, for exempt or composition supplies. Petpooja's glossary says "ordinary bill or cash memo" ([Petpooja](https://blog.petpooja.com/glossary/unregistered-dealer/), snippet only). We follow the Act.
- **The limit is close.** Four chairs, 10 haircuts a chair a day, ₹180 each and 26 days a month gives about ₹22.5 lakh a year (estimate). At 3 chairs it is about ₹16.8 lakh (estimate). A turnover meter is useful.
- **The fear is real.** Karnataka sent GST notices in 2025 based on UPI receipts, and some shops removed their QR codes ([Angel One](https://www.angelone.in/news/economy/upi-gst-notices-in-karnataka-worry-small-traders)). A small shop may refuse software because it fears a record. Say clearly that the data belongs to the shop.

### The registered shop

- **Bill numbers.** A serial of up to 16 characters, consecutive and unique for a financial year ([Rule 46](https://www.cggst.com/uploads/document/1755065070-rule-46.pdf)). Ours is a plain counter with no unique rule in the database.
- **Bills under ₹200.** No separate invoice is needed if the client is unregistered and does not ask. One consolidated invoice is then made at the end of the day (Rule 46). Many barbershop bills fall under ₹200, so day close should make it.
- **Products.** They carry their own rate. Common shampoo, hair oil and soap are 5%. Other cosmetics and perfume are 18% (CalcGuru, Taxaj). "Bill services and products on separate lines" (CalcGuru).
- **Packages and memberships.** GST falls due when the advance is received (Taxaj, CalcGuru), and section 31(3)(d) asks for a receipt voucher. Our package sale records no tax and no document number. [Circular 243/2024](https://gstcouncil.gov.in/sites/default/files/2025-01/circular-no-243-2024.pdf) treats vouchers differently, and it does not clearly cover salon packages. Ask an accountant.
- **Composition scheme.** 6% for services, dearer than 5% (Taxaj). We will not support it at first.

### Payments

- **UPI above ₹2,000 is no longer free for larger merchants.** From 15 October 2026 a 0.4% fee applies to merchant payments above ₹2,000, capped at ₹300. Small merchants who take up to ₹1 lakh a month by UPI QR are exempt, and the merchant cannot pass the fee on ([Business Today](https://www.businesstoday.in/personal-finance/story/upi-mdr-rules-rs12-on-rs3000-rs200-on-rs50000-and-rs300-cap-on-rs75000-payments-check-faqs-555724-2026-09-15)). Haircuts are not affected. Packages and bridal bills are.
- **Record cash and digital separately.** Presumed profit for income tax is 6% on digital receipts and 8% on cash (CalcGuru). This is another reason for a day close.

### Client data and reviews

- **DPDP Act, old client lists.** Where a person gave consent before the Act starts, the shop must send a notice "as soon as it is reasonably practicable" and may continue until consent is withdrawn (section 5(2), [Act text](https://www.meity.gov.in/static/uploads/2024/06/2bf1f0e9f04e6fb4f8fef35e82c42aa5.pdf)). A phone contact with no record of consent is weak ground. So imported clients start with marketing off.
- **Dates.** Notice and consent duties start around 13 May 2027 ([PIB](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf), snippet only).
- **Google reviews.** Businesses should not "Discourage or prohibit negative reviews, or selectively solicit positive reviews from customers" ([Google](https://support.google.com/contributionpolicy/answer/7400114?hl=en)). The same page warns against pressing people to review while they are on the premises. Our `src/domain/review.ts` sent 4 and 5 stars to Google and kept 1 to 3 private. That was selective. Fixed on 2026-12-29: every rating gets the same link.

## The first hour

### What the owner has to get through

| Step | Where it goes wrong | Evidence |
|---|---|---|
| Sign in | Our code goes to a simulated outbox, so a real owner cannot get in | `src/server/store/auth.ts` |
| Type the price list | 15 to 40 services by hand. Rivals start with a ready menu | Parlor Hisab |
| Add staff and their share | Our form offers percent or flat only | `src/components/owner/TeamPanel.tsx` |
| Bring old clients | Failed imports lead to one-star reviews | Quote 4 |
| First bill | Must work before any of the above is perfect | (estimate) |
| Print or share a bill | Asked for by name | Quote 10 |
| Get staff to use it | "By week three, they're back to WhatsApp because "it's faster."" | [DINGG blog](https://dingg.app/blogs/10-signs-your-salon-needs-a-digital-upgrade) (snippet only) |

Why owners drop out, in our reading (estimate): too much typing before the first useful result, old data that does not arrive, and a screen slower than a notebook. The order must be: pick a shop type, get a ready menu, make a real bill inside five minutes, and import clients later.

### What a client list looks like

| Source | Shape | What to expect |
|---|---|---|
| Phone contacts | `.vcf` file from the phone, or CSV from Google Contacts | Names like "Raju haircut" or "Priya mam". Family and suppliers mixed in. Several numbers per person |
| Paper register | Handwritten name, phone, date, service, amount, balance | Someone types it, or pastes from a sheet. Many rows have no phone |
| Rival app | CSV or Excel export with that app's column names | Dates in different orders, `+91` or `0` before numbers, packages in a separate file |

The first and third "what to expect" notes are estimates. These points are sourced:

- Google Contacts exports Google CSV, Outlook CSV or vCard ([Google](https://support.google.com/contacts/answer/15147365)). We could not confirm its exact column names, so accept several spellings.
- Fresha's importer is a good model. It takes CSV with first name, last name, email, mobile, gender, notes and birthday. Only the first name is required. It matches columns, previews, lists bad rows for download, and finds duplicates by phone or email, never by name ([Fresha help](https://www.fresha.com/help-center/knowledge-base/clients/326-import-your-existing-client-list)).

The exact import format is in [08 build spec](08-build-spec.md#5-setup-and-client-import).

### Consumables and product stock

**Answer: stock is not needed for the first release. A product line on the bill is needed soon after. Consumables per service come later.**

- Rivals do include stock (Parlor Hisab, Invoay). One reviewer asks to sell shampoo on the bill (quote 7).
- A barbershop sells few products (estimate). A salon does sell retail, and its staff earn 5% to 15% on it.
- Consumable prices do hurt owners (quote 3). But measuring grams of colour per client needs staff discipline that a new user will not have (estimate).

## Where we can win

1. **A queue that stays right by itself.** In every failure we read, someone forgot to update the list. If "Cash" or "UPI" both closes the bill and calls the next token, the list is a by-product of billing. We found no Indian app that says it does this.
2. **Repeat visits measured in rupees.** Rivals send reminders. We did not find one that shows "₹X came back because of this message". Our code already tracks it. It must count only messages a person really sent.
3. **A pay slip the barber can check himself.** Each line shows client, service, share, tip and advance, on the barber's own phone. Vendors call commission the most common fight, yet the usual feature is a report for the owner.

Where we should not fight: price against free billing apps, all-in-one feature lists, and offline use. Parlor Hisab works with no internet and we do not. Tell pilot shops so.

## What changed since docs/04 (corrections)

| Document says | What is true now | Files to fix |
|---|---|---|
| GST invoice, default 18% in code and demo data | 5% without input credit since 22 September 2025, mandatory | `src/server/db/schema.ts`, `src/server/db/seed.ts`, `src/components/owner/SettingsPanel.tsx`. The 18% on our own subscription is separate |
| Fresha charges per stylist and takes 20% (04, 05, 06) | The India page shows subscription and new-client fee as free. Other countries still show paid plans, so check again before quoting | 04, 05, and the objection table in 06 |
| Fresha entering India with free tiers is a "Low–medium" risk (03) | It has happened | 03 |
| Invoay from ₹799 | From ₹674 a month, billed yearly, plus GST | 03, 04, 05, README |
| DINGG ₹999 to ₹4,000 a month | ₹20,000 to ₹50,000 a year on SoftwareSuggest | 03, 04 |
| Zylu ₹1,299 to ₹3,499 | ₹799 and ₹2,499 monthly | 04 |
| Salonist ₹1,056 to ₹1,887 | ₹990 to ₹2,475, plus a free tier with 50 appointments | 04 |
| MioSalon ₹999 to ₹2,500 | Modular, from $5 or ₹250 a month | 04 |
| "UPI/cash/card split" is built (01, feature 8) | One method per bill. README is right, 01 is wrong | 01 |
| "Day close with cash/UPI split per stylist" (01, owner daily loop) | Not built. The dashboard has no cash or UPI figure at all | 01 |
| Review funnel by star rating (01) | Breaks Google's review policy | 01, `src/domain/review.ts` |
| Rivals listed are all paid (04) | Free Indian billing apps exist, with few installs so far | 04, 05 |

## Sources not reachable

| Source | What happened | Effect |
|---|---|---|
| Capterra, G2, GetApp, Software Advice, Trustpilot | Blocked (403) | No desktop reviews of DINGG, Zenoti or MioSalon. Quotes come from app stores |
| Techjockey | No response | Invoay list price not re-checked there |
| Squire's article on walk-ins | Browser check | Its claim that walk-ins bring 50% to 75% of revenue is snippet only. Not used |
| ThePrint | Blocked (403) | A barber feature was not read |
| Reddit | No useful threads reachable | No forum voices from Indian barbers |
| YouTube reviews in Hindi | None found by search | Gap. Watch some by hand |
| WorkIndia job ads | Blocked (403) | One Apna ad used |
| Respark and DINGG price pages | Refused, or sent to a demo form | Prices are from SoftwareSuggest |
| Deccan Herald on Sunday crowds | Text could not be read | Snippet only |

Still unknown after this work, and best answered by visiting ten shops: whether customers scan a QR on Sunday, how common udhaar is, how many barbers rent a chair, and whether owners fear a digital record of cash.
