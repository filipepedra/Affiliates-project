export function normalizeCpf(value: string): string {
  return value.replace(/\D/g, "");
}

export function maskCpf(value: string): string {
  const cpf = normalizeCpf(value);
  if (!/^\d{11}$/.test(cpf)) return value;

  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(
    9
  )}`;
}

export function isValidCpf(value: string): boolean {
  const cpf = normalizeCpf(value);

  if (!/^\d{11}$/.test(cpf)) {
    return false;
  }

  // Reject sequences like 00000000000, 11111111111, etc.
  if (/^(\d)\1{10}$/.test(cpf)) {
    return false;
  }

  const calculateDigit = (base: string, factor: number): number => {
    const total = base.split("").reduce(
      (sum, digit, index) => sum + Number(digit) * (factor - index),
      0
    );

    const rest = (total * 10) % 11;
    return rest === 10 ? 0 : rest;
  };

  const firstDigit = calculateDigit(cpf.slice(0, 9), 10);
  const secondDigit = calculateDigit(cpf.slice(0, 10), 11);

  return firstDigit === Number(cpf[9]) && secondDigit === Number(cpf[10]);
}
