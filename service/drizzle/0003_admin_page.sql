CREATE TABLE "admin_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigint GENERATED ALWAYS AS IDENTITY (sequence name "admin_log_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"admin_id" text NOT NULL,
	"admin_email" text,
	"action" text NOT NULL,
	"object" text NOT NULL,
	"fields" text[] DEFAULT '{}' NOT NULL,
	"result" text NOT NULL,
	"request_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "channel_status" (
	"channel" text PRIMARY KEY NOT NULL,
	"seen_at" timestamp with time zone,
	"variables" boolean,
	"missing" text,
	"unreadable" boolean,
	"settings_at" timestamp with time zone NOT NULL,
	"last_success_at" timestamp with time zone,
	"last_failure_at" timestamp with time zone,
	"failure_code" text,
	"failing_since" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "daily_counts" (
	"day" date NOT NULL,
	"app" text NOT NULL,
	"type" text NOT NULL,
	"channel" text NOT NULL,
	"outcome" text NOT NULL,
	"number" integer NOT NULL,
	CONSTRAINT "daily_counts_day_app_type_channel_outcome_pk" PRIMARY KEY("day","app","type","channel","outcome")
);
--> statement-breakpoint
CREATE TABLE "mail_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"host" text,
	"port" integer,
	"login_user" text,
	"from_address" text,
	"password_sealed" text,
	"key_mark" text,
	"changed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mail_settings_one_row" CHECK ("mail_settings"."id" = 1),
	CONSTRAINT "mail_settings_all_or_none" CHECK (num_nulls("mail_settings"."host", "mail_settings"."port", "mail_settings"."login_user", "mail_settings"."from_address", "mail_settings"."password_sealed", "mail_settings"."key_mark") in (0, 6))
);
--> statement-breakpoint
CREATE TABLE "push_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"token_sealed" text,
	"key_mark" text,
	"changed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "push_settings_one_row" CHECK ("push_settings"."id" = 1),
	CONSTRAINT "push_settings_token_and_mark" CHECK (("push_settings"."token_sealed" is null) = ("push_settings"."key_mark" is null))
);
--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD COLUMN "type" text;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD COLUMN "recipients" integer;--> statement-breakpoint
CREATE INDEX "admin_log_admin" ON "admin_log" USING btree ("admin_id","at");