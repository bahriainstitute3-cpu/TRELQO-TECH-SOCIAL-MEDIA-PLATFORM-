import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Admin Sign In',
  description: 'Sign in for the Qlipzagram team.',
  alternates: { canonical: '/admin/login/' },
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
