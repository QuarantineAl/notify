CREATE TABLE "bell_status" (
	"app" text PRIMARY KEY NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_failure_at" timestamp with time zone,
	"failure_code" text,
	"failing_since" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "worker_status" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "worker_status_one_row" CHECK ("worker_status"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "channel_status" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mail_settings" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "push_settings" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "channel_status" CASCADE;--> statement-breakpoint
DROP TABLE "mail_settings" CASCADE;--> statement-breakpoint
DROP TABLE "push_settings" CASCADE;--> statement-breakpoint
DROP INDEX "deliveries_sent";--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "bell_status" ADD CONSTRAINT "bell_status_app_apps_app_fk" FOREIGN KEY ("app") REFERENCES "public"."apps"("app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deliveries_account" ON "deliveries" USING btree ("account_id") WHERE "deliveries"."account_id" is not null;--> statement-breakpoint
CREATE INDEX "deliveries_sent" ON "deliveries" USING btree ("account_id","id") WHERE "deliveries"."status" = 'sent';