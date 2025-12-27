-- Add CLIENT as a new enum value. Follow-up migration will update defaults and remove MANUAL.
ALTER TYPE "SyncTrigger" ADD VALUE IF NOT EXISTS 'CLIENT';
