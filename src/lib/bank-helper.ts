interface BankDetails {
  longName: string;
  shortName: string;
}

interface BankCompeCodes {
  [compeCode: string]: BankDetails;
}

interface BankNameDetails {
  [bankName: string]: BankCompeCodes;
}

export const ITAU_COMPE_CODE = "341";

const BANK_NAME_DETAILS: BankNameDetails = {
  XP: {
    "348": {
      longName: "XP Conta Corrente",
      shortName: "XP CC",
    },
    "102": {
      longName: "XP Investimentos",
      shortName: "XP Inv",
    },
  },
  NUBANK: {
    "260": {
      longName: "Nubank",
      shortName: "Nubank",
    },
  },
  ITAU: {
    "341": {
      longName: "Itaú Unibanco",
      shortName: "Itaú",
    },
  },
  BRADESCO: {
    "237": {
      longName: "Bradesco",
      shortName: "Bradesco",
    },
  },
};

const normalizeBankName = (name: string): string => {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Remove diacritics
    .replace(/[çÇ]/g, "C") // Replace ç/Ç with C
    .replace(/[ãÃ]/g, "A") // Replace ã/Ã with A
    .replace(/[õÕ]/g, "O") // Replace õ/Õ with O
    .replace(/[âÂ]/g, "A") // Replace â/Â with A
    .replace(/[êÊ]/g, "E") // Replace ê/Ê with E
    .replace(/[îÎ]/g, "I") // Replace î/Î with I
    .replace(/[ôÔ]/g, "O") // Replace ô/Ô with O
    .replace(/[ûÛ]/g, "U") // Replace û/Û with U
    .replace(/[áÁ]/g, "A") // Replace á/Á with A
    .replace(/[éÉ]/g, "E") // Replace é/É with E
    .replace(/[íÍ]/g, "I") // Replace í/Í with I
    .replace(/[óÓ]/g, "O") // Replace ó/Ó with O
    .replace(/[úÚ]/g, "U") // Replace ú/Ú with U
    .toUpperCase();
};

type AccountBalanceInput = {
  compeCode: string;
  availableAmount: number;
  automaticallyInvestedAmount: number;
};

/**
 * Returns the bank-aware total balance for an account.
 *
 * Itaú (341) reports Fundo Automático as an exclusive amount separate from
 * availableAmount, so both fields are summed. The guard skips the sum when
 * both amounts round to the same value at 2 decimal places — that signals the
 * invested amount is a subset of availableAmount (inclusive reporting, e.g.
 * Itaú Personalité), not a separate swept fund. All other banks use only
 * availableAmount to avoid double-counting overlapping fields.
 */
export const computeAccountTotalBalance = ({
  compeCode,
  availableAmount,
  automaticallyInvestedAmount,
}: AccountBalanceInput): number => {
  const isItau = compeCode === ITAU_COMPE_CODE;
  const availableRounded = Number(availableAmount.toFixed(2));
  const investedRounded = Number(automaticallyInvestedAmount.toFixed(2));
  const isExclusiveFund = isItau && investedRounded !== availableRounded;

  if (isExclusiveFund) {
    return Number((availableAmount + automaticallyInvestedAmount).toFixed(2));
  }
  return availableAmount;
};

export const getBankNameDetails = (
  bankName: string,
  compeCode: string,
  organizationName?: string
): BankDetails => {
  const popularName =
    organizationName && organizationName?.length < bankName.length
      ? organizationName
      : bankName;

  const normalizedBankName = normalizeBankName(popularName);
  const bank = BANK_NAME_DETAILS[normalizedBankName];

  if (!bank) {
    return {
      longName: popularName,
      shortName: popularName,
    };
  }

  const details = bank[compeCode];

  if (!details) {
    return {
      longName: popularName,
      shortName: popularName,
    };
  }

  return details;
};
