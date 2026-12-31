import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Business Dashboard',
  description: 'Your Qlipzagram business listings, requests and overview in one place.',
  alternates: { canonical: '/business/dashboard/' },
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
