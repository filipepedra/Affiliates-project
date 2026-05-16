import {
  Airplane,
  Barbell,
  Buildings,
  Car,
  Confetti,
  ForkKnife,
  GameController,
  GraduationCap,
  Heart,
  House,
  Laptop,
  PawPrint,
  ShoppingCart,
  SoccerBall,
  SuitcaseRolling,
  Users,
} from "@phosphor-icons/react";

const iconMap = {
  users: Users,
  home: House,
  family: Heart,
  company: Buildings,
  work: Laptop,
  pet: PawPrint,
  travel: SuitcaseRolling,
  food: ForkKnife,
  shopping: ShoppingCart,
  car: Car,
  plane: Airplane,
  football: SoccerBall,
  gym: Barbell,
  party: Confetti,
  games: GameController,
  study: GraduationCap,
} as const;

export function getGroupIcon(icon?: string | null) {
  if (!icon) {
    return Users;
  }

  const key = icon.toLowerCase() as keyof typeof iconMap;
  return iconMap[key] ?? Users;
}
