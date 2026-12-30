CREATE TABLE "members" (
	"customer_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"email" text,
	"seen_at" timestamp with time zone,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "members_customer_id_user_id_pk" PRIMARY KEY("customer_id","user_id")
);
--> statement-breakpoint
-- Edited: until now only the owner could do anything, so the rows of before are the team's. New ones have to say it themselves, so the default goes again.
ALTER TABLE "admin_log" ADD COLUMN "by_team" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "admin_log" ALTER COLUMN "by_team" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "members" ADD CONSTRAINT "members_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "members_user" ON "members" USING btree ("user_id");