CREATE SEQUENCE "public"."notification_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "apps" (
	"app" text PRIMARY KEY NOT NULL,
	"default_locale" text DEFAULT 'en' NOT NULL,
	"public_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_types" (
	"app" text NOT NULL,
	"type" text NOT NULL,
	"params_schema" jsonb NOT NULL,
	"templates" jsonb NOT NULL,
	"channels" jsonb NOT NULL,
	"push_params" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"once" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_types_app_type_pk" PRIMARY KEY("app","type")
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "idempotency_keys_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"app" text NOT NULL,
	"key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint DEFAULT nextval('notification_seq') NOT NULL,
	"event_id" uuid NOT NULL,
	"event_seq" bigint NOT NULL,
	"app" text NOT NULL,
	"tenant" text DEFAULT '' NOT NULL,
	"recipient" text NOT NULL,
	"type" text NOT NULL,
	"href" text NOT NULL,
	"params" jsonb NOT NULL,
	"collapse_key" text,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_keys_app_key" ON "idempotency_keys" USING btree ("app","key");--> statement-breakpoint
CREATE INDEX "idempotency_keys_created_at" ON "idempotency_keys" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_event_recipient" ON "notifications" USING btree ("event_id","recipient");--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_collapse" ON "notifications" USING btree ("app","tenant","recipient","collapse_key") WHERE "notifications"."collapse_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_seq" ON "notifications" USING btree ("seq");--> statement-breakpoint
CREATE INDEX "notifications_list" ON "notifications" USING btree ("app","tenant","recipient","seq");--> statement-breakpoint
CREATE INDEX "notifications_unread" ON "notifications" USING btree ("app","tenant","recipient") WHERE "notifications"."read_at" is null;--> statement-breakpoint
CREATE INDEX "notifications_recipient" ON "notifications" USING btree ("app","recipient");