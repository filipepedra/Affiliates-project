/**
 * scripts/seed-review-user-demo-data.ts
 *
 * Populates the App Store / Google Play reviewer account
 * (`reviewuseteller@gmail.com`) with deterministic synthetic data so reviewers
 * can exercise Home, /financas, /cartoes, /gerenciar-conta and related flows
 * without connecting real Open Finance institutions.
 *
 * Scope: data is namespaced under stable `review-demo-*` identifiers and the
 * script fails closed if the target user does not match the hardcoded email +
 * CPF. It never touches any other user.
 *
 * Usage:
 *   tsx scripts/seed-review-user-demo-data.ts                   # dry run
 *   tsx scripts/seed-review-user-demo-data.ts --apply           # write
 *
 * Re-running with `--apply` first deletes the existing `review-demo-*` slice
 * for the reviewer user, then re-creates it deterministically. Other users
 * are NEVER touched.
 */

import "./load-env";
import { prisma } from "@/lib/prisma";
import { syncNewUnifiedTransactionsForUser } from "@/lib/sync-new-unified-transactions";
import {
  ConsentStatus,
  CreditCardTransactionCreditDebitType,
  CreditCardTransactionPaymentType,
  CreditCardTransactionTransactionType,
  ResourceStatus,
  ResourceType,
  TransactionCreditDebitType,
  TransactionPersonType,
} from "@prisma/client";

const REVIEWER_EMAIL = "reviewuseteller@gmail.com";
const REVIEWER_EXPECTED_CPF = "45092868058";
const SEED_PREFIX = "review-demo-";
const MONTHLY_INCOME_AMOUNT = 20_000;
const MONTHS_OF_HISTORY = 6;

type SeedBank = {
  key: "santander" | "nubank";
  organizationName: string;
  organizationLogo: string;
  brandName: string;
  cnpj: string;
  consentId: string;
  consentIdUrn: string;
  accountNumber: string;
  branchCode: string;
  compeCode: string;
  creditCardName: string;
  creditCardNetwork: string;
  creditCardLimit: number;
};

const BANKS: SeedBank[] = [
  {
    key: "santander",
    organizationName: "Banco Santander Pessoa Física",
    organizationLogo:
      "https://cms.santander.com.br/sites/WPS/imagem/santander_chama/23-10-31_194829_P_santander_chama.svg",
    brandName: "Santander",
    cnpj: "90400888000142",
    consentId: `${SEED_PREFIX}santander-consent`,
    consentIdUrn: `urn:bancosantander:${SEED_PREFIX}santander-consent`,
    accountNumber: "01234567",
    branchCode: "0001",
    compeCode: "033",
    creditCardName: "Santander SX",
    creditCardNetwork: "MASTERCARD",
    creditCardLimit: 8_500,
  },
  {
    key: "nubank",
    organizationName: "Nubank",
    organizationLogo: "https://nuapp.nubank.com.br/open-banking/logo.svg",
    brandName: "Nubank",
    cnpj: "18236120000158",
    consentId: `${SEED_PREFIX}nubank-consent`,
    consentIdUrn: `urn:nubank:${SEED_PREFIX}nubank-consent`,
    accountNumber: "76543210",
    branchCode: "0001",
    compeCode: "260",
    creditCardName: "Nubank Roxinho",
    creditCardNetwork: "MASTERCARD",
    creditCardLimit: 12_000,
  },
];

type CreditCardTransactionTemplate = {
  name: string;
  mcc: number;
  amount: number;
  dayOfMonth: number; // 1..28 to stay portable across months
};

// Realistic mix of categories spread across the two cards.
const SANTANDER_TX_TEMPLATES: CreditCardTransactionTemplate[] = [
  { name: "MERCADO PAO DE ACUCAR", mcc: 5411, amount: 412.75, dayOfMonth: 3 },
  { name: "IFOOD*RESTAURANTE", mcc: 5812, amount: 68.9, dayOfMonth: 5 },
  { name: "POSTO SHELL VILA OLIMPIA", mcc: 5541, amount: 230.0, dayOfMonth: 8 },
  { name: "UBER *TRIP", mcc: 4121, amount: 27.45, dayOfMonth: 12 },
  { name: "NETFLIX.COM", mcc: 4899, amount: 55.9, dayOfMonth: 15 },
  { name: "FARMACIA SAO PAULO", mcc: 5912, amount: 132.4, dayOfMonth: 18 },
  { name: "AMAZON BR MARKETPLACE", mcc: 5942, amount: 189.9, dayOfMonth: 22 },
  {
    name: "RESTAURANTE OUTBACK MORUMBI",
    mcc: 5812,
    amount: 248.7,
    dayOfMonth: 26,
  },
];

