// Sends server-side events to Google Analytics 4 using the Measurement Protocol.
const { randomUUID } = require("node:crypto");
const axios = require("axios");
const { createLogger } = require("./logging");

const MEASUREMENT_PROTOCOL_URL = "https://www.google-analytics.com/mp/collect";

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

  async function trackEvent(eventName) {
    if (!configuredMeasurementId) return;
    const url = new URL(MEASUREMENT_PROTOCOL_URL);
    url.searchParams.set("measurement_id", configuredMeasurementId);
    url.searchParams.set("api_secret", configuredApiSecret);
    try {
      await logger.logServiceCall("Google Analytics", "measurement_protocol.collect", () =>
        httpClient.post(url.toString(), {
          client_id: clientId,
          events: [{ name: normalizeEventName(eventName) }],
        }, { timeout: 2000 }),
      );
    } catch (error) {
      onError(error);
    }
  }

  return { trackEvent };
}

module.exports = { createAnalytics, normalizeEventName };
