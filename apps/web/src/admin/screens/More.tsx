import { useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { api } from '../api';
import { Submit, Title, useFeedback } from '../ui';
import { PasswordField } from './Auth';

export function More({ onSignOut }: { onSignOut: () => void }) {
  const { say, fail } = useFeedback();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Title>More</Title>
      <ul className="a-list">
        <li>
          <Link className="a-item" href="/enquiries">
            Enquiries from the website
          </Link>
        </li>
        <li>
          <Link className="a-item" href="/galleries">
            Photo galleries
          </Link>
        </li>
        <li>
          <Link className="a-item" href="/settings">
            Studio details and about page
          </Link>
        </li>
        <li>
          <Link className="a-item" href="/payments">
            Payments and bookings
          </Link>
        </li>
        <li>
          <Link className="a-item" href="/testimonials">
            Testimonials
          </Link>
        </li>
        <li>
          <Link className="a-item" href="/account">
            Password
          </Link>
        </li>
        <li>
          <a className="a-item" href="/" target="_blank" rel="noopener">
            Open the website
          </a>
        </li>
      </ul>
      <h2 className="a-subtitle">The website</h2>
      <p className="muted">
        Saving already updates the site. Use this only if a change has not appeared after 10 minutes.
      </p>
      <div className="a-row">
        <button
          type="button"
          className="btn btn--ghost"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api('POST', '/rebuild');
              say('Started. The site updates in about 2 minutes.');
            } catch (err) {
              fail(err);
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? 'Starting…' : 'Update the site now'}
        </button>
        <button type="button" className="btn btn--ghost" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    </>
  );
}

export function Account({ email }: { email: string }) {
  const { say, fail } = useFeedback();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('POST', '/auth/change-password', { currentPassword: current, newPassword: next });
      setCurrent('');
      setNext('');
      say('Password changed. Other devices are signed out.');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Title>Password</Title>
      <p className="muted">Signed in as {email}</p>
      <form onSubmit={submit}>
        <input type="email" autoComplete="username" value={email} readOnly hidden />
        <PasswordField
          label="Current password"
          value={current}
          onChange={setCurrent}
          autoComplete="current-password"
        />
        <PasswordField
          label="New password"
          value={next}
          onChange={setNext}
          autoComplete="new-password"
          strength
        />
        <Submit busy={busy}>Change password</Submit>
      </form>
    </>
  );
}
