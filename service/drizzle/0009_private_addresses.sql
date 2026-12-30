-- Edited: the default is for the accounts of before and for 0.6.0, should someone go back to it. Only the owner adds accounts in both, so they stay allowed to be private until the owner saves them again, which looks at the address they have then.
ALTER TABLE "accounts" ADD COLUMN "private_allowed" boolean DEFAULT true NOT NULL;
