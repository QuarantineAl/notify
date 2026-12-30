CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"paused_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "admin_log" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "admin_log" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "apps" ADD COLUMN "customer_id" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "apps" ADD COLUMN "publisher_id" text NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "customers_name" ON "customers" USING btree (lower("name"));--> statement-breakpoint
ALTER TABLE "admin_log" ADD CONSTRAINT "admin_log_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apps" ADD CONSTRAINT "apps_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_counts" ADD CONSTRAINT "daily_counts_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "digests" ADD CONSTRAINT "digests_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_addresses" ADD CONSTRAINT "email_addresses_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_types" ADD CONSTRAINT "event_types_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preferences" ADD CONSTRAINT "preferences_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_log_customer" ON "admin_log" USING btree ("customer_id","seq");--> statement-breakpoint
CREATE UNIQUE INDEX "apps_publisher" ON "apps" USING btree ("publisher_id");--> statement-breakpoint
CREATE UNIQUE INDEX "apps_customer_app" ON "apps" USING btree ("customer_id","app");--> statement-breakpoint
CREATE INDEX "daily_counts_app" ON "daily_counts" USING btree ("app","day");