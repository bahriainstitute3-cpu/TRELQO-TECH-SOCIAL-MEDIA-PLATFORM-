import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Admin Dashboard',
  description: 'Internal dashboard for running Qlipzagram.',
  alternates: { canonical: '/admin/dashboard/' },
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
