const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const {
  createAnalytics,
  createApiAnalyticsMiddleware,
  trackEventSafely,
} = require("../services/analytics");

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

  await analytics.trackEvent("Gemini API Call", {
    status: "success",
    response_time_ms: 37,
    endpoint: "/api/analyze",
    source: "client",
    password: "must-not-be-sent",
    image: "sensitive-image-data",
  });

  assert.equal(request[0], "https://www.google-analytics.com/mp/collect?measurement_id=G-TEST123&api_secret=test-secret");
  assert.deepEqual(request[1], {
    client_id: "server-client-id",
    events: [{
      name: "gemini_api_call",
      params: {
        status: "success",
        response_time_ms: 37,
        endpoint: "/api/analyze",
        source: "backend",
      },
    }],
  });
  assert.equal(JSON.stringify(request[1]).includes("must-not-be-sent"), false);
  assert.equal(JSON.stringify(request[1]).includes("sensitive-image-data"), false);
  assert.deepEqual(request[2], { timeout: 2000 });
  assert.deepEqual(entries.map(({ service, operation, status }) => [service, operation, status]), [
    ["Google Analytics", "measurement_protocol.collect", "ok"],
  ]);
});

test("sends only the four supported GA4 events and their safe parameters", async () => {
  const requests = [];
  const analytics = createAnalytics({
    measurementId: "G-TEST123",
    apiSecret: "test-secret",
    clientId: "server-client-id",
    httpClient: { post: async (_url, payload) => requests.push(payload) },
    logger: { logServiceCall: async (_service, _operation, send) => send() },
  });
  const common = {
    endpoint: "/api/analyze",
    method: "POST",
    status_code: 201,
    response_time_ms: 125,
    error_type: "http_server_error",
    source: "frontend",
    email: "private@example.com",
    token: "firebase-token",
    api_key: "secret-key",
  };

  await analytics.trackEvent("outfit_upload_attempt", common);
  await analytics.trackEvent("outfit_upload_success", common);
  await analytics.trackEvent("gemini_api_call", {
    status: "error",
    response_time_ms: 80,
    endpoint: "/api/outfits/:outfitId/style-tips",
    prompt: "private prompt",
    image: "private image",
  });
  await analytics.trackEvent("api_error", common);

  assert.deepEqual(requests.map(({ events }) => events[0]), [
    { name: "outfit_upload_attempt", params: { endpoint: "/api/analyze", method: "POST", source: "backend" } },
    {
      name: "outfit_upload_success",
      params: {
        endpoint: "/api/analyze", method: "POST", status_code: 201,
        response_time_ms: 125, source: "backend",
      },
    },
    {
      name: "gemini_api_call",
      params: {
        status: "error", response_time_ms: 80,
        endpoint: "/api/outfits/:outfitId/style-tips", source: "backend",
      },
    },
    {
      name: "api_error",
      params: {
        endpoint: "/api/analyze", method: "POST", status_code: 201,
        response_time_ms: 125, error_type: "http_server_error", source: "backend",
      },
    },
  ]);
  assert.doesNotMatch(JSON.stringify(requests), /private@example\.com|firebase-token|secret-key|private prompt|private image/);
  await assert.rejects(analytics.trackEvent("unapproved_event"), /Unsupported Google Analytics event/);
});

test("api errors are tracked with route templates and no request data", () => {
  const events = [];
  const middleware = createApiAnalyticsMiddleware({
    trackEvent: (...args) => events.push(args),
  });
  const req = Object.assign(new EventEmitter(), {
    path: "/api/outfits/private-user-id",
    method: "GET",
    baseUrl: "/api",
    route: { path: "/outfits/:outfitId" },
  });
  const res = Object.assign(new EventEmitter(), { statusCode: 404 });

  middleware(req, res, () => {});
  res.emit("finish");

  assert.deepEqual(events, [[
    "api_error",
    {
      endpoint: "/api/outfits/:outfitId",
      method: "GET",
      status_code: 404,
      response_time_ms: events[0][1].response_time_ms,
      error_type: "http_client_error",
      source: "backend",
    },
  ]]);
  assert.equal(Number.isInteger(events[0][1].response_time_ms), true);
});

test("analytics tracking exceptions do not escape into API handling", async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    assert.doesNotThrow(() => trackEventSafely({
      trackEvent: async () => { throw new Error("network unavailable"); },
    }, "api_error", {}));
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    console.error = originalError;
  }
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
