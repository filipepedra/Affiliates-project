import { isValidCpf, maskCpf, normalizeCpf } from "./cpf";

describe("cpf validation", () => {
  it("normalizes cpf by removing non-digit characters", () => {
    expect(normalizeCpf("529.982.247-25")).toBe("52998224725");
  });

  it("masks normalized cpf", () => {
    expect(maskCpf("52998224725")).toBe("529.982.247-25");
  });

  it("returns true for a valid cpf", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
  });

  it("returns false when check digits are invalid", () => {
    expect(isValidCpf("062.269.739-93")).toBe(false);
  });

  it("returns false for repeated digits", () => {
    expect(isValidCpf("111.111.111-11")).toBe(false);
  });

  it("returns false for malformed cpf values", () => {
    expect(isValidCpf("123")).toBe(false);
  });
});
