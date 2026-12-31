import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Confirm Your Account',
  description: 'Verify your email to finish setting up your Qlipzagram account.',
  alternates: { canonical: '/account-confirmation/' },
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
