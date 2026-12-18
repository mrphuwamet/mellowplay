import React from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, useNavigate, useParams, Navigate } from 'react-router-dom';
import Home from './pages/Home';
import Roadmap from './pages/Roadmap';
import KnowMyChild from './pages/KnowMyChild';
import Album from './pages/Album';
import EventAlbums from './pages/EventAlbums';
import EventAlbumDetail from './pages/EventAlbumDetail';
import Explore from './pages/Explore';
import Rewards from './pages/Rewards';
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
import CertificateView from './pages/CertificateView';
import MyCertificates from './pages/MyCertificates';
import CertificateVerify from './pages/CertificateVerify';
import AddChild from './pages/AddChild';
import ReportDetail from './pages/ReportDetail';
import SurveyDetail from './pages/SurveyDetail';
import SessionDetail from './pages/SessionDetail';
import RoundLink from './pages/RoundLink';
import Unsubscribe from './pages/Unsubscribe';
import UpcomingActivities from './pages/UpcomingActivities';
import NewsDetail from './pages/NewsDetail';
import NewsList from './pages/NewsList';
import PdpaPolicy from './pages/PdpaPolicy';
import NotFound from './pages/NotFound';
import RegistrationFormPreview from './pages/RegistrationFormPreview';
import SettingsProfile from './pages/SettingsProfile';
import CommunityGuidelines from './pages/CommunityGuidelines';
import Booking from './pages/Booking';
import CourseList from './pages/CourseList';
import CourseDetail from './pages/CourseDetail';
import BookingSuccess from './pages/BookingSuccess';
import MyCoupons from './pages/MyCoupons';
import ContactUs from './pages/ContactUs';
import PackagePurchaseSuccess from './pages/PackagePurchaseSuccess';
import InviteAccess from './pages/InviteAccess';
// Loaded on demand: the game ships a canvas engine most visitors never need.
const PrizeDrawPlay = React.lazy(() => import('./pages/play/PrizeDrawPlay'));
// Kidsanuk 1-2-3-4 rhythm game. Its own prefix (/game/): /play/ is already the prize draw.
const KidsanukDemo = React.lazy(() => import('./game/kidsanuk/KidsanukDemo'));
import CheckinQr from './pages/CheckinQr';
import { useChildStore } from './store/useChildStore';
import { LanguageProvider } from './LanguageContext';
import AppShell from './components/AppShell';
import { pingVisit } from './utils/visitTracker';
import { captureTagFromUrl } from './utils/tagAttribution';
import apiClient from './utils/apiClient';
import { getCourseDetailPath } from './utils/courseLinks';

// /course/:id was the original path; already shared/bookmarked links must keep
// resolving, so it redirects rather than being removed.
//
// It used to send everything to /class/:id, which is wrong for an event or a
// service — and it is also the path anything holding only a course id points at
// (ad cards, a booking row), so those all ended up on /class/ too. It now looks
// the course up and redirects to whatever it actually is. /class/:id remains the
// fallback: if the lookup fails the page still opens, since all three paths
// render the same CourseDetail.
const CourseToClassRedirect = () => {
  const { id } = useParams<{ id: string }>();
  const [target, setTarget] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    apiClient.get('/admin/courses')
      .then(res => {
        if (cancelled) return;
        const course = res.data?.success
          ? (res.data.courses || []).find((c: any) => (
              String(c.id) === String(id) || c.public_code === String(id)
            ))
          : null;
        setTarget(course ? getCourseDetailPath(course) : `/class/${id}`);
      })
      .catch(() => { if (!cancelled) setTarget(`/class/${id}`); });
    return () => { cancelled = true; };
  }, [id]);

  // No spinner: this is a redirect hop, and flashing one makes an otherwise
  // invisible step look like a page load.
  if (!target) return null;
  return <Navigate to={target} replace />;
};

