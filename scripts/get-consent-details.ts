#!/usr/bin/env tsx

import "./load-env";
import { getConsentDetails } from "@/open-finance/api";
import { logOpenFinanceError } from "@/open-finance/helper";

const usage = () => {
  console.error("❌ Usage: npm run get-consent-details -- <consentId>");
  console.error("Example: npm run get-consent-details -- DP5oZbEKFJWftWu9zgIpxJgKpAq6FszG3YIUe5we9tw");
};

async function main() {
  const consentId = process.argv[2];

  if (!consentId) {
    usage();
    process.exit(1);
  }

  try {
    console.log("🔄 Consultando consentimento no Open Finance API");
    const consent = await getConsentDetails(consentId);
    console.log(`✅ Consentimento encontrado (status=${consent.status}):`);
    console.log(JSON.stringify(consent, null, 2));
  } catch (error) {
    logOpenFinanceError("getConsentDetails script", error);
    process.exit(1);
  }
}

main();
