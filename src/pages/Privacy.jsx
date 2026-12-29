import { Link } from 'react-router-dom';
import SiteHeader from '../components/SiteHeader';
import { EMERGENCY_HREF, EMERGENCY_NUMBER } from '../lib/config';

export default function Privacy() {
  return (
    <div className="home-page privacy-page">
      <SiteHeader theme="light" />
      <main className="container privacy__inner">
        <h1>Privacy</h1>
        <p>
          SoteriaER is made to help you find a hospital after a road crash. It is
          built to collect as little as possible.
        </p>

        <h2>Your location</h2>
        <p>
          If you tap “Find a hospital now” or “Use my location”, your device
          location is used only to sort hospitals by distance. If you choose an
          area instead, only that area is used. You can search without an account.
        </p>

        <h2>Hospital alerts</h2>
        <p>
          An alert sends the hospital a short note you write, such as “arriving in
          15 minutes”. Please do not include names or private details. An alert
          does not reserve a bed.
        </p>

        <h2>Hospital status</h2>
        <p>
          Hospital statuses are reported by hospital staff. SoteriaER shows when
          each status was last updated and marks old updates as unconfirmed.
          Always call the hospital before you travel.
        </p>

        <h2>Accounts and roles</h2>
        <p>
          Public emergency search works without an account. Optional accounts are
          available for patients, doctors, hospitals and platform administrators.
          Patients can book virtual consultations and keep a health profile; doctors
          upload credentials for verification; hospitals register for verification and
          invite their doctors. Emergency consultations are free and are never blocked
          by payment, commission or donation.
        </p>

        <h2>What we collect and why</h2>
        <p>
          We collect your name, email, phone number and account type. Patients may add
          date of birth, blood group and medical history. Doctors provide professional
          details and a credential PDF. Hospitals provide a name, phone number and map
          location. Payments are processed by Paystack; SoteriaER does not store card
          details. We use this information to provide the service, verify clinicians
          and hospitals, process bookings and payments, prevent fraud and meet legal
          obligations.
        </p>

        <h2>Consent and Nigeria Data Protection Act</h2>
        <p>
          We process personal data in line with the Nigeria Data Protection Act (NDPA).
          Creating an account requires your consent to this notice. You can withdraw
          consent or ask for access, correction or deletion of your data by contacting
          the SoteriaER privacy contact. Some records, such as payment and audit
          records, may be retained where the law requires it.
        </p>

        <h2>How we protect health and credential data</h2>
        <p>
          Consultation notes and medical history are encrypted on our servers using
          AES-256-GCM before storage. Doctor credential PDFs are validated, encrypted
          at rest and kept in private storage; only the doctor and Soteria platform
          administrators can retrieve them. Access is role-based: patients see only
          their own appointments and notes, doctors see only their own patients,
          hospitals see only their own doctors and bookings, and administrators use an
          audited admin log. We do not sell personal data.
        </p>

        <h2>Sharing</h2>
        <p>
          Your doctor receives the information needed for your consultation. Paystack
          receives payment details to process fees and refunds. We may disclose data
          where required by law or to investigate abuse or complaints. Donations are
          optional, added on top of the consultation fee (2%) and allocated to the cause
          you choose.
        </p>

        <h2>Retention and your choices</h2>
        <p>
          We keep your account and consultation records while your account is active
          and as required for legal, accounting and dispute purposes. You can cancel
          appointments (paid ones are refunded in full before completion), update your
          profile, and report privacy concerns from your dashboard.
        </p>

        <p className="privacy__back">
          <Link to="/">Back to hospital search</Link>
          {' · '}
          <a href={EMERGENCY_HREF}>Emergency? Call {EMERGENCY_NUMBER}</a>
        </p>
      </main>
    </div>
  );
}
