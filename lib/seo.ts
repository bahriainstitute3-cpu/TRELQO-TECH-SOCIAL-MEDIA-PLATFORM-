import type { Metadata } from 'next';

// Har page ka title aur meta description yahan se badlein.
export const SEO: Record<string, { title: string; description: string; index: boolean }> = {
  '/': { title: 'Qlipzagram — Social, Marketplace & Services', description: 'Qlipzagram is one place to connect with people, watch reels, buy and sell, and find jobs and services.', index: true },
  '/explore': { title: 'Explore | Qlipzagram', description: 'Discover trending posts, creators and new ideas on Qlipzagram.', index: true },
  '/reels': { title: 'Reels | Qlipzagram', description: 'Watch and share short videos from creators on Qlipzagram.', index: true },
  '/marketplace': { title: 'Marketplace | Qlipzagram', description: 'Buy and sell products on the Qlipzagram marketplace and contact sellers directly.', index: true },
  '/jobs': { title: 'Jobs | Qlipzagram', description: 'Find job openings and hire people through Qlipzagram Jobs.', index: true },
  '/communities': { title: 'Communities | Qlipzagram', description: 'Join communities on Qlipzagram and connect with people who share your interests.', index: true },
  '/leaderboard': { title: 'Leaderboard | Qlipzagram', description: 'See the top members and creators on the Qlipzagram leaderboard.', index: true },
  '/rewards': { title: 'Rewards Hub | Qlipzagram', description: 'Earn coins and unlock profile rewards in the Qlipzagram Rewards Hub.', index: true },
  '/verified': { title: 'Verification | Qlipzagram', description: 'Learn about verification badges and apply for one on Qlipzagram.', index: true },
  '/support': { title: 'Support | Qlipzagram', description: 'Get help with your Qlipzagram account and report a problem.', index: true },
  '/search': { title: 'Search | Qlipzagram', description: 'Search people, posts, products and jobs on Qlipzagram.', index: false },
  '/profile': { title: 'Profile | Qlipzagram', description: 'View a member profile, posts and reels on Qlipzagram.', index: false },
  '/messages': { title: 'Inbox | Qlipzagram', description: 'Your private messages on Qlipzagram.', index: false },
  '/notifications': { title: 'Notifications | Qlipzagram', description: 'Your latest activity and alerts on Qlipzagram.', index: false },
  '/saved': { title: 'Saved | Qlipzagram', description: 'Posts and items you saved on Qlipzagram.', index: false },
  '/drafts': { title: 'Drafts | Qlipzagram', description: 'Your unpublished post drafts on Qlipzagram.', index: false },
  '/analytics': { title: 'Creator Analytics | Qlipzagram', description: 'Track how your Qlipzagram content is performing.', index: false },
  '/ads': { title: 'Ads Manager | Qlipzagram', description: 'Create and manage your ad campaigns on Qlipzagram.', index: false },
  '/settings': { title: 'Settings | Qlipzagram', description: 'Manage your Qlipzagram account, privacy and preferences.', index: false },
};

export const siteName = 'Qlipzagram';
// Apna asli domain NEXT_PUBLIC_APP_URL mein set karein (hosting ke environment variables mein).
export const siteUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, '')
  || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '');

export function pageMetadata(path: string): Metadata {
  const { title, description, index } = SEO[path];
  const url = path === '/' ? '/' : `${path}/`;
  return {
    title,
    description,
    ...(siteUrl ? { metadataBase: new URL(siteUrl), alternates: { canonical: url } } : {}),
    robots: { index, follow: index },
    openGraph: { title, description, siteName, type: 'website', ...(siteUrl ? { url, images: ['/pwa-icon.png'] } : {}) },
    twitter: { card: 'summary', title, description },
  };
}
