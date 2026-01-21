import { clearCnpjCache, consultarCNPJ } from "@/lib/brasil-api";

describe("consultarCNPJ cache behavior", () => {
  const cnpj = "12.345.678/0001-90";

  const createResponse = (overrides?: Partial<Response>) =>
    ({
      ok: true,
      status: 200,
      statusText: "OK",
      json: async () => ({
        razao_social: "ACME LTDA",
        nome_fantasia: "ACME",
        cnae_fiscal: "6201501",
        cnae_fiscal_descricao: "Desenvolvimento de programas",
      }),
      ...overrides,
    }) as Response;

  beforeEach(() => {
    clearCnpjCache();
    delete process.env.CNPJ_CACHE_TTL_MS;
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("returns cached data for repeated CNPJ lookups", async () => {
    (global.fetch as jest.Mock).mockResolvedValue(createResponse());

    const first = await consultarCNPJ(cnpj);
    const second = await consultarCNPJ(cnpj);

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it("dedupes concurrent lookups for the same CNPJ", async () => {
    let resolveFetch: (value: Response) => void;
    const fetchPromise = new Promise<Response>(resolve => {
      resolveFetch = resolve;
    });

    (global.fetch as jest.Mock).mockReturnValue(fetchPromise);

    const pending1 = consultarCNPJ(cnpj);
    const pending2 = consultarCNPJ(cnpj);

    expect(global.fetch).toHaveBeenCalledTimes(1);

    resolveFetch!(createResponse());

    const [result1, result2] = await Promise.all([pending1, pending2]);

    expect(result1).toEqual(result2);
  });

  it("refetches after cache TTL expires", async () => {
    process.env.CNPJ_CACHE_TTL_MS = "1";
    let now = 0;
    const nowSpy = jest
      .spyOn(Date, "now")
      .mockImplementation(() => now);

    (global.fetch as jest.Mock).mockResolvedValue(createResponse());

    await consultarCNPJ(cnpj);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    now = 2;
    await consultarCNPJ(cnpj);
    expect(global.fetch).toHaveBeenCalledTimes(2);

    nowSpy.mockRestore();
  });
});
