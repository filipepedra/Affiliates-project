import {
  ArrowsClockwise,
  ArrowBendUpLeft,
  Bank,
  BuildingOffice,
  Car,
  Carrot,
  ChartLineUp,
  Coins,
  Coffee,
  ForkKnife,
  Gift,
  GraduationCap,
  GridNine,
  HairDryer,
  HandArrowDown,
  HandArrowUp,
  HouseLine,
  Money,
  PawPrint,
  Pill,
  Pizza,
  Popcorn,
  Scales,
  SuitcaseRolling,
  Tote,
  VideoConference,
} from "@phosphor-icons/react";
import type { IconProps } from "@phosphor-icons/react";
import type { ComponentType } from "react";
import { UNCATEGORIZED_LABEL } from "@/lib/constants/category-labels";

export type CategoryType = "expenses" | "income";

type CategoryColorStyle = {
  backgroundColor: string;
  progressColor: string;
  progressWidth: number;
};

const iconMap: Record<string, ComponentType<IconProps>> = {
  Moradia: HouseLine,
  "Restaurantes e bares": ForkKnife,
  Mercado: Carrot,
  Compras: Tote,
  Transporte: Car,
  Educação: GraduationCap,
  Saúde: Pill,
  "Delivery de comida": Pizza,
  "Cuidados pessoais": HairDryer,
  "Serviços financeiros": Bank,
  "Taxas e tributos": Scales,
  "Lazer e cultura": Popcorn,
  Viagens: SuitcaseRolling,
  Viagem: SuitcaseRolling,
  "Presentes e doações": Gift,
  Pets: PawPrint,
  Assinaturas: ArrowsClockwise,
  Serviços: VideoConference,
  Saques: Money,
  "Salário e renda": BuildingOffice,
  Rendimentos: ChartLineUp,
  "Cashback e pontos": Coins,
  "Reembolsos e estornos": ArrowBendUpLeft,
  Alimentação: ForkKnife,
  Entretenimento: Popcorn,
  Vestuário: Tote,
  Café: Coffee,
  [UNCATEGORIZED_LABEL]: GridNine,
};

const colorMap: Record<string, CategoryColorStyle> = {
  Moradia: {
    backgroundColor: "#f2d6bb",
    progressColor: "#f2d6bb",
    progressWidth: 118,
  },
  "Restaurantes e bares": {
    backgroundColor: "#92b0ea",
    progressColor: "#92b0ea",
    progressWidth: 30,
  },
  Mercado: {
    backgroundColor: "#fc8e94",
    progressColor: "#fc8e94",
    progressWidth: 67,
  },
  Compras: {
    backgroundColor: "#7b89be",
    progressColor: "#7b89be",
    progressWidth: 30,
  },
  Transporte: {
    backgroundColor: "#e39382",
    progressColor: "#e39382",
    progressWidth: 28,
  },
  Educação: {
    backgroundColor: "#ffaa99",
    progressColor: "#ffaa99",
    progressWidth: 28,
  },
  Saúde: {
    backgroundColor: "#edb37d",
    progressColor: "#edb37d",
    progressWidth: 27,
  },
  "Delivery de comida": {
    backgroundColor: "#d86a84",
    progressColor: "#d86a84",
    progressWidth: 27,
  },
  "Cuidados pessoais": {
    backgroundColor: "#a8b6d3",
    progressColor: "#a8b6d3",
    progressWidth: 27,
  },
  "Serviços financeiros": {
    backgroundColor: "#e9b4b7",
    progressColor: "#e9b4b7",
    progressWidth: 20,
  },
  "Taxas e tributos": {
    backgroundColor: "#d1e4e2",
    progressColor: "#d1e4e2",
    progressWidth: 20,
  },
  "Lazer e cultura": {
    backgroundColor: "#9cddd5",
    progressColor: "#9cddd5",
    progressWidth: 20,
  },
  Viagens: {
    backgroundColor: "#c7ad97",
    progressColor: "#c7ad97",
    progressWidth: 20,
  },
  "Presentes e doações": {
    backgroundColor: "#ebd0b9",
    progressColor: "#ebd0b9",
    progressWidth: 12,
  },
  Pets: {
    backgroundColor: "#c8d6c2",
    progressColor: "#c8d6c2",
    progressWidth: 12,
  },
  Assinaturas: {
    backgroundColor: "#e4d8e3",
    progressColor: "#e4d8e3",
    progressWidth: 12,
  },
  Serviços: {
    backgroundColor: "#cdb3ca",
    progressColor: "#cdb3ca",
    progressWidth: 12,
  },
  Saques: {
    backgroundColor: "#95b787",
    progressColor: "#95b787",
    progressWidth: 9,
  },
  "Salário e renda": {
    backgroundColor: "#D9D9D9",
    progressColor: "#D9D9D9",
    progressWidth: 73,
  },
  Rendimentos: {
    backgroundColor: "#7B89BE",
    progressColor: "#7B89BE",
    progressWidth: 38,
  },
  "Cashback e pontos": {
    backgroundColor: "#AECCA1",
    progressColor: "#AECCA1",
    progressWidth: 12,
  },
  "Reembolsos e estornos": {
    backgroundColor: "#C8D6C2",
    progressColor: "#C8D6C2",
    progressWidth: 12,
  },
  Alimentação: {
    backgroundColor: "#92b0ea",
    progressColor: "#92b0ea",
    progressWidth: 30,
  },
  Entretenimento: {
    backgroundColor: "#9cddd5",
    progressColor: "#9cddd5",
    progressWidth: 20,
  },
  Vestuário: {
    backgroundColor: "#7b89be",
    progressColor: "#7b89be",
    progressWidth: 30,
  },
  Viagem: {
    backgroundColor: "#c7ad97",
    progressColor: "#c7ad97",
    progressWidth: 20,
  },
  Café: {
    backgroundColor: "#edb37d",
    progressColor: "#edb37d",
    progressWidth: 27,
  },
};

export const getCategoryIcon = (
  categoryName: string,
  type?: CategoryType
): ComponentType<IconProps> => {
  if (categoryName === "Transferências" && type) {
    return type === "expenses" ? HandArrowUp : HandArrowDown;
  }

  return iconMap[categoryName] || GridNine;
};

export const getCategoryColors = (
  categoryName: string,
  type?: CategoryType
): CategoryColorStyle => {
  if (categoryName === "Transferências" && type) {
    return type === "expenses"
      ? {
          backgroundColor: "#d9d9d9",
          progressColor: "#d9d9d9",
          progressWidth: 12,
        }
      : {
          backgroundColor: "#A8B6D3",
          progressColor: "#A8B6D3",
          progressWidth: 38,
        };
  }

  if (categoryName === UNCATEGORIZED_LABEL && type) {
    return type === "expenses"
      ? {
          backgroundColor: "#d9d9d9",
          progressColor: "#d9d9d9",
          progressWidth: 12,
        }
      : {
          backgroundColor: "#A6A6A6",
          progressColor: "#A6A6A6",
          progressWidth: 12,
        };
  }

  return (
    colorMap[categoryName] || {
      backgroundColor: "#d1e4e2",
      progressColor: "#d1e4e2",
      progressWidth: 40,
    }
  );
};