const NUBANK_TX_TEMPLATES: CreditCardTransactionTemplate[] = [
  { name: "PADARIA SAO DOMINGOS", mcc: 5462, amount: 38.2, dayOfMonth: 2 },
  { name: "SPOTIFYBR", mcc: 5815, amount: 21.9, dayOfMonth: 6 },
  { name: "MERCADO LIVRE BRASIL", mcc: 5399, amount: 142.0, dayOfMonth: 9 },
  { name: "SMART FIT ACADEMIA", mcc: 7997, amount: 109.9, dayOfMonth: 10 },
  { name: "POSTO IPIRANGA SP", mcc: 5541, amount: 198.4, dayOfMonth: 14 },
  { name: "STARBUCKS PAULISTA", mcc: 5814, amount: 32.5, dayOfMonth: 16 },
  { name: "UBER *EATS", mcc: 5812, amount: 79.6, dayOfMonth: 20 },
  { name: "C&A LOJAS BRASIL", mcc: 5651, amount: 314.7, dayOfMonth: 23 },
  { name: "DROGASIL", mcc: 5912, amount: 87.2, dayOfMonth: 27 },
];

type Plan = {
  consentsCreated: number;
  resourcesCreated: number;
  accountsCreated: number;
  userAccountAccessesCreated: number;
  creditCardsCreated: number;
  creditCardLimitsCreated: number;
  creditCardBillsCreated: number;
  creditCardTransactionsCreated: number;
  incomeTransactionsCreated: number;
};

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

function addMonths(base: Date, months: number): Date {
  return new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + months, 1)
  );
}

function clampDay(year: number, monthIndex: number, day: number): number {
  const last = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  return Math.min(day, last);
}

function utcDate(year: number, monthIndex: number, day: number): Date {
  return new Date(Date.UTC(year, monthIndex, clampDay(year, monthIndex, day)));
}

function billPeriod(monthAnchor: Date): {
  monthIndex: number;
  year: number;
  dueDate: Date;
  billPostDate: Date;
} {
  const year = monthAnchor.getUTCFullYear();
  const monthIndex = monthAnchor.getUTCMonth();
  const dueDate = utcDate(year, monthIndex + 1, 10);
  const billPostDate = utcDate(year, monthIndex, 28);
  return { year, monthIndex, dueDate, billPostDate };
}

async function loadReviewerUser() {
  const user = await prisma.user.findUnique({
    where: { email: REVIEWER_EMAIL },
  });
  if (!user) {
    throw new Error(
      `Reviewer user not found by email=${REVIEWER_EMAIL}. ` +
        `Sign in once with the reviewer Google account in production and complete /welcome before re-running this script.`
    );
  }
  if (user.cpf !== REVIEWER_EXPECTED_CPF) {
    throw new Error(
      `Reviewer user CPF mismatch. expected=${REVIEWER_EXPECTED_CPF} actual=${user.cpf}. Refusing to seed.`
    );
  }
  if (!user.clerkId || !user.clerkId.startsWith("user_")) {
    throw new Error(
      `Reviewer user clerkId looks invalid (${user.clerkId}). Refusing to seed.`
    );
  }
  return user;
}

