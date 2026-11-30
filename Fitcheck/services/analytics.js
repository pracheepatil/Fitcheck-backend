// Sends server-side events to Google Analytics 4 using the Measurement Protocol.
const { randomUUID } = require("node:crypto");
const axios = require("axios");
const { createLogger } = require("./logging");

const MEASUREMENT_PROTOCOL_URL = "https://www.google-analytics.com/mp/collect";
const EVENT_PARAMETERS = Object.freeze({
  outfit_upload_attempt: ["endpoint", "method"],
  outfit_upload_success: ["endpoint", "method", "status_code", "response_time_ms"],
  gemini_api_call: ["status", "response_time_ms", "endpoint"],
  api_error: ["endpoint", "method", "status_code", "response_time_ms", "error_type"],
});
const HTTP_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const API_ERROR_TYPES = new Set(["http_client_error", "http_server_error"]);
const SAFE_ENDPOINT_PATTERN = /^[A-Za-z0-9_/:{}.-]{1,160}$/;

function normalizeEventName(eventName) {
  if (typeof eventName !== "string" || !eventName.trim()) {
    throw new TypeError("Google Analytics event name is required");
  }
  let normalized = eventName.trim().toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  if (!/^[a-z]/.test(normalized)) normalized = `event_${normalized}`.slice(0, 40);
  return normalized;
}

function sanitizeEventParameters(eventName, parameters = {}) {
  const allowedParameters = EVENT_PARAMETERS[eventName];
  if (!allowedParameters) throw new TypeError(`Unsupported Google Analytics event: ${eventName}`);
  const safeParameters = { source: "backend" };

  for (const name of allowedParameters) {
    const value = parameters[name];
    if (value === undefined) continue;

    if (name === "endpoint" && typeof value === "string" && SAFE_ENDPOINT_PATTERN.test(value)) {
      safeParameters[name] = value;
    } else if (name === "method" && typeof value === "string" && HTTP_METHODS.has(value)) {
      safeParameters[name] = value;
    } else if (name === "status_code" && Number.isInteger(value) && value >= 100 && value <= 599) {
      safeParameters[name] = value;
    } else if (name === "response_time_ms" && Number.isFinite(value) && value >= 0) {
      safeParameters[name] = Math.round(value);
    } else if (name === "status" && (value === "success" || value === "error")) {
      safeParameters[name] = value;
    } else if (name === "error_type" && API_ERROR_TYPES.has(value)) {
      safeParameters[name] = value;
    }
  }

  return safeParameters;
}

function trackEventSafely(analytics, eventName, parameters) {
  if (!analytics || typeof analytics.trackEvent !== "function") return;
  const eventParameters = { ...parameters, source: "backend" };
  try {
    Promise.resolve(analytics.trackEvent(eventName, eventParameters)).catch((error) => {
      console.error("Google Analytics event tracking failed:", {
        eventName,
        errorName: error?.name || "Error",
      });
    });
  } catch (error) {
    console.error("Google Analytics event tracking failed:", {
      eventName,
      errorName: error?.name || "Error",
    });
  }
}

function isApiRequest(req) {
  return req.path === "/api" || req.path.startsWith("/api/") ||
    req.path === "/analyze" || req.path === "/getOutfitAnalysis";
}

function getApiEndpoint(req) {
  if (typeof req.route?.path === "string") {
    return `${req.baseUrl || ""}${req.route.path}` || "/";
  }
  return "/api/unmatched";
}

function createApiAnalyticsMiddleware(analytics) {
  return (req, res, next) => {
    const startedAt = Date.now();
    res.once("finish", () => {
      if (!isApiRequest(req) || res.statusCode < 400) return;
      trackEventSafely(analytics, "api_error", {
        endpoint: getApiEndpoint(req),
        method: req.method,
        status_code: res.statusCode,
        response_time_ms: Date.now() - startedAt,
        error_type: res.statusCode >= 500 ? "http_server_error" : "http_client_error",
      });
    });
    next();
  };
}

function createAnalytics({
  measurementId,
  apiSecret,
  httpClient = axios,
  clientId = randomUUID(),
  logger = createLogger({ projectId: process.env.GOOGLE_CLOUD_PROJECT }),
  onError = (error) => console.error("Google Analytics event tracking failed:", {
    errorName: error?.name || "Error",
    statusCode: error?.response?.status,
  }),
}) {
  const configuredMeasurementId = measurementId?.trim();
  const configuredApiSecret = apiSecret?.trim();
  if (Boolean(configuredMeasurementId) !== Boolean(configuredApiSecret)) {
    throw new Error("GA_MEASUREMENT_ID and GA_API_SECRET must be configured together");
  }

  async function trackEvent(eventName, parameters = {}) {
    if (!configuredMeasurementId) return;
    const normalizedEventName = normalizeEventName(eventName);
    const safeParameters = sanitizeEventParameters(normalizedEventName, parameters);
    const url = new URL(MEASUREMENT_PROTOCOL_URL);
    url.searchParams.set("measurement_id", configuredMeasurementId);
    url.searchParams.set("api_secret", configuredApiSecret);
    try {
      await logger.logServiceCall("Google Analytics", "measurement_protocol.collect", () =>
        httpClient.post(url.toString(), {
          client_id: clientId,
          events: [{ name: normalizedEventName, params: safeParameters }],
        }, { timeout: 2000 }),
      );
    } catch (error) {
      onError(error);
    }
  }

  return { trackEvent };
}

module.exports = {
  createAnalytics,
  normalizeEventName,
  sanitizeEventParameters,
  trackEventSafely,
  createApiAnalyticsMiddleware,
};
