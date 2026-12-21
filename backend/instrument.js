const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const Sentry = require("@sentry/node");
const { nodeProfilingIntegration } = require("@sentry/profiling-node");

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || "development",
    integrations: [nodeProfilingIntegration()],
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.2 : 1.0,
    profileSessionSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
    profileLifecycle: "trace",
  });
}
