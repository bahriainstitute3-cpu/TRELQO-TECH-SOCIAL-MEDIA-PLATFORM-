/** @type {import('next').NextConfig} */
export default phase => ({
  output: 'export',
  // Keep the development cache separate from build and export output so a
  // running dev server cannot serve stale chunk manifests after a build.
  distDir: phase === 'phase-production-build' ? '.next-build' : '.next-dev',
  trailingSlash: true,
  devIndicators: false,
});
