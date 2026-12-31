import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Business',
  description: 'Manage your listings and customer requests on Qlipzagram.',
  alternates: { canonical: '/business/' },
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
