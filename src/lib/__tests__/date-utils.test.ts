import { formatBrazilDate } from "@/lib/date-utils";

describe("formatBrazilDate", () => {
  it("formats UTC midnight as Brazil time", () => {
    const utcMidnight = new Date("2025-12-01T03:00:00Z");
    const formatted = formatBrazilDate(utcMidnight, "HH:mm");
    expect(formatted).toBe("00:00");
  });

  it("ignores the system timezone when formatting", () => {
    const originalTz = process.env.TZ;
    try {
      process.env.TZ = "America/Los_Angeles";
      const date = new Date("2025-12-15T12:00:00Z");
      const formatted = formatBrazilDate(date, "HH:mm");
      expect(formatted).toBe("09:00");
    } finally {
      process.env.TZ = originalTz;
    }
  });

  it("handles year boundaries consistently", () => {
    const date = new Date("2025-12-31T23:30:00Z");
    const formatted = formatBrazilDate(date, "yyyy-MM-dd");
    expect(formatted).toBe("2025-12-31");
  });
});
