import { findInternalGroupTransferMatches } from "./internal-group-transfer";

describe("findInternalGroupTransferMatches", () => {
  it("matches a single active member when CPF formatting differs", () => {
    const matches = findInternalGroupTransferMatches({
      transactions: [
        {
          id: "tx-1",
          userId: "payer-1",
          partieCnpjCpf: "222.222.222-22",
        },
      ],
      currentUserId: "payer-1",
      activeMembersByCpf: new Map([
        [
          "22222222222",
          [
            {
              userId: "recipient-1",
              name: "Ana",
            },
          ],
        ],
      ]),
    });

    expect(matches.get("tx-1")).toEqual({
      userId: "recipient-1",
      name: "Ana",
    });
  });

  it("ignores non-CPF partie documents", () => {
    const matches = findInternalGroupTransferMatches({
      transactions: [
        {
          id: "tx-cnpj",
          userId: "payer-1",
          partieCnpjCpf: "12.345.678/0001-90",
        },
      ],
      currentUserId: "payer-1",
      activeMembersByCpf: new Map([
        [
          "12345678000190",
          [
            {
              userId: "recipient-1",
              name: "Empresa",
            },
          ],
        ],
      ]),
    });

    expect(matches.size).toBe(0);
  });

  it("ignores ambiguous CPF matches across multiple members", () => {
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => {});

    const matches = findInternalGroupTransferMatches({
      transactions: [
        {
          id: "tx-ambiguous",
          userId: "payer-1",
          partieCnpjCpf: "22222222222",
        },
      ],
      currentUserId: "payer-1",
      activeMembersByCpf: new Map([
        [
          "22222222222",
          [
            {
              userId: "recipient-1",
              name: "Ana",
            },
            {
              userId: "recipient-2",
              name: "Bia",
            },
          ],
        ],
      ]),
    });

    expect(matches.size).toBe(0);
    expect(warnSpy).toHaveBeenCalledWith(
      "[expense-splitting][internal-transfer] Ambiguous member match for CPF",
      expect.objectContaining({
        transactionId: "tx-ambiguous",
        candidateUserIds: ["recipient-1", "recipient-2"],
        currentUserId: "payer-1",
      })
    );

    warnSpy.mockRestore();
  });
});
