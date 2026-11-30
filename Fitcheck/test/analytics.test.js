const test = require("node:test");
const assert = require("node:assert/strict");
const { createAnalytics } = require("../services/analytics");

test("sends a normalized GA4 Measurement Protocol event", async () => {
  let request;
  const entries = [];
  const analytics = createAnalytics({
    measurementId: " G-TEST123 ",
    apiSecret: " test-secret ",
    clientId: "server-client-id",
    httpClient: {
      post: async (...args) => { request = args; },
    },
    logger: {
      logServiceCall: async (service, operation, call) => {
        const startedAt = Date.now();
        try {
          const result = await call();
          entries.push({ service, operation, status: "ok", durationMs: Date.now() - startedAt });
          return result;
        } catch (error) {
          entries.push({ service, operation, status: "error", durationMs: Date.now() - startedAt });
          throw error;
        }
      },
    },
  });

  await analytics.trackEvent("Gemini API Call");

  assert.equal(request[0], "https://www.google-analytics.com/mp/collect?measurement_id=G-TEST123&api_secret=test-secret");
  assert.deepEqual(request[1], {
    client_id: "server-client-id",
    events: [{ name: "gemini_api_call" }],
  });
  assert.deepEqual(request[2], { timeout: 2000 });
  assert.deepEqual(entries.map(({ service, operation, status }) => [service, operation, status]), [
    ["Google Analytics", "measurement_protocol.collect", "ok"],
  ]);
});

test("does not send events when GA4 is not configured", async () => {
  let requestSent = false;
  const analytics = createAnalytics({
    httpClient: { post: async () => { requestSent = true; } },
  });

  await analytics.trackEvent("Gemini API Call");

  assert.equal(requestSent, false);
});

test("requires both GA4 configuration values", () => {
  assert.throws(
    () => createAnalytics({ measurementId: "G-TEST123" }),
    /GA_MEASUREMENT_ID and GA_API_SECRET must be configured together/,
  );
  assert.throws(
    () => createAnalytics({ apiSecret: "test-secret" }),
    /GA_MEASUREMENT_ID and GA_API_SECRET must be configured together/,
  );
});

test("reports Measurement Protocol errors without rejecting the event call", async () => {
  const failures = [];
  const entries = [];
  const analytics = createAnalytics({
    measurementId: "G-TEST123",
    apiSecret: "test-secret",
    httpClient: { post: async () => { throw new Error("network unavailable"); } },
    logger: {
      logServiceCall: async (service, operation, call) => {
        const startedAt = Date.now();
        try {
          return await call();
        } catch (error) {
          entries.push({ service, operation, status: "error", durationMs: Date.now() - startedAt });
          throw error;
        }
      },
    },
    onError: (error) => failures.push(error),
  });

  await assert.doesNotReject(analytics.trackEvent("Gemini API Call"));
  assert.equal(failures.length, 1);
  assert.equal(failures[0].message, "network unavailable");
  assert.deepEqual(entries.map(({ service, operation, status }) => [service, operation, status]), [
    ["Google Analytics", "measurement_protocol.collect", "error"],
  ]);
});
