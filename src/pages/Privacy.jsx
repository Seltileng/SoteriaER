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

        <h2>Accounts</h2>
        <p>
          Only hospital staff and admins need accounts, to update their hospital’s
          status. The public search needs no account and no personal details.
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
