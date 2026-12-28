CREATE TABLE "import_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"source" text NOT NULL,
	"file_name" text DEFAULT '' NOT NULL,
	"row_counts" jsonb NOT NULL,
	"status" text DEFAULT 'done' NOT NULL,
	"created_by" text,
	"undone_at" timestamp with time zone,
	"undone_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "customer_packages" ADD COLUMN "import_batch_id" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "source" text DEFAULT 'app' NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "import_batch_id" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "last_visit_on" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "last_service_id" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "birthday_md" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "preference_token" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "notice_opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "import_key" text;--> statement-breakpoint
ALTER TABLE "dues_ledger" ADD COLUMN "import_batch_id" text;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "shop_type" text;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "weekly_off_day" integer;--> statement-breakpoint
ALTER TABLE "orgs" ADD COLUMN "setup_done_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_org_id_orgs_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."orgs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_batches" ADD CONSTRAINT "import_batches_undone_by_users_id_fk" FOREIGN KEY ("undone_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_batches_org_idx" ON "import_batches" USING btree ("org_id","created_at");--> statement-breakpoint
ALTER TABLE "customer_packages" ADD CONSTRAINT "customer_packages_import_batch_id_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."import_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_import_batch_id_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."import_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_last_service_id_services_id_fk" FOREIGN KEY ("last_service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dues_ledger" ADD CONSTRAINT "dues_ledger_import_batch_id_import_batches_id_fk" FOREIGN KEY ("import_batch_id") REFERENCES "public"."import_batches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_preference_token_uq" ON "customers" USING btree ("preference_token");--> statement-breakpoint
CREATE UNIQUE INDEX "customers_org_import_key_uq" ON "customers" USING btree ("org_id","import_key");