import { useEffect, useSyncExternalStore } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './queries';
import { flushSync } from 'react-dom';
import { Link, Redirect, Route, Router, Switch, useLocation } from 'wouter';
import { useStore } from '@nanostores/react';
import { api } from './api';
import { $session } from './session';
import { FeedbackProvider } from './ui';
import { Login, ResetPassword, type Brand } from './screens/Auth';
import { Addons } from './screens/Addons';
import { Calendar } from './screens/Calendar';
import { Categories } from './screens/Categories';
import { Dashboard } from './screens/Dashboard';
import { waitingCount, type Summary } from './screens/summary';
import { useResource } from './queries';
import { Dates } from './screens/Dates';
import { Enquiries } from './screens/Enquiries';
import { Films } from './screens/Films';
import { Galleries, GalleryScreen } from './screens/Galleries';
import { Ledger } from './screens/Ledger';
import { Account, More } from './screens/More';
import { Packages } from './screens/Packages';
import { BookingDetail } from './screens/BookingDetail';
import { Bookings } from './screens/Bookings';
import { NewBooking } from './screens/NewBooking';
import { PaymentSettings } from './screens/PaymentSettings';
import { QuoteRequests } from './screens/QuoteRequests';
import { Rules } from './screens/Rules';
import { Settings } from './screens/Settings';
import { NewStory, Stories, Story } from './screens/Stories';
import { Teams } from './screens/Teams';
import { Testimonials } from './screens/Testimonials';
import { uploads } from './upload/browser';
import { folderUpload } from './upload/gallery';
import { isActive, overallProgress } from '@studio/media';

const TABS = [
  { href: '/', label: 'Home', match: /^\/$/ },
  { href: '/stories', label: 'Stories', match: /^\/stories/ },
  { href: '/categories', label: 'Categories', match: /^\/categories/ },
  { href: '/films', label: 'Films', match: /^\/films/ },
  { href: '/calendar', label: 'Calendar', match: /^\/calendar/ },
  { href: '/bookings', label: 'Bookings', match: /^\/(bookings|quotes|ledger)/ },
  { href: '/packages', label: 'Packages', match: /^\/(packages|addons|teams|dates|pricing)/ },
  {
    href: '/more',
    label: 'More',
    match: /^\/(more|enquiries|galleries|settings|payments|testimonials|account)/,
  },
];

function Nav({ studioName }: { studioName: string }) {
  const [location] = useLocation();
  const items = useSyncExternalStore(uploads.subscribe, uploads.getSnapshot);
  const active = items.filter(isActive);
  const { done, total } = overallProgress(items);
  const storyId = active[0]?.storyId;
  const folder = useSyncExternalStore(folderUpload.subscribe, folderUpload.getSnapshot);
  // counted again on every screen change, so it follows what the owner just did
  const summary = useResource(['waiting'], () => api<Summary>('GET', '/waiting'));
  useEffect(() => {
    void summary.reload();
  }, [location]);
  const waiting = summary.data ? waitingCount(summary.data) : 0;
  return (
    <div className="a-bottom">
      {active.length > 0 && total > 0 && (
        <div className="a-hairline" aria-hidden="true" style={{ transform: `scaleX(${done / total})` }} />
      )}
      {active.length > 0 && (
        <Link className="a-uploading" href={storyId ? `/stories/${storyId}` : '/settings'}>
          Uploading photos: {done} of {total} done
        </Link>
      )}
      {folder.running && location !== `/galleries/${folder.galleryId}` && (
        <Link className="a-uploading" href={`/galleries/${folder.galleryId}`}>
          Uploading gallery: {folder.done} of {folder.total} done
        </Link>
      )}
      <nav className="a-tabs" aria-label="Dashboard">
        <p className="a-brand">{studioName}</p>
        {TABS.map((t) => (
          <Link key={t.href} href={t.href} aria-current={t.match.test(location) ? 'page' : undefined}>
            {t.label}
            {t.href === '/' && waiting > 0 && (
              <span className="a-count">
                {waiting}
                <span className="sr-only"> waiting</span>
              </span>
            )}
          </Link>
        ))}
      </nav>
    </div>
  );
}

function Screens({
  email,
  studioName,
  onSignOut,
}: {
  email: string;
  studioName: string;
  onSignOut: () => void;
}) {
  return (
    <div className="a-shell">
      <main className="a-main" id="main">
        <Switch>
          <Route path="/" component={Dashboard} />
          <Route path="/stories" component={Stories} />
          <Route path="/stories/new" component={NewStory} />
          <Route path="/stories/:id">{({ id }) => <Story key={id} id={id!} />}</Route>
          <Route path="/categories" component={Categories} />
          <Route path="/films" component={Films} />
          <Route path="/calendar" component={Calendar} />
          <Route path="/bookings" component={Bookings} />
          <Route path="/bookings/new" component={NewBooking} />
          <Route path="/bookings/:id">{({ id }) => <BookingDetail key={id} id={id!} />}</Route>
          <Route path="/quotes" component={QuoteRequests} />
          <Route path="/ledger" component={Ledger} />
          <Route path="/enquiries" component={Enquiries} />
          <Route path="/galleries" component={Galleries} />
          <Route path="/galleries/:id">{({ id }) => <GalleryScreen key={id} id={id!} />}</Route>
          <Route path="/packages" component={Packages} />
          <Route path="/addons" component={Addons} />
          <Route path="/teams" component={Teams} />
          <Route path="/dates" component={Dates} />
          <Route path="/pricing" component={Rules} />
          <Route path="/testimonials" component={Testimonials} />
          <Route path="/settings" component={Settings} />
          <Route path="/payments" component={PaymentSettings} />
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
      <Nav studioName={studioName} />
    </div>
  );
}

function Gate(brand: Brand) {
  const [location, navigate] = useLocation();
  const session = useStore($session); // undefined: still asking the server
  const email = session === undefined ? undefined : (session?.email ?? null);

  useEffect(() => {
    api<{ email: string }>('GET', '/auth/me')
      .then((me) => $session.set({ email: me.email }))
      .catch(() => $session.set(null));
  }, []);

  // Closing the tab would lose queued photos.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (uploads.getSnapshot().some(isActive) || folderUpload.getSnapshot().running) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  /** After the form: the dashboard opens like an iris, where the browser can do it. */
  const enter = async () => {
    const me = await api<{ email: string }>('GET', '/auth/me').catch(() => null);
    const show = () => $session.set(me ? { email: me.email } : null);
    if (!me || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return show();
    const root = document.documentElement;
    root.classList.add('a-iris');
    void document
      .startViewTransition(() => flushSync(show))
      .finished.finally(() => root.classList.remove('a-iris'));
  };

  if (location === '/reset')
    return <ResetPassword {...brand} onDone={() => navigate('/', { replace: true })} />;
  if (email === undefined)
    return (
      <p className="a-main muted" role="status">
        Loading…
      </p>
    );
  if (email === null) return <Login {...brand} onSignedIn={enter} />;
  return (
    <Screens
      email={email}
      studioName={brand.studioName}
      onSignOut={async () => {
        await api('POST', '/auth/logout').catch(() => {});
        uploads.cancelAll();
        folderUpload.reset();
        sessionStorage.clear();
        queryClient.clear(); // nothing of the last session stays in memory
        $session.set(null);
        navigate('/', { replace: true });
      }}
    />
  );
}

export default function App(brand: Brand) {
  return (
    <QueryClientProvider client={queryClient}>
      <Router base="/admin">
        <FeedbackProvider>
          <Gate {...brand} />
        </FeedbackProvider>
      </Router>
    </QueryClientProvider>
  );
}