const AppContent = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const fetchChildren = useChildStore(state => state.fetchChildren);

  // Bumped to force a re-render after silently flipping the guest flag below —
  // components read `mellow_guest` straight from localStorage on every render,
  // so they need this component to re-render for the change to show up.
  const [, forceGuestRerender] = React.useState(0);

  React.useEffect(() => {
    const token = localStorage.getItem('mellow_token');
    const isGuest = localStorage.getItem('mellow_guest') === 'true';
    const isAuthPage = location.pathname === '/login' || location.pathname === '/register' || location.pathname === '/forgot-password';

    if (!token && !isGuest && !isAuthPage && !location.pathname.startsWith('/play/') && !location.pathname.startsWith('/game/')) {
      // A visitor with no session — most often someone opening a link shared
      // from outside the app — should land straight on the page they opened
      // instead of being bounced to the login screen first. Drop them into
      // guest mode instead; gated features still prompt sign-up/login on use.
      localStorage.setItem('mellow_guest', 'true');
      forceGuestRerender(n => n + 1);
    }
  }, [location.pathname, navigate]);

  React.useEffect(() => {
    // The path of a prize-draw link is its secret; it must not reach analytics.
    if (location.pathname.startsWith('/play/') || location.pathname.startsWith('/game/')) return;
    pingVisit(location.pathname);
  }, [location.pathname]);

  React.useEffect(() => {
    captureTagFromUrl(location.search);
  }, [location.search]);

  React.useEffect(() => {
    const token = localStorage.getItem('mellow_token');
    const userJson = localStorage.getItem('mellow_user');
    const isGuest = localStorage.getItem('mellow_guest') === 'true';

    if (token && userJson && !isGuest) {
      const user = JSON.parse(userJson);
      fetchChildren(user.id);
    }
  }, [fetchChildren]); // Only fetch once when store initializes

  // The games own the whole screen: no sidebar, no bottom bar, no app chrome.
  if (location.pathname.startsWith('/game/')) {
    return (
      <React.Suspense fallback={null}>
        <Routes><Route path="/game/kidsanuk-1234/demo" element={<KidsanukDemo />} /></Routes>
      </React.Suspense>
    );
  }

  if (location.pathname.startsWith('/play/')) {
    return (
      <React.Suspense fallback={null}>
        <Routes><Route path="/play/:code" element={<PrizeDrawPlay />} /></Routes>
      </React.Suspense>
    );
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        {/* Both public: a certificate is shown to people with no account here. */}
        <Route path="/certificate/:code" element={<CertificateView />} />
        <Route path="/my-certificates" element={<MyCertificates />} />
        <Route path="/verify/:code" element={<CertificateVerify />} />
        <Route path="/add-child" element={<AddChild />} />
        <Route path="/" element={<Home />} />
        <Route path="/journey" element={<Roadmap />} />
        <Route path="/know-my-child" element={<Navigate to="/" replace />} />
        <Route path="/know-my-child/:type" element={<Navigate to="/" replace />} />
        <Route path="/album" element={<Album />} />
        <Route path="/event-albums" element={<EventAlbums />} />
        <Route path="/event-albums/:id" element={<EventAlbumDetail />} />
        {/* The unlisted share link. Public like /certificate/:code — whoever
            holds it can open this one album, and it appears in nobody's list. */}
        <Route path="/shared-albums/:token" element={<EventAlbumDetail />} />
        <Route path="/report/:bookingId" element={<ReportDetail />} />
        <Route path="/survey/:idOrSlug" element={<SurveyDetail />} />
        <Route path="/session/:idOrSlug" element={<SessionDetail />} />
        {/* The QR printed for a round. Short on purpose — it is scanned across
            a table, and a coarser code reads at a greater distance. */}
        <Route path="/round/:token" element={<RoundLink />} />
        <Route path="/unsubscribe/:token" element={<Unsubscribe />} />
        <Route path="/upcoming" element={<UpcomingActivities />} />
        <Route path="/news/:id" element={<NewsDetail />} />
        <Route path="/news-feed/:type" element={<NewsList />} />
        <Route path="/explore/:category?" element={<Explore />} />
        <Route path="/rewards" element={<Rewards />} />
        <Route path="/settings" element={<SettingsProfile />} />
        <Route path="/settings/profile" element={<SettingsProfile />} />
        <Route path="/settings/community-guidelines" element={<CommunityGuidelines />} />
        {/* Public on purpose: a privacy notice behind a login is not a notice,
            and a consent form has to be able to link a guest straight to it. */}
        <Route path="/pdpa" element={<PdpaPolicy />} />
        {/* The CRM's "ดูตัวอย่าง" opens this. It renders the real form
            component — a preview drawn inside the CRM would be a second
            implementation, and the bugs worth catching are the ones a
            reimplementation would not reproduce. Nothing here submits. */}
        <Route path="/preview/registration-form/:id" element={<RegistrationFormPreview />} />
        <Route path="/booking" element={<Booking />} />
        <Route path="/booking-success" element={<BookingSuccess />} />
        <Route path="/my-coupons" element={<MyCoupons />} />
        <Route path="/contact" element={<ContactUs />} />
        <Route path="/package-purchase-success" element={<PackagePurchaseSuccess />} />
        <Route path="/courses/:type" element={<CourseList />} />
        <Route path="/event" element={<CourseList type="event" />} />
        <Route path="/class/:id" element={<CourseDetail />} />
        <Route path="/activities/:id" element={<CourseDetail />} />
        <Route path="/services/:id" element={<CourseDetail />} />
        <Route path="/course/:id" element={<CourseToClassRedirect />} />
        {/* Opened from a confirmation email's QR button. Deliberately outside any
            auth gate — the token in the path is the same secret staff scan, and
            requiring a session would defeat emailing the link. */}
        <Route path="/checkin/:token" element={<CheckinQr />} />
        <Route path="/invite/:token" element={<InviteAccess />} />
        <Route path="/i/:token" element={<InviteAccess />} />
        {/* Anything else. Without this the router matched nothing and rendered
            nothing — a shell wrapped around an empty middle, which reads as
            broken rather than as a wrong link. It is also what a tab open
            across a deploy sees when it opens a route its build predates, so
            the page leads with "reload" rather than "this page is gone". */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AppShell>
  );
};

function App() {
  return (
    <LanguageProvider>
      <Router>
        <AppContent />
      </Router>
    </LanguageProvider>
  );
}

export default App;
