import {
  identifyInvestment,
  processInvestments,
  UnifiedTransaction,
} from "../investment-identifier";

describe("Investment Identifier", () => {
  const baseTransaction: Omit<UnifiedTransaction, "isInvestment"> = {
    id: "test-id",
    sourceType: "account",
    transactionId: "txn-123",
    transactionName: "Test Transaction",
    amount: 1000,
    currency: "BRL",
    transactionDate: new Date(),
    transactionDateTime: new Date(),
    creditDebitType: "DEBITO",
    isInstallment: false,
    userId: "user-123",
    sameHolder: false,
    monthYear: "2024-01",
    dayOfWeek: 1,
    amountAbs: 1000,
  };

  describe("identifyInvestment", () => {
    it("should identify DEBITO investment transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        creditDebitType: "DEBITO",
        transactionName: "Aplicação em CDB",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify CREDITO investment transactions (resgate)", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        creditDebitType: "CREDITO",
        transactionName: "Resgate de CDB",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify RDB investment transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Resgate de RDB",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify caixinha investment transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Resgate caixinha",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify VGBL investment transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Resgate VGBL",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify PGBL investment transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Resgate PGBL",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should normalize accents - aplicacao without accent", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Aplicacao em CDB",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should normalize accents - acao without accent", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Compra de acoes",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should normalize accents - renda variavel without accent", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Investimento renda variavel",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should not identify credit card transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        sourceType: "credit_card",
        transactionName: "Aplicação em CDB",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should not identify non-investment transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Compra no supermercado",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should identify investment by transactionType", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionType: "APLICACAO_FINANCEIRA",
        transactionName: "Transferência para conta",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify investment by transactionType - RESGATE_INVESTIMENTO", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionType: "RESGATE_INVESTIMENTO",
        transactionName: "Transferência recebida",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });
  });

  describe("processInvestments", () => {
    it("should process multiple transactions correctly", () => {
      const transactions: UnifiedTransaction[] = [
        {
          ...baseTransaction,
          transactionName: "Aplicação em CDB",
          isInvestment: false,
        },
        {
          ...baseTransaction,
          transactionName: "Compra no supermercado",
          isInvestment: false,
        },
        {
          ...baseTransaction,
          transactionName: "Resgate de RDB",
          isInvestment: false,
        },
      ];

      const result = processInvestments(transactions);

      expect(result[0].isInvestment).toBe(true);
      expect(result[1].isInvestment).toBe(false);
      expect(result[2].isInvestment).toBe(true);
    });
  });

  describe("Complex scenarios", () => {
    it("should identify resgate (CREDITO) as investment", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        creditDebitType: "CREDITO",
        amount: 5500,
        transactionName: "Resgate de aplicação financeira",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should handle mixed case", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "RESGATE DE CDB",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should handle Tesouro variants", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Tesouro SELIC",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should handle Fund variants", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Fundo FIA",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify LCI transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Aplicação LCI",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify LCA transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Aplicação LCA",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify ETF transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Compra ETF BOVA11",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should identify brokerage transactions", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "XP Investimentos - Ação",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });
  });

  describe("Edge cases", () => {
    it("should handle empty transaction name", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should handle very long transaction names without DoS", () => {
      // Texto longo (10KB) com palavra-chave no início (para passar pelo truncamento)
      const longName = "investimento " + "A".repeat(10000);
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: longName,
        isInvestment: false,
      };
      expect(() => identifyInvestment(transaction)).not.toThrow();
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should handle unicode characters (emojis)", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "💰 Aplicação em CDB 🏦",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should reject false positive: Transfer from João Investimentos", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Transfer from João Investimentos",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should reject false positive: Compra na loja Rico Market", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Compra na loja Rico Market",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should reject false positive: Juros de mora", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Juros de mora",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should reject false positive: Transação Pix", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Transação Pix",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should reject false positive: Transfer from João Silva Investimentos (multi-word name)", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Transfer from João Silva Investimentos",
        creditDebitType: "CREDITO",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should reject CREDITO false positive: Salary from Fundo Investment Company", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Salary from Fundo Investment Company",
        creditDebitType: "CREDITO",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should reject CREDITO false positive: Payment from XP Investimentos", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Payment from XP Investimentos",
        creditDebitType: "CREDITO",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(false);
    });

    it("should accept CREDITO with withdrawal keywords: Resgate XP Investimentos", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Resgate XP Investimentos",
        creditDebitType: "CREDITO",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should accept CREDITO with withdrawal keywords: Rendimento de CDB", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Rendimento de CDB",
        creditDebitType: "CREDITO",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });

    it("should accept CREDITO with withdrawal keywords: Dividendos de ações", () => {
      const transaction: UnifiedTransaction = {
        ...baseTransaction,
        transactionName: "Dividendos de ações",
        creditDebitType: "CREDITO",
        isInvestment: false,
      };
      expect(identifyInvestment(transaction)).toBe(true);
    });
  });

  describe("Itaú-specific patterns (issue #986)", () => {
    it("should identify COR CORRETAGEM B as investment", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          transactionName: "COR CORRETAGEM B",
          isInvestment: false,
        })
      ).toBe(true);
    });

    it("should identify COR CORRETAGEM B3 as investment", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          transactionName: "COR CORRETAGEM B3",
          isInvestment: false,
        })
      ).toBe(true);
    });

    it("should identify COR ITAUCOR COMPRA TD as investment", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          transactionName: "COR ITAUCOR COMPRA TD",
          isInvestment: false,
        })
      ).toBe(true);
    });

    it("should identify COR OPERACOES B3 as investment", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          transactionName: "COR OPERACOES B3",
          isInvestment: false,
        })
      ).toBe(true);
    });

    it("should identify COR ITAUCOR LIQUIDACAO as investment", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          transactionName: "COR ITAUCOR LIQUIDACAO",
          isInvestment: false,
        })
      ).toBe(true);
    });

    it("should identify OPERAÇÕES EM BOLSA with nota number as investment", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          transactionName: "OPERAÇÕES EM BOLSA PR 13/01/2026 NOTA Nº 127767520",
          isInvestment: false,
        })
      ).toBe(true);
    });

    it("should NOT identify Bolsa Familia as investment (DEBITO)", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          transactionName: "Bolsa Familia Caixa",
          isInvestment: false,
        })
      ).toBe(false);
    });

    it("should NOT identify Bolsa de Estudos as investment (DEBITO)", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          transactionName: "Pagamento Bolsa de Estudos",
          isInvestment: false,
        })
      ).toBe(false);
    });

    it("should NOT identify Bolsa Escola as investment (DEBITO)", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          transactionName: "Recebimento Bolsa Escola",
          isInvestment: false,
        })
      ).toBe(false);
    });

    it("should NOT identify Bolsa Atleta as investment (CREDITO)", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          creditDebitType: "CREDITO",
          transactionName: "Recebimento Bolsa Atleta",
          isInvestment: false,
        })
      ).toBe(false);
    });

    it("should identify CREDITO Resgate COR ITAUCOR as investment", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          creditDebitType: "CREDITO",
          transactionName: "Resgate COR ITAUCOR",
          isInvestment: false,
        })
      ).toBe(true);
    });

    it("should NOT identify bare COR CORRETAGEM B3 as CREDITO investment (no withdrawal keyword)", () => {
      expect(
        identifyInvestment({
          ...baseTransaction,
          creditDebitType: "CREDITO",
          transactionName: "COR CORRETAGEM B3",
          isInvestment: false,
        })
      ).toBe(false);
    });
  });
});
