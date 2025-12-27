import {
  Car,
  Heart,
  Home,
  PawPrint,
  Plane,
  ShoppingCart,
  Utensils,
  Users,
  Baby,
  Luggage,
} from "lucide-react";

const iconMap = {
  home: Home,
  heart: Heart,
  users: Users,
  baby: Baby,
  pet: PawPrint,
  travel: Luggage,
  food: Utensils,
  shopping: ShoppingCart,
  car: Car,
  plane: Plane,
} as const;

export function getGroupIcon(icon?: string | null) {
  if (!icon) {
    return Users;
  }

  const key = icon.toLowerCase() as keyof typeof iconMap;
  return iconMap[key] ?? Users;
}
