"use client";

import {
  createContext,
  useContext,
  useState,
  useEffect,
  ReactNode,
} from "react";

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

  // Carregar banco selecionado do localStorage na inicialização
  useEffect(() => {
    const savedBank = localStorage.getItem("selectedBank");
    if (savedBank) {
      try {
        setSelectedBank(JSON.parse(savedBank));
      } catch (error) {
        console.error("Erro ao carregar banco selecionado:", error);
        localStorage.removeItem("selectedBank");
      }
    }
  }, []);

  // Salvar banco selecionado no localStorage sempre que mudar
  useEffect(() => {
    if (selectedBank) {
      localStorage.setItem("selectedBank", JSON.stringify(selectedBank));
    } else {
      localStorage.removeItem("selectedBank");
    }
  }, [selectedBank]);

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
