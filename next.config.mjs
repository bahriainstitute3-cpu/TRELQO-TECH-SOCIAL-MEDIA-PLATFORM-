/** @type {import('next').NextConfig} */

// Link-preview crawlers. Sirf inko profile ka meta HTML milta hai; users ko normal app.
const CRAWLERS = '.*(facebookexternalhit|Facebot|meta-externalagent|WhatsApp|TelegramBot|Twitterbot|LinkedInBot|Slackbot|Discordbot|SkypeUriPreview|Pinterest|redditbot|vkShare|Viber|Snapchat).*';

export default phase => ({
  // Keep the development cache separate from build output so a
  // running dev server cannot serve stale chunk manifests after a build.
  distDir: phase === 'phase-development-server' ? '.next-dev' : '.next-build',
  trailingSlash: true,
  devIndicators: false,
  async rewrites() {
    return {
      beforeFiles: ['/', '/profile'].map(source => ({
        source,
        has: [
          { type: 'query', key: 'user', value: '(?<id>[0-9a-fA-F-]{36})' },
          { type: 'header', key: 'user-agent', value: CRAWLERS },
          ...(source === '/' ? [{ type: 'query', key: 'view', value: '/profile' }] : []),
        ],
        destination: '/api/profile-og/?id=:id',
      })),
    };
  },
});
