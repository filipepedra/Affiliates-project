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

export const getBankNameDetails = (
  bankName: string,
  compeCode: string,
  organizationName?: string,
): BankDetails => {
  const popularName =
    organizationName && organizationName?.length < bankName.length
      ? organizationName
      : bankName;
  console.log("names", { bankName, organizationName, popularName });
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
