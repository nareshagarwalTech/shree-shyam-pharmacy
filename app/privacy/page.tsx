import type { Metadata } from 'next';

import LegalPage from '@/components/LegalPage';
import { PHARMACY_INFO } from '@/lib/constants';

export const metadata: Metadata = {
  title: `Privacy policy | ${PHARMACY_INFO.name}`,
  description: `How ${PHARMACY_INFO.name} and its customer app collect, use and protect your information.`,
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy" updated="12 December 2026">
      <p>
        This policy covers the {PHARMACY_INFO.name} customer app and this website. {PHARMACY_INFO.name} (&quot;we&quot;) is
        a licensed retail pharmacy in Ameerpet, Hyderabad. We collect only what we need to fill your orders and run
        the features you choose to use. We do not sell your information and we do not show ads.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>Your mobile number, used to sign you in with a one-time code.</li>
        <li>Your name, delivery address and any landmark you add.</li>
        <li>Orders: the medicines you ask for, prescriptions you upload, prices, payment status and the UPI reference you enter. We do not see or store your UPI PIN or bank details; payment happens in your UPI app.</li>
        <li>Health locker: prescriptions, lab reports and other records you choose to save, with any notes you add.</li>
        <li>Medicine reminders: medicine names, times, tablet counts and whether you marked a dose taken or skipped.</li>
        <li>Family members you add: their name, relation and, if you enter it, year of birth.</li>
        <li>A push notification token for your phone, and whether you want order and offer notifications.</li>
        <li>Share links you create: which records they include, when they expire and how often they were opened.</li>
      </ul>
      <p>We do not collect your location, contacts or advertising ID, and the app has no third-party analytics or ad trackers.</p>

      <h2>How we use it</h2>
      <ul>
        <li>To prepare, price, deliver and support your orders, and to check prescriptions as the law requires.</li>
        <li>To show you your records and reminders, and to send the notifications you switch on.</li>
        <li>To send offers only if you turn on offer notifications. You can turn them off at any time in the app.</li>
      </ul>

      <h2>Who can see it</h2>
      <ul>
        <li>Our pharmacists and staff see your orders and the prescriptions attached to them. They do not see your health locker or reminders.</li>
        <li>Anyone you send a share link to can see the records in that link until it expires or you turn it off. A link can be protected with a PIN.</li>
        <li>Our service providers process data for us: Supabase (database, sign-in and file storage), Vercel (website hosting), an SMS provider (sign-in codes), and Expo, Google Firebase and Apple (push notifications).</li>
        <li>We share information with authorities only when the law requires it.</li>
      </ul>

      <h2>How we protect it</h2>
      <p>
        Data travels over encrypted connections. Each customer can read only their own data, and uploaded files are
        private and opened through short-lived links. Share links use long random codes and lock after repeated wrong PINs.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep your account data until you delete your account. Order records and the prescriptions attached to
        orders are pharmacy sale records, which we must keep for the period set by drug laws, so they stay after
        your account is deleted, without being linked to an account.
      </p>

      <h2>Your choices and rights</h2>
      <ul>
        <li>You can view, edit and delete your records, reminders and family members in the app at any time.</li>
        <li>
          You can delete your account in the app (Account, then Delete account). See{' '}
          <a className="text-emerald-700 underline" href="/delete-account">how to delete your account</a>.
        </li>
        <li>Under India&apos;s Digital Personal Data Protection Act, 2023 you may ask us for a summary of your data, ask us to correct or erase it, and raise a grievance.</li>
      </ul>

      <h2>Children</h2>
      <p>The app is for adults. A parent or guardian can keep records and reminders for a child as a family member.</p>

      <h2>Contact and grievances</h2>
      <p>
        Grievance officer: {PHARMACY_INFO.pharmacistName}, {PHARMACY_INFO.name}, {PHARMACY_INFO.address}.
        Email <a className="text-emerald-700 underline" href={`mailto:${PHARMACY_INFO.email}`}>{PHARMACY_INFO.email}</a>{' '}
        or call {PHARMACY_INFO.phone}. We reply within 7 days.
      </p>

      <h2>Changes</h2>
      <p>If we change this policy we will update the date above and, for important changes, tell you in the app.</p>
    </LegalPage>
  );
}
