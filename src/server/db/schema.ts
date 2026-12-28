import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { DayTotals } from "../../domain/day-close";

const id = () => text("id").primaryKey();
const orgId = () => text("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" });
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();

/** One outlet (salon) = one tenant in the MVP. */
export const orgs = pgTable("orgs", {
  id: id(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  address: text("address").notNull().default(""),
  chairs: integer("chairs").notNull(),
  openMinute: integer("open_minute").notNull(),
  closeMinute: integer("close_minute").notNull(),
  /** Not used for new bills: serviceGstPercent() decides the rate from the GSTIN. */
  gstPercent: integer("gst_percent").notNull().default(18),
  gstin: text("gstin").notNull().default(""),
  upiVpa: text("upi_vpa").notNull().default(""),
  googleReviewUrl: text("google_review_url").notNull().default(""),
  followUpOffer: text("follow_up_offer").notNull().default(""),
  /** The most one client may owe before the owner has to agree. */
  duesLimitPaise: integer("dues_limit_paise").notNull().default(200_000),
  /** The biggest discount staff may type without the owner. */
  staffDiscountLimitPercent: integer("staff_discount_limit_percent").notNull().default(10),
  /** End of the last day close. Money is always booked after it, see bookingTime(). */
  booksClosedAt: ts("books_closed_at"),
  /** Empty for a shop that never used the setup screen. */
  shopType: text("shop_type", { enum: ["barbershop", "unisex", "ladies", "spa"] }),
  /** 0 is Sunday. Null: open every day. No bookings on this day. */
  weeklyOffDay: integer("weekly_off_day"),
  setupDoneAt: ts("setup_done_at"),
  /** Unguessable token printed in the reception/mirror QR. */
  qrToken: text("qr_token").notNull(),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("orgs_qr_token_uq").on(t.qrToken)]);

export const users = pgTable("users", {
  id: id(),
  orgId: orgId(),
  phone: text("phone").notNull(),
  name: text("name").notNull(),
  role: text("role", { enum: ["owner", "staff"] }).notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("users_phone_uq").on(t.phone)]);

export const otpCodes = pgTable("otp_codes", {
  id: id(),
  phone: text("phone").notNull(),
  codeHash: text("code_hash").notNull(),
  expiresAt: ts("expires_at").notNull(),
  attempts: integer("attempts").notNull().default(0),
  consumed: boolean("consumed").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [index("otp_phone_idx").on(t.phone)]);

export const stylists = pgTable("stylists", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  title: text("title").notNull().default(""),
  commissionType: text("commission_type", { enum: ["percent", "flat"] }).notNull().default("percent"),
  /** Percent for "percent", paise for "flat". */
  commissionValue: integer("commission_value").notNull().default(0),
  packagePercent: integer("package_percent").notNull().default(0),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [index("stylists_org_idx").on(t.orgId)]);

export const services = pgTable("services", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  gender: text("gender", { enum: ["women", "men", "unisex"] }).notNull().default("unisex"),
  pricePaise: integer("price_paise").notNull(),
  durationMin: integer("duration_min").notNull(),
  cycleDays: integer("cycle_days").notNull().default(0),
  commissionOverridePercent: integer("commission_override_percent"),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index("services_org_idx").on(t.orgId)]);

/** One list of clients that the owner brought in. It is saved as a whole or not at all, and can be undone for some days. */
export const importBatches = pgTable("import_batches", {
  id: id(),
  orgId: orgId(),
  source: text("source", { enum: ["paste", "csv", "vcf"] }).notNull(),
  fileName: text("file_name").notNull().default(""),
  rowCounts: jsonb("row_counts").$type<{ added: number; updated: number; same: number; bad: number }>().notNull(),
  status: text("status", { enum: ["done", "undone"] }).notNull().default("done"),
  createdBy: text("created_by").references(() => users.id),
  undoneAt: ts("undone_at"),
  undoneBy: text("undone_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("import_batches_org_idx").on(t.orgId, t.createdAt)]);

export const customers = pgTable("customers", {
  id: id(),
  orgId: orgId(),
  /** E.164, e.g. +919876543210. A client without a number has "none:<id>": see hasPhone(). */
  phone: text("phone").notNull(),
  name: text("name").notNull(),
  notes: text("notes").notNull().default(""),
  source: text("source", { enum: ["app", "import"] }).notNull().default("app"),
  importBatchId: text("import_batch_id").references(() => importBatches.id),
  /** From the owner's old list, "YYYY-MM-DD". Real visits are in `visits`. */
  lastVisitOn: text("last_visit_on"),
  lastServiceId: text("last_service_id").references(() => services.id),
  /** "MM-DD". The year is never stored. */
  birthdayMd: text("birthday_md"),
  /** Unguessable link to the page where an imported client says yes or no to messages. */
  preferenceToken: text("preference_token"),
  /** When somebody opened the notice for this client in WhatsApp. The app cannot know whether it was sent. */
  noticeOpenedAt: ts("notice_opened_at"),
  /** Only for clients without a phone: what makes their row unique, so that a second import adds nobody twice. */
  importKey: text("import_key"),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex("customers_org_phone_uq").on(t.orgId, t.phone),
  uniqueIndex("customers_preference_token_uq").on(t.preferenceToken),
  uniqueIndex("customers_org_import_key_uq").on(t.orgId, t.importKey),
]);

export const consentRecords = pgTable("consent_records", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").notNull().references(() => customers.id, { onDelete: "cascade" }),
  purpose: text("purpose", { enum: ["service_updates", "marketing"] }).notNull(),
  granted: boolean("granted").notNull(),
  noticeVersion: text("notice_version").notNull(),
  channel: text("channel", { enum: ["qr", "staff", "whatsapp"] }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("consent_customer_idx").on(t.orgId, t.customerId)]);

export const queueEntries = pgTable("queue_entries", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").notNull().references(() => customers.id),
  serviceId: text("service_id").notNull().references(() => services.id),
  preferredStylistId: text("preferred_stylist_id").references(() => stylists.id),
  stylistId: text("stylist_id").references(() => stylists.id),
  status: text("status", { enum: ["waiting", "in_chair", "done", "left"] }).notNull().default("waiting"),
  ticketNo: integer("ticket_no").notNull(),
  /** Unguessable token for the client's live ticket page. */
  publicToken: text("public_token").notNull(),
  joinedAt: ts("joined_at").notNull().defaultNow(),
  startedAt: ts("started_at"),
  doneAt: ts("done_at"),
}, (t) => [index("queue_org_status_idx").on(t.orgId, t.status), uniqueIndex("queue_token_uq").on(t.publicToken)]);

export const appointments = pgTable("appointments", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").notNull().references(() => customers.id),
  stylistId: text("stylist_id").notNull().references(() => stylists.id),
  serviceId: text("service_id").notNull().references(() => services.id),
  startAt: ts("start_at").notNull(),
  endAt: ts("end_at").notNull(),
  status: text("status", { enum: ["booked", "checked_in", "completed", "cancelled", "no_show"] }).notNull().default("booked"),
  source: text("source", { enum: ["qr", "link", "walkin", "phone"] }).notNull(),
  publicToken: text("public_token").notNull(),
  reminded24At: ts("reminded_24_at"),
  reminded2At: ts("reminded_2_at"),
  createdAt: createdAt(),
}, (t) => [index("appt_org_stylist_idx").on(t.orgId, t.stylistId, t.startAt), uniqueIndex("appt_token_uq").on(t.publicToken)]);

export const visits = pgTable("visits", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").notNull().references(() => customers.id),
  stylistId: text("stylist_id").notNull().references(() => stylists.id),
  appointmentId: text("appointment_id").references(() => appointments.id),
  queueEntryId: text("queue_entry_id").references(() => queueEntries.id),
  subtotal: integer("subtotal").notNull(),
  discount: integer("discount").notNull(),
  taxable: integer("taxable").notNull(),
  gst: integer("gst").notNull(),
  total: integer("total").notNull(),
  commission: integer("commission").notNull(),
  serviceMinutes: integer("service_minutes").notNull(),
  /** The biggest part. The real money is in `payments`; bills saved before that table have only this. */
  paymentMethod: text("payment_method", { enum: ["cash", "upi", "card", "wallet"] }).notNull(),
  billNo: integer("bill_no").notNull(),
  /** `awaiting_payment`: a UPI amount is not confirmed yet, so the bill is not revenue. */
  status: text("status", { enum: ["awaiting_payment", "paid", "void"] }).notNull().default("paid"),
  /** Empty on bills saved before this column: use `created_at`. */
  paidAt: ts("paid_at"),
  /** The part of `discount` that somebody typed at the counter. */
  manualDiscount: integer("manual_discount").notNull().default(0),
  /** Never part of `total`: no tax and no shop revenue. */
  tip: integer("tip").notNull().default(0),
  /** How the tip came. A cash tip goes straight to the barber and never enters the drawer. */
  tipMethod: text("tip_method", { enum: ["cash", "upi", "card"] }),
  tipStylistId: text("tip_stylist_id").references(() => stylists.id),
  createdBy: text("created_by").references(() => users.id),
  voidedAt: ts("voided_at"),
  voidedBy: text("voided_by").references(() => users.id),
  voidReason: text("void_reason").notNull().default(""),
  createdAt: createdAt(),
}, (t) => [
  index("visits_org_created_idx").on(t.orgId, t.createdAt),
  index("visits_customer_idx").on(t.orgId, t.customerId),
  index("visits_awaiting_idx").on(t.orgId).where(sql`status = 'awaiting_payment'`),
]);

export const visitLines = pgTable("visit_lines", {
  id: id(),
  orgId: orgId(),
  visitId: text("visit_id").notNull().references(() => visits.id, { onDelete: "cascade" }),
  serviceId: text("service_id").notNull().references(() => services.id),
  name: text("name").notNull(),
  listPrice: integer("list_price").notNull(),
  discount: integer("discount").notNull(),
  net: integer("net").notNull(),
  customerPackageId: text("customer_package_id"),
  /** Null: the barber of the bill. */
  stylistId: text("stylist_id").references(() => stylists.id),
  commission: integer("commission").notNull(),
}, (t) => [index("visit_lines_visit_idx").on(t.orgId, t.visitId)]);

export const packages = pgTable("packages", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  serviceId: text("service_id").notNull().references(() => services.id),
  sessions: integer("sessions").notNull(),
  pricePaise: integer("price_paise").notNull(),
  validityDays: integer("validity_days").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const membershipPlans = pgTable("membership_plans", {
  id: id(),
  orgId: orgId(),
  name: text("name").notNull(),
  pricePaise: integer("price_paise").notNull(),
  walletCreditPaise: integer("wallet_credit_paise").notNull(),
  discountPercent: integer("discount_percent").notNull(),
  validityDays: integer("validity_days").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const customerPackages = pgTable("customer_packages", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").notNull().references(() => customers.id),
  packageId: text("package_id").notNull().references(() => packages.id),
  sessionsLeft: integer("sessions_left").notNull(),
  expiresAt: ts("expires_at").notNull(),
  soldByStylistId: text("sold_by_stylist_id").references(() => stylists.id),
  pricePaise: integer("price_paise").notNull(),
  commission: integer("commission").notNull().default(0),
  paymentMethod: text("payment_method").notNull(),
  voidedAt: ts("voided_at"),
  voidedBy: text("voided_by").references(() => users.id),
  voidReason: text("void_reason").notNull().default(""),
  /** Sold before GlowDesk and brought in with a list. It is no sale of ours. */
  importBatchId: text("import_batch_id").references(() => importBatches.id),
  createdAt: createdAt(),
}, (t) => [index("cust_pkg_idx").on(t.orgId, t.customerId)]);

export const memberships = pgTable("memberships", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").notNull().references(() => customers.id),
  planId: text("plan_id").notNull().references(() => membershipPlans.id),
  walletBalancePaise: integer("wallet_balance_paise").notNull(),
  discountPercent: integer("discount_percent").notNull(),
  expiresAt: ts("expires_at").notNull(),
  soldByStylistId: text("sold_by_stylist_id").references(() => stylists.id),
  pricePaise: integer("price_paise").notNull(),
  commission: integer("commission").notNull().default(0),
  paymentMethod: text("payment_method").notNull(),
  voidedAt: ts("voided_at"),
  voidedBy: text("voided_by").references(() => users.id),
  voidReason: text("void_reason").notNull().default(""),
  createdAt: createdAt(),
}, (t) => [index("memberships_idx").on(t.orgId, t.customerId)]);

/**
 * Money in, one row per method. Rows are added, never edited: a mistake is marked with `voided_at`.
 * A row without `received_at` is UPI money that nobody has confirmed. It counts nowhere.
 * A negative amount is money given back to the client.
 */
export const payments = pgTable("payments", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").notNull().references(() => customers.id),
  kind: text("kind", { enum: ["bill", "plan_sale", "due"] }).notNull(),
  method: text("method", { enum: ["cash", "upi", "card", "wallet"] }).notNull(),
  amount: integer("amount").notNull(),
  visitId: text("visit_id").references(() => visits.id),
  /** The package that was sold, for `plan_sale`. */
  customerPackageId: text("customer_package_id").references(() => customerPackages.id),
  /** The membership that was sold, for `plan_sale`. For method `wallet`, the membership that paid. */
  membershipId: text("membership_id").references(() => memberships.id),
  upiRefLast4: text("upi_ref_last4").notNull().default(""),
  receivedBy: text("received_by").references(() => users.id),
  receivedAt: ts("received_at"),
  voidedAt: ts("voided_at"),
  createdAt: createdAt(),
}, (t) => [
  index("payments_org_received_idx").on(t.orgId, t.receivedAt),
  index("payments_visit_idx").on(t.orgId, t.visitId),
  index("payments_customer_idx").on(t.orgId, t.customerId),
]);

/** The udhaar book. The sum per client is what the client owes. Rows are only added. */
export const duesLedger = pgTable("dues_ledger", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").notNull().references(() => customers.id),
  visitId: text("visit_id").references(() => visits.id),
  paymentId: text("payment_id").references(() => payments.id),
  /** Plus: the client owes more. Minus: the client owes less. */
  amount: integer("amount").notNull(),
  reason: text("reason", { enum: ["opening", "bill", "payment", "write_off", "void"] }).notNull(),
  note: text("note").notNull().default(""),
  /** Only for `opening` dues from a list. */
  importBatchId: text("import_batch_id").references(() => importBatches.id),
  createdBy: text("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("dues_customer_idx").on(t.orgId, t.customerId)]);

/**
 * Money that leaves the shop: expenses, and advances, pay and tips for one barber.
 * Rows are only added. A mistake gets a second row with the opposite amount, linked by `reverses_id`.
 */
export const expenses = pgTable("expenses", {
  id: id(),
  orgId: orgId(),
  kind: text("kind", { enum: ["expense", "advance", "pay", "tip"] }).notNull(),
  /** Only for `expense`. */
  type: text("type", { enum: ["supplies", "tea", "rent", "repairs", "owner", "other"] }),
  amount: integer("amount").notNull(),
  method: text("method", { enum: ["cash", "upi", "card"] }).notNull(),
  note: text("note").notNull().default(""),
  stylistId: text("stylist_id").references(() => stylists.id),
  reversesId: text("reverses_id").references((): AnyPgColumn => expenses.id),
  createdBy: text("created_by").references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index("expenses_org_created_idx").on(t.orgId, t.createdAt), uniqueIndex("expenses_reverses_uq").on(t.reversesId)]);

/** One count of the drawer. It covers everything after `period_start`, up to and including `period_end`. */
export const dayCloses = pgTable("day_closes", {
  id: id(),
  orgId: orgId(),
  periodStart: ts("period_start").notNull(),
  periodEnd: ts("period_end").notNull(),
  openingFloat: integer("opening_float").notNull(),
  expectedCash: integer("expected_cash").notNull(),
  countedCash: integer("counted_cash").notNull(),
  /** Counted minus expected. Below zero: cash is missing. */
  difference: integer("difference").notNull(),
  /** Stays in the drawer. It is the opening float of the next close. */
  leftInDrawer: integer("left_in_drawer").notNull(),
  totals: jsonb("totals").$type<DayTotals>().notNull(),
  note: text("note").notNull().default(""),
  closedBy: text("closed_by").references(() => users.id),
  /** Set: this close no longer counts. The next one covers its period again. */
  reopenedAt: ts("reopened_at"),
  reopenedBy: text("reopened_by").references(() => users.id),
  reopenReason: text("reopen_reason").notNull().default(""),
  createdAt: createdAt(),
}, (t) => [index("day_closes_org_end_idx").on(t.orgId, t.periodEnd)]);

/** What a money action answered, by the key its screen made. A second tap or a retry gets the same answer and saves nothing. */
export const savedActions = pgTable("saved_actions", {
  orgId: orgId(),
  key: text("key").notNull(),
  result: jsonb("result").notNull(),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.orgId, t.key] })]);