async function deleteExistingSeed(userId: string): Promise<void> {
  // Strict scope: every delete is filtered by userId AND by review-demo-*
  // identifiers. Nothing global is ever touched.
  await prisma.$transaction(async tx => {
    await tx.unifiedTransactions.deleteMany({
      where: {
        userId,
        OR: [
          { transactionId: { startsWith: SEED_PREFIX } },
          { accountId: { startsWith: SEED_PREFIX } },
        ],
      },
    });

    await tx.creditCardTransaction.deleteMany({
      where: {
        userId,
        creditCardAccountId: { startsWith: SEED_PREFIX },
      },
    });

    await tx.creditCardBill.deleteMany({
      where: {
        creditCard: {
          userId,
          creditCardAccountId: { startsWith: SEED_PREFIX },
        },
      },
    });

    await tx.creditCardLimits.deleteMany({
      where: {
        creditCard: {
          userId,
          creditCardAccountId: { startsWith: SEED_PREFIX },
        },
      },
    });

    await tx.creditCard.deleteMany({
      where: {
        userId,
        creditCardAccountId: { startsWith: SEED_PREFIX },
      },
    });

    await tx.transaction.deleteMany({
      where: {
        accountId: { startsWith: SEED_PREFIX },
        transactionId: { startsWith: SEED_PREFIX },
      },
    });

    await tx.userAccountAccess.deleteMany({
      where: {
        userId,
        accountId: { startsWith: SEED_PREFIX },
      },
    });

    await tx.account.deleteMany({
      where: { accountId: { startsWith: SEED_PREFIX } },
    });

    await tx.resource.deleteMany({
      where: { consent: { userId, consentId: { startsWith: SEED_PREFIX } } },
    });

    await tx.consent.deleteMany({
      where: { userId, consentId: { startsWith: SEED_PREFIX } },
    });
  });
}

