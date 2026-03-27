import {
  BRIDGE_PROTOCOL_VERSION,
  createNativeLifecycleEvent,
  parseBridgeEventFromWeb,
  serializeBridgeEventFromNative,
} from "../bridge-contract";

describe("bridge contract", () => {
  test("parses valid web auth state event", () => {
    const payload = JSON.stringify({
      version: BRIDGE_PROTOCOL_VERSION,
      type: "web.auth_state",
      authenticated: true,
    });

    expect(parseBridgeEventFromWeb(payload)).toEqual({
      version: BRIDGE_PROTOCOL_VERSION,
      type: "web.auth_state",
      authenticated: true,
    });
  });

  test("ignores invalid payload", () => {
    expect(parseBridgeEventFromWeb("{invalid json")).toBeNull();
    expect(
      parseBridgeEventFromWeb(
        JSON.stringify({
          version: BRIDGE_PROTOCOL_VERSION,
          type: "web.unknown",
        })
      )
    ).toBeNull();
  });

  test("ignores payload with unsupported version", () => {
    expect(
      parseBridgeEventFromWeb(
        JSON.stringify({
          version: 99,
          type: "web.auth_state",
          authenticated: true,
        })
      )
    ).toBeNull();
  });

  test("serializes native event with explicit version and type", () => {
    const payload = createNativeLifecycleEvent("active");

    expect(serializeBridgeEventFromNative(payload)).toBe(
      JSON.stringify({
        version: BRIDGE_PROTOCOL_VERSION,
        type: "native.lifecycle",
        state: "active",
      })
    );
  });
});
