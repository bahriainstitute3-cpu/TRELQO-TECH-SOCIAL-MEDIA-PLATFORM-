/** @type {import('next').NextConfig} */
export default {
  output: 'export',
  // Keep production builds separate from the .next directory used by next dev.
  // This avoids chunk corruption when a local dev server is running during a build.
  distDir: process.env.NODE_ENV === 'production' ? '.next-build' : '.next',
  trailingSlash: true,
  devIndicators: false,
};
