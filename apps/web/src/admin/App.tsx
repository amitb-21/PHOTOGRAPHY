import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, Redirect, Route, Router, Switch, useLocation } from 'wouter';
import { api, onSignedOut } from './api';
import './admin.css';
import { FeedbackProvider } from './ui';
import { Login, ResetPassword } from './screens/Auth';
import { Categories } from './screens/Categories';
import { Films } from './screens/Films';
import { Account, More } from './screens/More';
import { Settings } from './screens/Settings';
import { NewStory, Stories, Story } from './screens/Stories';
import { Testimonials } from './screens/Testimonials';
import { uploads } from './upload/browser';
import { isActive, overallProgress } from './upload/queue';

const TABS = [
  { href: '/', label: 'Stories', match: /^\/($|stories)/ },
  { href: '/categories', label: 'Categories', match: /^\/categories/ },
  { href: '/films', label: 'Films', match: /^\/films/ },
  { href: '/more', label: 'More', match: /^\/(more|settings|testimonials|account)/ },
];

function Nav() {
  const [location] = useLocation();
  const items = useSyncExternalStore(uploads.subscribe, uploads.getSnapshot);
  const active = items.filter(isActive);
  const { done, total } = overallProgress(items);
  const storyId = active[0]?.storyId;
  return (
    <div className="a-bottom">
      {active.length > 0 && (
        <Link className="a-uploading" href={storyId ? `/stories/${storyId}` : '/settings'}>
          Uploading photos: {done} of {total} done
        </Link>
      )}
      <nav className="a-tabs" aria-label="Dashboard">
        {TABS.map((t) => (
          <Link key={t.href} href={t.href} aria-current={t.match.test(location) ? 'page' : undefined}>
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function Screens({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  return (
    <>
      <main className="a-main" id="main">
        <Switch>
          <Route path="/" component={Stories} />
          <Route path="/stories/new" component={NewStory} />
          <Route path="/stories/:id">{({ id }) => <Story key={id} id={id!} />}</Route>
          <Route path="/categories" component={Categories} />
          <Route path="/films" component={Films} />
          <Route path="/testimonials" component={Testimonials} />
          <Route path="/settings" component={Settings} />
          <Route path="/account">
            <Account email={email} />
          </Route>
          <Route path="/more">
            <More onSignOut={onSignOut} />
          </Route>
          <Route>
            <Redirect to="/" replace />
          </Route>
        </Switch>
      </main>
      <Nav />
    </>
  );
}

function Gate() {
  const [location, navigate] = useLocation();
  // undefined: still asking the server
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const check = () =>
    api<{ email: string }>('GET', '/auth/me')
      .then((me) => setEmail(me.email))
      .catch(() => setEmail(null));

  useEffect(() => {
    void check();
    return onSignedOut(() => setEmail(null));
  }, []);

  // Closing the tab would lose queued photos.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (uploads.getSnapshot().some(isActive)) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  if (location === '/reset') return <ResetPassword onDone={() => navigate('/', { replace: true })} />;
  if (email === undefined)
    return (
      <p className="a-main muted" role="status">
        Loading…
      </p>
    );
  if (email === null) return <Login onSignedIn={check} />;
  return (
    <Screens
      email={email}
      onSignOut={async () => {
        await api('POST', '/auth/logout').catch(() => {});
        uploads.cancelAll();
        sessionStorage.clear();
        setEmail(null);
        navigate('/', { replace: true });
      }}
    />
  );
}

export default function App() {
  return (
    <Router base="/admin">
      <FeedbackProvider>
        <Gate />
      </FeedbackProvider>
    </Router>
  );
}
