-- Edited: until now only the owner added accounts, so the rows of before may be at a private address. New ones have to say it themselves, so the default goes again.
ALTER TABLE "accounts" ADD COLUMN "private_allowed" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ALTER COLUMN "private_allowed" DROP DEFAULT;