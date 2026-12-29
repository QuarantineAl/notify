CREATE TABLE "deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" uuid NOT NULL,
	"notification_id" uuid,
	"app" text NOT NULL,
	"recipient" text NOT NULL,
	"channel" text NOT NULL,
	"token" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"error" text,
	"provider_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"app" text NOT NULL,
	"id" uuid NOT NULL,
	"recipient" text NOT NULL,
	"token" text NOT NULL,
	"platform" text NOT NULL,
	"locale" text,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_app_id_pk" PRIMARY KEY("app","id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "deliveries_event_token" ON "deliveries" USING btree ("event_id","channel","token");--> statement-breakpoint
CREATE INDEX "deliveries_sent" ON "deliveries" USING btree ("id") WHERE "deliveries"."status" = 'sent';--> statement-breakpoint
CREATE INDEX "deliveries_created_at" ON "deliveries" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "deliveries_recipient" ON "deliveries" USING btree ("app","recipient");--> statement-breakpoint
CREATE UNIQUE INDEX "devices_token" ON "devices" USING btree ("app","token");--> statement-breakpoint
CREATE INDEX "devices_recipient" ON "devices" USING btree ("app","recipient");