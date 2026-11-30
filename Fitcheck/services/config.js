// Wires Firebase, Gemini/ADK analyzers, Firestore storage, and Cloud Logging from environment variables.
const { initializeApp, applicationDefault } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { createAnalyzer, createStyleMentor } = require("./gemini");
const { createOutfitStore } = require("./outfits");
const { createLogger } = require("./logging");
const { createAnalytics } = require("./analytics");

// Returns shared services injected into controllers and routes.
function createDependencies(env) {
  // Required env vars for Firebase, Storage, and Gemini Developer API (not Vertex).
  for (const name of ["GOOGLE_CLOUD_PROJECT", "FIREBASE_STORAGE_BUCKET", "GEMINI_API_KEY", "GEMINI_MODEL"]) {
    if (!env[name]) throw new Error(`${name} is required`);
  }
  if (env.GOOGLE_GENAI_USE_VERTEXAI === "true" || env.GOOGLE_GENAI_USE_VERTEXAI === "1") {
    throw new Error("GOOGLE_GENAI_USE_VERTEXAI must be disabled when using the Gemini API");
  }
  // Firebase Admin uses Application Default Credentials (gcloud or Cloud Run service account).
  const app = initializeApp({
    credential: applicationDefault(),
    projectId: env.GOOGLE_CLOUD_PROJECT,
    storageBucket: env.FIREBASE_STORAGE_BUCKET,
  });
  const logger = createLogger({ projectId: env.GOOGLE_CLOUD_PROJECT });
  const analytics = createAnalytics({
    measurementId: env.GA_MEASUREMENT_ID,
    apiSecret: env.GA_API_SECRET,
    logger,
  });
  return {
    auth: getAuth(app),
    logger,
    analytics,
    analyze: createAnalyzer(env.GEMINI_MODEL, env.GEMINI_API_KEY, undefined, logger, analytics), // Gemini + ADK outfit analysis
    styleMentor: createStyleMentor(env.GEMINI_MODEL, env.GEMINI_API_KEY, undefined, logger, analytics), // On-demand tips (not saved)
    store: createOutfitStore(getFirestore(app), getStorage(app).bucket()),
  };
}

module.exports = { createDependencies };
