-- AlterTable (idempotent: only adds column if it doesn't exist)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_schema = 'public' 
        AND table_name = 'User' 
        AND column_name = 'monthStartDay'
    ) THEN
        ALTER TABLE "User" ADD COLUMN "monthStartDay" INTEGER NOT NULL DEFAULT 1;
    END IF;
END $$;

