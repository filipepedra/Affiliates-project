"use client";

import { useCallback } from "react";
import { useToast } from "@/hooks/use-toast";

export const UNAVAILABLE_FEATURE_TOAST_COPY = {
  title: "Em breve",
  description: "Funcionalidade ainda não disponível",
  variant: "warning" as const,
};

export function useUnavailableFeatureToast() {
  const { toast } = useToast();

  return useCallback(() => {
    toast(UNAVAILABLE_FEATURE_TOAST_COPY);
  }, [toast]);
}
