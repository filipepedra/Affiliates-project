"use client";

import { createContext, useContext, useState, ReactNode } from "react";

interface SelectedBank {
  value: string;
  label: string;
  logo?: string;
  description?: string;
  originalId?: string;
}

interface BankSelectionContextType {
  selectedBank: SelectedBank | null;
  setSelectedBank: (bank: SelectedBank | null) => void;
  clearSelectedBank: () => void;
}

const BankSelectionContext = createContext<
  BankSelectionContextType | undefined
>(undefined);

export function BankSelectionProvider({ children }: { children: ReactNode }) {
  const [selectedBank, setSelectedBank] = useState<SelectedBank | null>(null);

  const clearSelectedBank = () => {
    setSelectedBank(null);
  };

  return (
    <BankSelectionContext.Provider
      value={{
        selectedBank,
        setSelectedBank,
        clearSelectedBank,
      }}
    >
      {children}
    </BankSelectionContext.Provider>
  );
}

export function useBankSelection() {
  const context = useContext(BankSelectionContext);
  if (context === undefined) {
    throw new Error(
      "useBankSelection must be used within a BankSelectionProvider"
    );
  }
  return context;
}
