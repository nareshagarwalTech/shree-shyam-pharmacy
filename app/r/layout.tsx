import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Personal invite links: keep them out of search engines.
export const metadata: Metadata = {
  title: 'You are invited · Kit by Shree Shyam Pharmacy',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function InviteLayout({ children }: { children: ReactNode }) {
  return children;
}
