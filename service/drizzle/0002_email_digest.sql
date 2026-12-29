CREATE TABLE "digests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"app" text NOT NULL,
	"tenant" text DEFAULT '' NOT NULL,
	"recipient" text NOT NULL,
	"after_seq" bigint NOT NULL,
	"upto_seq" bigint NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_addresses" (
	"app" text NOT NULL,
	"tenant" text DEFAULT '' NOT NULL,
	"recipient" text NOT NULL,
	"email" text NOT NULL,
	"locale" text,
	"digest_at" timestamp with time zone,
	"digest_seq" bigint NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_addresses_app_tenant_recipient_pk" PRIMARY KEY("app","tenant","recipient")
);
--> statement-breakpoint
CREATE TABLE "preferences" (
	"app" text NOT NULL,
	"tenant" text DEFAULT '' NOT NULL,
	"recipient" text NOT NULL,
	"type" text DEFAULT '' NOT NULL,
	"channel" text NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "preferences_app_tenant_recipient_type_channel_pk" PRIMARY KEY("app","tenant","recipient","type","channel")
);
--> statement-breakpoint
ALTER TABLE "apps" ADD COLUMN "email" jsonb;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "digest" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "unread_since" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "digests_created_at" ON "digests" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "digests_recipient" ON "digests" USING btree ("app","recipient");--> statement-breakpoint
CREATE INDEX "notifications_digest" ON "notifications" USING btree ("app","tenant","recipient","seq") WHERE "notifications"."digest" and "notifications"."read_at" is null;