import { NextResponse } from "next/server";
import { creditCardsApi } from "@/open-finance/api";
import { prisma } from "@/lib/prisma";
import { auth } from "@clerk/nextjs/server";
import {
  serializeCreditCardBill,
  SerializedCreditCardBill,
} from "@/lib/serializers/credit-card-bill";
import { logOpenFinanceError } from "@/open-finance/helper";

// Sync credit card bills from the Open Finance API to the database
export async function POST(
  request: Request,
  { params }: { params: { accountId: string } }
) {
  const uniqueId = Math.random().toString(36).substring(2, 12);
  console.log(
    `[${uniqueId}] 🔍 Starting POST /api/credit-card/accounts/[accountId]/bills`,
    params.accountId
  );

  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      console.log("❌ Unauthorized: No session found");
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  const { accountId } = params;

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      console.log("❌ User not found in database");
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Verify credit card exists and belongs to user
  let creditCard;
  try {
    creditCard = await prisma.creditCard.findFirst({
      where: {
        creditCardAccountId: accountId,
        userId: dbUser.id,
      },
    });

    if (!creditCard) {
      console.log(
        `[${uniqueId}] ❌ Credit card not found or doesn't belong to user`
      );
      return new NextResponse("Credit card not found", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching credit card from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Fetch bills from API
  let apiBills;
  try {
    console.log(`[${uniqueId}] 🔄 Fetching bills from API...`);
    apiBills = await creditCardsApi.getBills(
      creditCard.consentId,
      creditCard.creditCardAccountId
    );
    console.log(`[${uniqueId}] ✅ Found ${apiBills.length} bills from API`);
  } catch (error) {
    logOpenFinanceError(`[${uniqueId}] Error fetching bills from API`, error);
    return new NextResponse("[Open Finance Error] Error fetching bills", {
      status: 500,
    });
  }

  // Process each bill
  let results;
  try {
    results = await Promise.all(
      apiBills.map(async apiBill => {
        try {
          console.log(`[${uniqueId}] 📝 Processing bill: ${apiBill.billId}`);

          const data = {
            // NOTE: The dueDate is a date without time, so we need to set it to 00:00:00
            dueDate: new Date(`${apiBill.dueDate}T00:00:00`),
            billTotalAmount:
              Math.round(parseFloat(apiBill.billTotalAmount.amount) * 100) /
              100,
            billTotalAmountCurrency: apiBill.billTotalAmount.currency,
            billMinimumAmount:
              Math.round(parseFloat(apiBill.billMinimumAmount.amount) * 100) /
              100,
            billMinimumAmountCurrency: apiBill.billMinimumAmount.currency,
            isInstalment: apiBill.isInstalment,
          };

          const result = await prisma.creditCardBill.upsert({
            where: {
              creditCardId_billId: {
                creditCardId: creditCard.id,
                billId: apiBill.billId,
              },
            },
            create: {
              billId: apiBill.billId,
              creditCardAccountId: creditCard.creditCardAccountId,
              creditCard: {
                connect: {
                  id: creditCard.id,
                },
              },
              ...data,
            },
            update: data,
            include: {
              creditCard: {
                include: {
                  consent: {
                    select: {
                      organizationLogo: true,
                      organizationName: true,
                    },
                  },
                },
              },
              financeCharges: true,
              payments: true,
              // TODO: perhaps this is too much.
              transactions: {
                include: {
                  creditCard: {
                    include: {
                      consent: {
                        select: {
                          organizationLogo: true,
                          organizationName: true,
                        },
                      },
                    },
                  },
                },
              },
            },
          });

          // Update finance charges
          if (apiBill.financeCharges) {
            // Get existing finance charges for this bill
            const existingFinanceCharges =
              await prisma.creditCardBillFinanceCharge.findMany({
                where: { creditCardBillId: result.id },
              });

            // Create a set of existing charge identifiers (type + amount + currency)
            const existingChargeKeys = new Set(
              existingFinanceCharges.map(
                charge => `${charge.type}-${charge.amount}-${charge.currency}`
              )
            );

            // Only create new finance charges that don't already exist
            const newFinanceCharges = apiBill.financeCharges.filter(charge => {
              const chargeKey = `${charge.type}-${parseFloat(
                charge.amount
              )}-${charge.currency}`;
              return !existingChargeKeys.has(chargeKey);
            });

            if (newFinanceCharges.length > 0) {
              await Promise.all(
                newFinanceCharges.map(charge =>
                  prisma.creditCardBillFinanceCharge.create({
                    data: {
                      billId: result.billId,
                      creditCardBillId: result.id,
                      type: charge.type,
                      additionalInfo: charge.additionalInfo,
                      amount: parseFloat(charge.amount),
                      currency: charge.currency,
                    },
                  })
                )
              );
            }
          }

          // Update payments
          if (apiBill.payments) {
            // Get existing payments for this bill
            const existingPayments =
              await prisma.creditCardBillPayment.findMany({
                where: { creditCardBillId: result.id },
              });

            // Create a set of existing payment identifiers (valueType + paymentDate + amount + currency)
            const existingPaymentKeys = new Set(
              existingPayments.map(
                payment =>
                  `${payment.valueType}-${payment.paymentDate.toISOString()}-${
                    payment.amount
                  }-${payment.currency}`
              )
            );

            // Only create new payments that don't already exist
            const newPayments = apiBill.payments.filter(payment => {
              const paymentKey = `${payment.valueType}-${new Date(
                payment.paymentDate
              ).toISOString()}-${parseFloat(payment.amount)}-${
                payment.currency
              }`;
              return !existingPaymentKeys.has(paymentKey);
            });

            if (newPayments.length > 0) {
              await Promise.all(
                newPayments.map(payment =>
                  prisma.creditCardBillPayment.create({
                    data: {
                      billId: result.billId,
                      creditCardBillId: result.id,
                      valueType: payment.valueType,
                      paymentDate: new Date(payment.paymentDate),
                      paymentMode: payment.paymentMode,
                      amount: parseFloat(payment.amount),
                      currency: payment.currency,
                    },
                  })
                )
              );
            }
          }

          console.log(
            `[${uniqueId}] ✅ Successfully upserted bill: ${apiBill.billId}`
          );
          return serializeCreditCardBill(result);
        } catch (error) {
          console.error(
            `[${uniqueId}] ❌ Error processing bill ${apiBill.billId}:`,
            error
          );
          return null;
        }
      })
    );
  } catch (error) {
    console.error("Error processing bills:", error);
    return new NextResponse("Error processing bills", { status: 500 });
  }

  // Filter results and prepare response
  try {
    const successfulResults = results.filter(
      (result: SerializedCreditCardBill | null) => result !== null
    ) as SerializedCreditCardBill[];
    const failedResults = results.filter(
      (result: SerializedCreditCardBill | null) => result === null
    );

    console.log(`[${uniqueId}] 📊 Sync results:`, {
      successful: successfulResults.length,
      failed: failedResults.length,
    });

    return NextResponse.json({
      message: "Bills synced successfully",
      updatedCount: successfulResults.length,
      bills: successfulResults,
      failedToUpdateCount: failedResults.length,
    });
  } catch (error) {
    console.error(`[${uniqueId}] Error preparing response:`, error);
    return new NextResponse("Error preparing response", { status: 500 });
  }
}

// Get all bills for a credit card from the database
export async function GET(
  request: Request,
  { params }: { params: { accountId: string } }
) {
  // Handle authentication and authorization
  let session;
  try {
    session = await auth();
    if (!session?.userId) {
      return new NextResponse("Não autorizado", { status: 401 });
    }
  } catch (error) {
    console.error("Error authenticating user:", error);
    return new NextResponse("Erro de autenticação", { status: 401 });
  }

  // Get user from database
  let dbUser;
  try {
    dbUser = await prisma.user.findUnique({
      where: { clerkId: session.userId },
    });

    if (!dbUser) {
      return new NextResponse("Usuário não encontrado", { status: 404 });
    }
  } catch (error) {
    console.error("Error fetching user from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  const { accountId } = params;

  // Fetch bills from database
  let bills;
  try {
    const creditCard = await prisma.creditCard.findUnique({
      where: {
        userId_creditCardAccountId: {
          userId: dbUser.id,
          creditCardAccountId: accountId,
        },
      },
      select: { id: true },
    });

    if (!creditCard) {
      return new NextResponse("Não autorizado", { status: 401 });
    }

    bills = await prisma.creditCardBill.findMany({
      where: {
        creditCardId: creditCard.id,
      },
      orderBy: { dueDate: "desc" },
      include: {
        creditCard: {
          include: {
            consent: {
              select: {
                organizationLogo: true,
                organizationName: true,
              },
            },
          },
        },
        financeCharges: true,
        payments: true,
        transactions: {
          include: {
            creditCard: {
              include: {
                consent: {
                  select: {
                    organizationLogo: true,
                    organizationName: true,
                  },
                },
              },
            },
          },
        },
      },
    });
  } catch (error) {
    console.error("Error fetching bills from database:", error);
    return new NextResponse("Database error", { status: 500 });
  }

  // Serialize and return bills
  try {
    const serializedBills = bills.map(serializeCreditCardBill);
    return NextResponse.json(serializedBills);
  } catch (error) {
    console.error("Error serializing bills:", error);
    return new NextResponse("Error serializing bills", { status: 500 });
  }
}
