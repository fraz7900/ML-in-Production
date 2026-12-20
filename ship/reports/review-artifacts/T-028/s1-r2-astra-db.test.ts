// Insert inside the backend integration describe in services/backend/src/backend.test.ts.
// Run YAARIAN_DB_TESTS=1 vitest run src/backend.test.ts -t F-T-028-201 in that workspace.
  it("F-T-028-201 rejects a client revision without mutating settings", async () => {
    const me = await user();
    const path = "/v1/me/call-settings";
    const before = (await send("GET", path, me)).json();
    const response = await send("PUT", path, me, {
      receiveCalls: !before.receiveCalls, quietHours: null, revision: 7,
    });
    const after = (await send("GET", path, me)).json();
    expect({ status: response.statusCode, body: response.json(), after }).toEqual({
      status: 400, body: { error: "invalid_request" }, after: before,
    });
  });
