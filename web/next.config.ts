import { withSentryConfig } from "@sentry/nextjs";
import type { NextConfig } from "next";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Pin Turbopack's workspace root to web/. The repo root used to carry its
// own package.json + node_modules, which made Turbopack walk up from web/,
// resolve against the parent's node_modules and fail to find tailwindcss.
// The root no longer has one, but any stray lockfile/package.json above
// web/ would bring the problem back — keep the pin. __dirname isn't reliably defined when Next loads .ts
// configs as ESM, so derive from import.meta.url.
//
// Do NOT also set `outputFileTracingRoot` here — on Vercel (Root Directory
// = web/) it confuses the build adapter into looking for the routes
// manifest at /vercel/path0/.next/ instead of /vercel/path0/web/.next/
// and the deploy fails with ENOENT.
const here = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  // Self-contained server bundle for the local Docker image (web/Dockerfile).
  // Vercel ignores this. It is unrelated to `outputFileTracingRoot` (see above).
  output: "standalone",
  turbopack: {
    root: here,
  },
  // exceljs is a large CommonJS library used only by the invoice-export route
  // handler. Letting Next bundle it into the server build breaks `next build`;
  // keep it an external runtime require resolved from node_modules.
  serverExternalPackages: ["exceljs"],
};

export default withSentryConfig(nextConfig, {
  // For all available options, see:
  // https://www.npmjs.com/package/@sentry/webpack-plugin#options

  org: "stock-invoicing-approval-app",

  project: "sentry-cobalt-bridge",

  // Only print logs for uploading source maps in CI
  silent: !process.env.CI,

  // For all available options, see:
  // https://docs.sentry.io/platforms/javascript/guides/nextjs/manual-setup/

  // Upload a larger set of source maps for prettier stack traces (increases build time)
  widenClientFileUpload: true,

  // Route browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers.
  // This can increase your server load as well as your hosting bill.
  // Note: Check that the configured route will not match with your Next.js middleware, otherwise reporting of client-
  // side errors will fail.
  tunnelRoute: "/monitoring",

  webpack: {
    // Enables automatic instrumentation of Vercel Cron Monitors. (Does not yet work with App Router route handlers.)
    // See the following for more information:
    // https://docs.sentry.io/product/crons/
    // https://vercel.com/docs/cron-jobs
    automaticVercelMonitors: true,

    // Tree-shaking options for reducing bundle size
    treeshake: {
      // Automatically tree-shake Sentry logger statements to reduce bundle size
      removeDebugLogging: true,
    },
  },
});
