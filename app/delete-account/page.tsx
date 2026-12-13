import type { Metadata } from 'next';

import LegalPage from '@/components/LegalPage';
import { PHARMACY_INFO } from '@/lib/constants';

export const metadata: Metadata = {
  title: `Delete your account | ${PHARMACY_INFO.name}`,
  description: `How to delete your ${PHARMACY_INFO.name} app account and what happens to your data.`,
};

export default function DeleteAccountPage() {
  const waText = encodeURIComponent('Please delete my Shree Shyam Pharmacy app account. My registered mobile number is: ');
  return (
    <LegalPage title="Delete your account" updated="12 December 2026">
      <p>You can delete your {PHARMACY_INFO.name} app account at any time.</p>

      <h2>In the app</h2>
      <ul>
        <li>Open the app and go to Account.</li>
        <li>Tap Delete account at the bottom and confirm.</li>
      </ul>
      <p>If you have an order that is still being prepared or delivered, finish or cancel it first.</p>

      <h2>Without the app</h2>
      <p>
        Send us a request from the mobile number you signed up with, on{' '}
        <a className="text-emerald-700 underline" href={`https://wa.me/${PHARMACY_INFO.whatsapp}?text=${waText}`}>WhatsApp</a>{' '}
        or by email to <a className="text-emerald-700 underline" href={`mailto:${PHARMACY_INFO.email}`}>{PHARMACY_INFO.email}</a>.
        We confirm it is you, then delete the account within 7 days.
      </p>

      <h2>What is deleted</h2>
      <ul>
        <li>Your profile: name, mobile number and address.</li>
        <li>Your health locker records and their files, reminders, dose history and family members.</li>
        <li>Your share links (they stop working at once), push tokens and notification settings.</li>
      </ul>

      <h2>What we keep</h2>
      <p>
        Past orders and the prescriptions attached to them are pharmacy sale records that drug laws require us to keep.
        They are kept, no longer linked to any account, for the required period and then deleted.
      </p>
    </LegalPage>
  );
}
