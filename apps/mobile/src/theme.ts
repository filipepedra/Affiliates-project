export const colors = {
  background: "#ffffff",
  textPrimary: "#0f172a",
  textSecondary: "#475569",
  primary: "#1d4ed8",
  danger: "#be123c",
  onPrimary: "#ffffff",
  border: "#cbd5e1",
  black: "#000000",
} as const;

export const spacing = {
  xs: 8,
  sm: 10,
  md: 12,
  lg: 14,
  xl: 24,
  xxl: 32,
} as const;

export const typography = {
  title: {
    fontSize: 20,
    fontWeight: "600" as const,
  },
  body: {
    fontSize: 15,
  },
  button: {
    fontSize: 14,
    fontWeight: "600" as const,
  },
  caption: {
    fontSize: 14,
  },
} as const;
