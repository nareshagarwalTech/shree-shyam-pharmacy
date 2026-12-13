import Link from 'next/link';
import type { ReactNode } from 'react';

import { PHARMACY_INFO } from '@/lib/constants';

/** Plain, readable shell for the privacy policy and account-deletion pages. */
export default function LegalPage({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-white text-gray-800">
      <div className="mx-auto max-w-2xl px-5 py-10">
        <Link href="/" className="text-sm font-medium text-emerald-700 hover:underline">
          {PHARMACY_INFO.name}
        </Link>
        <h1 className="mt-4 text-3xl font-bold text-gray-900">{title}</h1>
        <p className="mt-1 text-sm text-gray-500">Last updated {updated}</p>
        <div className="mt-8 space-y-6 leading-relaxed [&_h2]:mt-8 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-gray-900 [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
          {children}
        </div>
        <footer className="mt-12 border-t pt-6 text-sm text-gray-500">
          {PHARMACY_INFO.name}, {PHARMACY_INFO.address}. {PHARMACY_INFO.licenseNumber}.
        </footer>
      </div>
    </main>
  );
}