async function seedBank(
  userId: string,
  bank: SeedBank,
  cardTemplates: CreditCardTransactionTemplate[],
  baseDate: Date,
  includeIncome: boolean,
  plan: Plan
): Promise<void> {
  const now = new Date();
  const accountId = `${SEED_PREFIX}${bank.key}-account`;
  const creditCardAccountId = `${SEED_PREFIX}${bank.key}-card`;

  await prisma.consent.create({
    data: {
      consentId: bank.consentId,
      consentIdUrn: bank.consentIdUrn,
      status: ConsentStatus.AUTHORISED,
      statusUpdateDateTime: now,
      userId,
      permissions: [
        "ACCOUNTS_READ",
        "ACCOUNTS_BALANCES_READ",
        "RESOURCES_READ",
        "CREDIT_CARDS_ACCOUNTS_READ",
        "CREDIT_CARDS_ACCOUNTS_BILLS_READ",
        "CREDIT_CARDS_ACCOUNTS_LIMITS_READ",
        "CREDIT_CARDS_ACCOUNTS_TRANSACTIONS_READ",
      ],
      organizationName: bank.organizationName,
      organizationLogo: bank.organizationLogo,
      brandId: bank.brandName,
      clientId: `${SEED_PREFIX}${bank.key}-client`,
      consentTerm: 12,
      consentTermUnit: "MONTHS",
      expirationDateTime: addMonths(now, 12),
    },
  });
  plan.consentsCreated++;

  await prisma.resource.createMany({
    data: [
      {
        resourceId: `${SEED_PREFIX}${bank.key}-resource-account`,
        type: ResourceType.ACCOUNT,
        status: ResourceStatus.AVAILABLE,
        consentId: bank.consentId,
      },
      {
        resourceId: `${SEED_PREFIX}${bank.key}-resource-card`,
        type: ResourceType.CREDIT_CARD_ACCOUNT,
        status: ResourceStatus.AVAILABLE,
        consentId: bank.consentId,
      },
    ],
  });
  plan.resourcesCreated += 2;

  await prisma.account.create({
    data: {
      accountId,
      brandName: bank.brandName,
      companyCnpj: bank.cnpj,
      type: "CONTA_DEPOSITO_A_VISTA",
      compeCode: bank.compeCode,
      number: bank.accountNumber,
      checkDigit: "0",
      branchCode: bank.branchCode,
      subtype: "INDIVIDUAL",
      availableAmount: 25_000,
      blockedAmount: 0,
      automaticallyInvestedAmount: 0,
      balanceUpdateDateTime: now,
      detailsSyncedAt: now,
      lastTransactionSync: now,
      lastTransactionUpdate: now,
    },
  });
  plan.accountsCreated++;

  await prisma.userAccountAccess.create({
    data: {
      userId,
      accountId,
      consentId: bank.consentId,
    },
  });
  plan.userAccountAccessesCreated++;

  const creditCard = await prisma.creditCard.create({
    data: {
      creditCardAccountId,
      brandName: bank.brandName,
      companyCnpj: bank.cnpj,
      name: bank.creditCardName,
      productType: "PLATINUM",
      creditCardNetwork: bank.creditCardNetwork,
      detailsSyncedAt: now,
      lastTransactionSync: now,
      lastTransactionUpdate: now,
      userId,
      consentId: bank.consentId,
    },
  });
  plan.creditCardsCreated++;

  await prisma.creditCardLimits.create({
    data: {
      identificationNumber: `${SEED_PREFIX}${bank.key}-limit`,
      creditLineLimitType: "LIMITE_CREDITO_TOTAL",
      consolidationType: "CONSOLIDADO",
      lineName: "LIMITE_CREDITO_PRINCIPAL",
      isLimitFlexible: true,
      limitAmount: bank.creditCardLimit,
      usedAmount: 0,
      availableAmount: bank.creditCardLimit,
      creditCardAccountId,
      creditCardId: creditCard.id,
    },
  });
  plan.creditCardLimitsCreated++;

  // Build six bills + transactions per month.
  const todayAnchor = utcDate(
    baseDate.getUTCFullYear(),
    baseDate.getUTCMonth(),
    1
  );

  for (let i = MONTHS_OF_HISTORY - 1; i >= 0; i--) {
    const monthAnchor = addMonths(todayAnchor, -i);
    const period = billPeriod(monthAnchor);
    const billId = `${SEED_PREFIX}${bank.key}-bill-${period.year}-${String(period.monthIndex + 1).padStart(2, "0")}`;

    const monthTxs = cardTemplates.map((tpl, idx) => {
      const txDate = utcDate(period.year, period.monthIndex, tpl.dayOfMonth);
      return {
        templateIdx: idx,
        date: txDate,
        amount: tpl.amount,
        template: tpl,
      };
    });

    const billTotal = monthTxs.reduce((acc, tx) => acc + tx.amount, 0);
    const bill = await prisma.creditCardBill.create({
      data: {
        billId,
        dueDate: period.dueDate,
        billTotalAmount: Math.round(billTotal * 100) / 100,
        billMinimumAmount: Math.round(billTotal * 0.15 * 100) / 100,
        isInstalment: false,
        creditCardAccountId,
        creditCardId: creditCard.id,
      },
    });
    plan.creditCardBillsCreated++;

    for (const tx of monthTxs) {
      const transactionId = `${SEED_PREFIX}${bank.key}-cc-${period.year}-${String(period.monthIndex + 1).padStart(2, "0")}-${String(tx.templateIdx + 1).padStart(2, "0")}`;
      const providerDedupeKey = `${transactionId}|dedupe`;
      await prisma.creditCardTransaction.create({
        data: {
          transactionId,
          providerDedupeKey,
          providerTransactionIds: [transactionId],
          identificationNumber: transactionId,
          transactionName: tx.template.name,
          creditDebitType: CreditCardTransactionCreditDebitType.DEBITO,
          brazilianAmount: tx.amount,
          amount: tx.amount,
          currency: "BRL",
          transactionDateTime: tx.date,
          billPostDate: period.billPostDate,
          payeeMCC: tx.template.mcc,
          creditCardAccountId,
          creditCardId: creditCard.id,
          billId,
          userId,
          transactionType: CreditCardTransactionTransactionType.PAGAMENTO,
          paymentType: CreditCardTransactionPaymentType.A_VISTA,
          chargeIdentificator: 1,
          chargeNumber: 1,
          creditCardBillId: bill.id,
        },
      });
      plan.creditCardTransactionsCreated++;
    }
  }

  if (includeIncome) {
    for (let i = MONTHS_OF_HISTORY - 1; i >= 0; i--) {
      const monthAnchor = addMonths(todayAnchor, -i);
      const txDate = utcDate(
        monthAnchor.getUTCFullYear(),
        monthAnchor.getUTCMonth(),
        5
      );
      const transactionId = `${SEED_PREFIX}${bank.key}-salary-${monthAnchor.getUTCFullYear()}-${String(monthAnchor.getUTCMonth() + 1).padStart(2, "0")}`;
      const providerDedupeKey = `${transactionId}|dedupe`;
      await prisma.transaction.create({
        data: {
          transactionId,
          providerDedupeKey,
          providerTransactionIds: [transactionId],
          completedAuthorisedPaymentType: "TRANSFERENCIA_OUTRA_INSTITUICAO",
          creditDebitType: TransactionCreditDebitType.CREDITO,
          transactionName: "SALARIO TELLER DEMO",
          type: "TED",
          amount: MONTHLY_INCOME_AMOUNT,
          currency: "BRL",
          transactionDateTime: txDate,
          partieCnpjCpf: "11222333000181",
          partiePersonType: TransactionPersonType.PESSOA_JURIDICA,
          partieCompeCode: "001",
          partieBranchCode: "0001",
          partieNumber: "11112222",
          partieCheckDigit: "0",
          accountId,
        },
      });
      plan.incomeTransactionsCreated++;
    }
  }
}

