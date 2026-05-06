import {
  Baby,
  Building2,
  Car,
  Dumbbell,
  Gamepad2,
  Goal,
  GraduationCap,
  Heart,
  Home,
  Laptop,
  Luggage,
  PawPrint,
  PartyPopper,
  Plane,
  ShoppingCart,
  Users,
  Utensils,
} from "lucide-react";

const iconMap = {
  users: Users,
  home: Home,
  family: Heart,
  company: Building2,
  work: Laptop,
  pet: PawPrint,
  travel: Luggage,
  food: Utensils,
  shopping: ShoppingCart,
  car: Car,
  plane: Plane,
  football: Goal,
  gym: Dumbbell,
  party: PartyPopper,
  games: Gamepad2,
  study: GraduationCap,
} as const;

export function getGroupIcon(icon?: string | null) {
  if (!icon) {
    return Users;
  }

  const key = icon.toLowerCase() as keyof typeof iconMap;
  return iconMap[key] ?? Users;
}
