import { useState, type FormEvent, type ReactNode } from 'react';
import { PASSWORD_MIN, passwordStrength } from '@studio/shared';
import { api, errorText } from '../api';
import { Field } from '../ui';

export type Brand = {
  studioName: string;
  /** The studio photograph beside the form, with its focus point. */
  cover: { src: string; srcset: string; x: number; y: number } | null;
};

/** Photograph on one side (on top on phones), the form on the other. */
function AuthLayout({ studioName, cover, children }: Brand & { children: ReactNode }) {
  return (
    <div className="a-login">
      <div className="a-login__photo" aria-hidden="true">
        {cover && (
          <img
            src={cover.src}
            srcSet={cover.srcset}
            sizes="(min-width: 900px) 56vw, 100vw"
            alt=""
            style={{ objectPosition: `${cover.x * 100}% ${cover.y * 100}%` }}
          />
        )}
        <span className="a-login__brackets" />
      </div>
      <main className="a-main a-auth">
        <p className="a-login__word">{studioName}</p>
        {children}
      </main>
    </div>
  );
}

export function Login({ onSignedIn, ...brand }: Brand & { onSignedIn: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [forgot, setForgot] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (forgot) {
        await api('POST', '/auth/password-reset/request', { email });
        setMessage('If that email has an account, a reset link is on its way. It works for 30 minutes.');
      } else {
        await api('POST', '/auth/login', { email, password });
        onSignedIn();
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout {...brand}>
      <h1 className="a-title">{forgot ? 'Reset your password' : 'Welcome back'}</h1>
      <form onSubmit={submit}>
        <Field label="Email">
          {(p) => (
            <input
              {...p}
              type="email"
              name="email"
              autoComplete="username"
              autoCapitalize="none"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        {!forgot && (
          <PasswordField
            label="Password"
            value={password}
            onChange={setPassword}
            autoComplete="current-password"
          />
        )}
        {error && (
          <p className="a-error" role="alert">
            {error}
          </p>
        )}
        {message && <p role="status">{message}</p>}
        <button type="submit" className="btn" disabled={busy}>
          {busy ? 'One moment…' : forgot ? 'Email me a reset link' : 'Sign in'}
        </button>
      </form>
      <button
        type="button"
        className="a-link"
        onClick={() => {
          setForgot(!forgot);
          setError('');
          setMessage('');
        }}
      >
        {forgot ? 'Back to sign in' : 'Forgot your password?'}
      </button>
    </AuthLayout>
  );
}

export function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  strength,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
  strength?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const meter = strength && value ? passwordStrength(value) : null;
  const hint = !strength
    ? undefined
    : meter
      ? `${meter.label}. ${meter.hint}`
      : `At least ${PASSWORD_MIN} characters. A few random words work well.`;
  return (
    <Field label={label} hint={hint}>
      {(p) => (
        <>
          <div className="a-password">
            <input
              {...p}
              type={shown ? 'text' : 'password'}
              autoComplete={autoComplete}
              autoCapitalize="none"
              spellCheck={false}
              required
              minLength={strength ? PASSWORD_MIN : undefined}
              value={value}
              onChange={(e) => onChange(e.target.value)}
            />
            <button type="button" className="a-small" aria-pressed={shown} onClick={() => setShown(!shown)}>
              Show
            </button>
          </div>
          {meter && (
            <meter
              className="a-meter"
              min={0}
              max={3}
              low={1.5}
              high={2}
              optimum={3}
              value={meter.score}
              aria-hidden="true"
            />
          )}
        </>
      )}
    </Field>
  );
}

export function ResetPassword({ onDone, ...brand }: Brand & { onDone: () => void }) {
  const [token] = useState(() => new URLSearchParams(location.search).get('token') ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(
    token ? '' : 'This link is incomplete. Ask for a new one from the sign-in screen.',
  );
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('POST', '/auth/password-reset/confirm', { token, newPassword: password });
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout {...brand}>
      <h1 className="a-title">Choose a new password</h1>
      {done ? (
        <>
          <p role="status">Your password is changed. Sign in with the new one.</p>
          <button type="button" className="btn" onClick={onDone}>
            Go to sign in
          </button>
        </>
      ) : (
        <form onSubmit={submit}>
          <PasswordField
            label="New password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            strength
          />
          {error && (
            <p className="a-error" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn" disabled={busy || !token}>
            {busy ? 'Saving…' : 'Change password'}
          </button>
          <button type="button" className="a-link" onClick={onDone}>
            Back to sign in
          </button>
        </form>
      )}
    </AuthLayout>
  );
}