async function main() {
  const apply = process.argv.includes("--apply");
  const userInputEmail = process.argv
    .find(a => a.startsWith("--email="))
    ?.split("=")[1];
  if (userInputEmail && userInputEmail !== REVIEWER_EMAIL) {
    throw new Error(
      `Refusing to operate on email=${userInputEmail}; this script is hardcoded to ${REVIEWER_EMAIL}.`
    );
  }
  const databaseHost = (process.env.DATABASE_URL ?? "").split("@")[1] ?? "?";
  console.log(
    `[seed-reviewer] mode=${apply ? "APPLY" : "DRY_RUN"} target=${REVIEWER_EMAIL} db=${databaseHost}`
  );

  const user = await loadReviewerUser();
  console.log(
    `[seed-reviewer] user resolved id=${user.id} clerkId=${user.clerkId} email=${user.email}`
  );

  const plan: Plan = {
    consentsCreated: 0,
    resourcesCreated: 0,
    accountsCreated: 0,
    userAccountAccessesCreated: 0,
    creditCardsCreated: 0,
    creditCardLimitsCreated: 0,
    creditCardBillsCreated: 0,
    creditCardTransactionsCreated: 0,
    incomeTransactionsCreated: 0,
  };

  if (!apply) {
    const expectedSantanderTx =
      MONTHS_OF_HISTORY * SANTANDER_TX_TEMPLATES.length;
    const expectedNubankTx = MONTHS_OF_HISTORY * NUBANK_TX_TEMPLATES.length;
    console.log(`[seed-reviewer] DRY RUN PLAN:`);
    console.log(`  consents=${BANKS.length}`);
    console.log(`  resources=${BANKS.length * 2}`);
    console.log(`  accounts=${BANKS.length}`);
    console.log(`  userAccountAccesses=${BANKS.length}`);
    console.log(`  creditCards=${BANKS.length}`);
    console.log(`  creditCardLimits=${BANKS.length}`);
    console.log(`  creditCardBills=${BANKS.length * MONTHS_OF_HISTORY}`);
    console.log(
      `  creditCardTransactions=${expectedSantanderTx + expectedNubankTx}`
    );
    console.log(
      `  incomeTransactions=${MONTHS_OF_HISTORY} (R$${MONTHLY_INCOME_AMOUNT} on ${BANKS[0].brandName})`
    );
    console.log(
      "[seed-reviewer] Re-run with --apply to (re)write data for the reviewer user."
    );
    return;
  }

  console.log("[seed-reviewer] Deleting existing review-demo-* rows...");
  await deleteExistingSeed(user.id);

  const baseDate = startOfUtcDay(new Date());
  await seedBank(
    user.id,
    BANKS[0],
    SANTANDER_TX_TEMPLATES,
    baseDate,
    /* includeIncome */ true,
    plan
  );
  await seedBank(
    user.id,
    BANKS[1],
    NUBANK_TX_TEMPLATES,
    baseDate,
    /* includeIncome */ false,
    plan
  );

  console.log("[seed-reviewer] Inserts done. Running unified sync...");
  const syncResult = await syncNewUnifiedTransactionsForUser(user.id);
  console.log("[seed-reviewer] unified sync result:", syncResult);

  console.log("[seed-reviewer] APPLY DONE", plan);
}

main()
  .catch(err => {
    console.error("[seed-reviewer] FAILED", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
