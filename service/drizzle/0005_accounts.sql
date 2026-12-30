CREATE TABLE "account_status" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"settings_at" timestamp (3) with time zone NOT NULL,
	"unreadable_of" timestamp (3) with time zone,
	"last_success_at" timestamp with time zone,
	"last_failure_at" timestamp with time zone,
	"failure_code" text,
	"failing_since" timestamp with time zone,
	"rest_until" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"provider" text NOT NULL,
	"name" text NOT NULL,
	"settings" jsonb NOT NULL,
	"secret_sealed" text NOT NULL,
	"key_mark" text NOT NULL,
	"changed_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_customer_channel_id" UNIQUE("customer_id","channel","id"),
	CONSTRAINT "accounts_provider" CHECK (("accounts"."channel", "accounts"."provider") in (('email', 'smtp'), ('push', 'expo')))
);
--> statement-breakpoint
CREATE TABLE "app_accounts" (
	"app" text NOT NULL,
	"customer_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"account_id" uuid NOT NULL,
	CONSTRAINT "app_accounts_app_channel_pk" PRIMARY KEY("app","channel")
);
--> statement-breakpoint
ALTER TABLE "account_status" ADD CONSTRAINT "account_status_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_accounts" ADD CONSTRAINT "app_accounts_app" FOREIGN KEY ("customer_id","app") REFERENCES "public"."apps"("customer_id","app") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_accounts" ADD CONSTRAINT "app_accounts_account" FOREIGN KEY ("customer_id","channel","account_id") REFERENCES "public"."accounts"("customer_id","channel","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_name" ON "accounts" USING btree ("customer_id",lower("name"));--> statement-breakpoint
CREATE INDEX "app_accounts_account_id" ON "app_accounts" USING btree ("account_id");