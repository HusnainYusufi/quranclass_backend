-- Class credit returned when a payment dispute is resolved with credit.
ALTER TYPE "CreditEntryKind" ADD VALUE IF NOT EXISTS 'DISPUTE';
