export type BridgeResponse = {
  ticket: string;
  bridgeUrl: string;
};

export async function fetchBridgeUrl(opts: {
  baseUrl: string;
  token: string;
}): Promise<BridgeResponse> {
  const response = await fetch(`${opts.baseUrl}/api/mobile/session/bridge`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${opts.token}`,
      "Content-Type": "application/json",
    },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Bridge request failed (${response.status}): ${body}`);
  }

  const data = (await response.json()) as BridgeResponse;
  if (!data?.bridgeUrl) {
    throw new Error("Bridge response missing bridgeUrl");
  }

  return data;
}