/** Simulated messaging: every WhatsApp/SMS the app would send lands here. */
export const outbox = pgTable("outbox", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").references(() => customers.id),
  channel: text("channel", { enum: ["whatsapp", "sms"] }).notNull(),
  purpose: text("purpose", { enum: ["utility", "marketing", "otp"] }).notNull(),
  template: text("template").notNull(),
  toPhone: text("to_phone").notNull(),
  body: text("body").notNull(),
  status: text("status", { enum: ["simulated", "blocked"] }).notNull().default("simulated"),
  createdAt: createdAt(),
}, (t) => [index("outbox_org_idx").on(t.orgId, t.createdAt)]);

export const rebookNudges = pgTable("rebook_nudges", {
  id: id(),
  orgId: orgId(),
  customerId: text("customer_id").notNull().references(() => customers.id),
  serviceId: text("service_id").notNull().references(() => services.id),
  lastVisitId: text("last_visit_id").notNull().references(() => visits.id),
  kind: text("kind", { enum: ["first", "follow_up"] }).notNull(),
  dueAt: ts("due_at").notNull(),
  sentAt: ts("sent_at").notNull(),
  outboxId: text("outbox_id").references(() => outbox.id),
  bookedVisitId: text("booked_visit_id").references(() => visits.id),
  recoveredPaise: integer("recovered_paise").notNull().default(0),
}, (t) => [index("nudges_org_idx").on(t.orgId, t.customerId)]);

export const reviews = pgTable("reviews", {
  id: id(),
  orgId: orgId(),
  visitId: text("visit_id").notNull().references(() => visits.id),
  customerId: text("customer_id").notNull().references(() => customers.id),
  token: text("token").notNull(),
  rating: integer("rating"),
  comment: text("comment").notNull().default(""),
  /** Only on old rows. Every rating now gets the same Google link. */
  route: text("route", { enum: ["google", "private"] }),
  requestedAt: ts("requested_at").notNull().defaultNow(),
  answeredAt: ts("answered_at"),
}, (t) => [uniqueIndex("reviews_token_uq").on(t.token), index("reviews_org_idx").on(t.orgId)]);
