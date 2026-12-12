import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Shared health records: keep them out of search engines and don't leak the
// link to other sites through the Referer header.
export const metadata: Metadata = {
  title: 'Shared health records',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function ShareLayout({ children }: { children: ReactNode }) {
  return children;
}
