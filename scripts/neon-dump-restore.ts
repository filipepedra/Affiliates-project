#!/usr/bin/env tsx

import { execSync } from "child_process";
import { config } from "dotenv";
import { resolve } from "path";
import { existsSync, unlinkSync } from "fs";

// Load environment variables
config({ path: resolve(process.cwd(), ".env") });

function createDumpFromNeon() {
  console.log("📥 Creating dump from Neon database...");

  const prodUrl = process.env.PROD_DATABASE_URL;
  if (!prodUrl) {
    throw new Error("PROD_DATABASE_URL not found in environment variables");
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const dumpFile = `neon-dump-${timestamp}.sql`;

  try {
    const pgDumpCommand = [
      "pg_dump",
      `--dbname="${prodUrl}"`,
      "--verbose",
      "--clean",
      "--no-owner",
      "--no-privileges",
      "--schema=public",
      `--file="${dumpFile}"`,
    ].join(" ");

    console.log("🔧 Running pg_dump command...");
    execSync(pgDumpCommand, {
      stdio: "inherit",
      env: {
        ...process.env,
      },
    });

    console.log(`✅ Dump created successfully: ${dumpFile}`);
    return dumpFile;
  } catch (error) {
    console.error("❌ Error creating dump from Neon:", error);
    throw error;
  }
}

function restoreToLocalDatabase(dumpFile: string) {
  console.log("📤 Restoring dump to local database...");

  const localUrl = process.env.DATABASE_URL;
  if (!localUrl) {
    throw new Error("DATABASE_URL not found in environment variables");
  }

  try {
    // Restore using psql
    const psqlCommand = [
      "psql",
      `--dbname="${localUrl}"`,
      "--verbose",
      `--file="${dumpFile}"`,
    ].join(" ");

    console.log("🔧 Running psql restore command...");
    execSync(psqlCommand, {
      stdio: "inherit",
      env: {
        ...process.env,
      },
    });

    console.log("✅ Database restored successfully");
  } catch (error) {
    console.error("❌ Error restoring to local database:", error);
    throw error;
  }
}

function cleanupDumpFile(dumpFile: string) {
  try {
    if (existsSync(dumpFile)) {
      unlinkSync(dumpFile);
      console.log(`🗑️  Cleaned up dump file: ${dumpFile}`);
    }
  } catch (error) {
    console.warn(`⚠️  Could not clean up dump file ${dumpFile}:`, error);
  }
}

async function main() {
  console.log("🚀 Starting Neon to Local Database Migration...\n");

  // Check if required environment variables are set
  if (!process.env.PROD_DATABASE_URL) {
    console.error("❌ PROD_DATABASE_URL not found in .env");
    console.log("Please add your Neon database URL to .env");
    process.exit(1);
  }

  if (!process.env.DATABASE_URL) {
    console.error("❌ DATABASE_URL not found in .env");
    console.log("Please run npm run db:setup first");
    process.exit(1);
  }

  let dumpFile: string | null = null;

  try {
    // Step 1: Create dump from Neon
    dumpFile = createDumpFromNeon();

    // Step 2: Restore to local database
    restoreToLocalDatabase(dumpFile);

    console.log("\n🎉 Migration completed successfully!");
    console.log("\n📊 Your local database now contains all data from Neon");
    console.log("\n💡 Next steps:");
    console.log("1. Start your development server: npm run dev");
    console.log("2. Check database status: npm run db:status");
    console.log("3. Open Prisma Studio: npm run db:studio");
  } catch (error) {
    console.error("\n❌ Migration failed:", error);
    process.exit(1);
  } finally {
    // Clean up dump file
    if (dumpFile) {
      cleanupDumpFile(dumpFile);
    }
  }
}

// Handle command line arguments
const args = process.argv.slice(2);
const command = args[0];

if (command === "--help" || command === "-h") {
  console.log(`
🔄 Neon to Local Database Migration Tool

This tool creates a complete dump from your Neon database and restores it to your local PostgreSQL database.

Usage:
  npx tsx scripts/neon-dump-restore.ts [options]

Options:
  --help, -h    Show this help message

Environment Variables Required:
  PROD_DATABASE_URL    Your Neon production database URL
  DATABASE_URL         Your local database URL

Prerequisites:
  1. PostgreSQL client tools installed (pg_dump, psql)
  2. Local PostgreSQL database set up
  3. Network access to Neon database

Example:
  npx tsx scripts/neon-dump-restore.ts

Notes:
  - This will completely replace your local database content
  - The dump file is automatically cleaned up after restoration
  - SSL is automatically configured for Neon connections
  `);
  process.exit(0);
}

main().catch(error => {
  console.error("❌ Fatal error:", error);
  process.exit(1);
});
