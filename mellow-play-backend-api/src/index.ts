import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { jwt } from 'hono/jwt';
import { HTTPException } from 'hono/http-exception';
import { swaggerUI } from '@hono/swagger-ui';
import { Bindings, Variables } from './types/env';
import { AuthController } from './controllers/authController';
import { ProfileController } from './controllers/profileController';
import { JourneyController } from './controllers/journeyController';
import { AdminController } from './controllers/adminController';
import { ShopController } from './controllers/shopController';
import { HRController } from './controllers/hrController';
import { CalendarController } from './controllers/calendarController';
import { ConsentController } from './controllers/consentController';
import { CourseMaterialController } from './controllers/courseMaterialController';
import { ReportController } from './controllers/reportController';
import { RegistrationFormController } from './controllers/registrationFormController';
import { SurveyController } from './controllers/surveyController';
import { SessionController } from './controllers/sessionController';
import { BroadcastController } from './controllers/broadcastController';
import { drainBroadcasts } from './services/broadcastSender';
import { CalendarRepository } from './repositories/calendarRepository';
import { SmsController } from './controllers/smsController';
import { CheckinController } from './controllers/checkinController';
import { CheckinAccessController } from './controllers/checkinAccessController';
import { CheckinAccessLinkRepository, isCheckinLinkUsable } from './repositories/checkinAccessLinkRepository';
import { InviteAccessController } from './controllers/inviteAccessController';
import { DrawController } from './controllers/drawController';
import { KidsanukController } from './controllers/kidsanukController';
import { RedemptionController } from './controllers/redemptionController';
import { QueueController } from './controllers/queueController';
import { OrderController } from './controllers/orderController';
import { CouponController } from './controllers/couponController';
import { WebhookController } from './controllers/webhookController';
import { PricingController } from './controllers/pricingController';
import { SurveyPaymentController } from './controllers/surveyPaymentController';
import { RewardsController } from './controllers/rewardsController';
import { CertificateController } from './controllers/certificateController';
import { TournamentController } from './controllers/tournamentController';
import { NewsFeedController } from './controllers/newsFeedController';
import { EventAlbumController } from './controllers/eventAlbumController';
import { CourseEngagementController } from './controllers/courseEngagementController';
import { CommunityController } from './controllers/communityController';
import { ContactController } from './controllers/contactController';
import { AdsController } from './controllers/adsController';
import { BirthdayWishController } from './controllers/birthdayWishController';
import { AnalyticsController } from './controllers/analyticsController';
import { UserRepository } from './repositories/userRepository';
import { ConfigService } from './services/configService';
import { AuthService } from './services/authService';
import { sendAlert } from './services/alertService';
import { maskAndStringifyBody } from './utils/logMasking';

const app = new Hono<{ Bindings: Bindings, Variables: Variables }>();
const authController = new AuthController();
const profileController = new ProfileController();
const journeyController = new JourneyController();
const adminController = new AdminController();
const couponController = new CouponController();
const shopController     = new ShopController();
const hrController       = new HRController();
const calendarController      = new CalendarController();
const consentController       = new ConsentController();
const queueController         = new QueueController();
const orderController         = new OrderController();
const courseMaterialController = new CourseMaterialController();
const reportController         = new ReportController();
const registrationFormController = new RegistrationFormController();
const surveyController = new SurveyController();
const sessionController = new SessionController();
const broadcastController = new BroadcastController();
const smsController = new SmsController();
const checkinController = new CheckinController();
const checkinAccessController = new CheckinAccessController();
const inviteAccessController = new InviteAccessController();
const drawController = new DrawController();
const kidsanukController = new KidsanukController();
const redemptionController     = new RedemptionController();
const webhookController        = new WebhookController();
const pricingController        = new PricingController();
const surveyPaymentController  = new SurveyPaymentController();
const rewardsController        = new RewardsController();
const tournamentController     = new TournamentController();
const certificateController    = new CertificateController();
const newsFeedController       = new NewsFeedController();
const eventAlbumController     = new EventAlbumController();
const courseEngagementController = new CourseEngagementController();
const communityController      = new CommunityController();
const contactController        = new ContactController();
const adsController            = new AdsController();
const birthdayWishController   = new BirthdayWishController();
const analyticsController      = new AnalyticsController();

app.use('*', cors({
  origin: (origin) => {
    // Allow local development ports and standard staging/prod domains
    if (!origin) return '*';
    if (origin.startsWith('http://localhost:') || origin.endsWith('.mellowplay.pages.dev') || origin.endsWith('mellowplay.com')) {
      return origin;
    }
    return origin;
  },
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  exposeHeaders: ['Content-Length'],
  maxAge: 600,
  credentials: true,
}));

// --- API call logging (all requests, kept 30 days — see scheduled() below
// for the automatic cleanup, and AdminController.clearApiCallLogs for the
// manual "delete now" button in the CRM) ---
// Registered before every other middleware/route so its own next() call
// wraps the full chain (auth, route handler, everything) and duration_ms
// reflects true end-to-end time. Request/response bodies are cloned before
// being read, never consuming the stream the real handler needs. Masking
// (JSON.parse + recursive redaction + re-stringify) is real CPU work, so it —
// along with the DB write — runs inside executionCtx.waitUntil() entirely
// AFTER the response is already on its way to the client, not just the
// insert. Only the cheap raw-text reads happen inline.
// Paths deliberately left out of the request log. Image/file reads and the
// visit heartbeat are a third of all traffic, carry nothing anyone reads back,
// and each one cost a row — i.e. a WRITE — on a database with a single writer.
const LOG_EXEMPT = /^\/api\/v1\/(files|visits\/ping)/;

app.use('*', async (c, next) => {
  const start = Date.now();
  const method = c.req.method;
  const path = c.req.path;
  if (LOG_EXEMPT.test(path)) return next();

  let requestBodyText: string | null = null;
  try {
    if ((c.req.header('content-type') || '').includes('application/json')) {
      requestBodyText = await c.req.raw.clone().text();
    }
  } catch { /* logging must never block the real request */ }

  // A downstream handler throwing means this next() call itself throws
  // (app.onError only wraps the whole chain from the very top) — caught
  // here so logging still runs and records a row, then re-thrown unchanged
  // so the existing onError/sendAlert behavior is completely unaffected.
  let caughtError: unknown;
  try {
    await next();
  } catch (err) {
    caughtError = err;
  }

  try {
    const duration = Date.now() - start;
    // A thrown HTTPException (e.g. hono/jwt rejecting a missing/invalid
    // token with its own real 401) carries its own `.status` — flattening
    // every caught error to a bare 500 buried every auth rejection as
    // generic server errors here, making them indistinguishable from an
    // actual crash when reading this log back.
    const status = caughtError ? ((caughtError as any)?.status ?? 500) : c.res.status;

    let responseBodyText: string | null = null;
    if (!caughtError && (c.res.headers.get('content-type') || '').includes('application/json')) {
      responseBodyText = await c.res.clone().text();
    }

    // Reads whatever the auth middleware further down the chain already set
    // (requireCrmAuth -> 'crmUser', Hono's jwt() middleware -> 'jwtPayload')
    // rather than re-verifying a token here — this is informational logging,
    // not a security check, so piggybacking on already-verified context is
    // enough. Routes that verify their own token inline (e.g. community
    // endpoints' optional-auth) won't populate either key, so those log as
    // 'guest' even when actually called by a signed-in member — a known gap,
    // not worth duplicating every controller's own auth logic to close.
    const crmUser = c.get('crmUser') as any;
    const jwtPayload = c.get('jwtPayload') as any;
    const callerType = crmUser ? 'admin' : jwtPayload ? 'consumer' : 'guest';
    const callerId = crmUser?.userId ?? jwtPayload?.userId ?? null;
    const ip = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for') || null;
    const config = new ConfigService(c.env);

    const writeLog = async () => {
      try {
        await config.db.prepare(`
          INSERT INTO Api_Call_Logs (method, path, status_code, duration_ms, caller_type, caller_id, ip, request_body, response_body)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          method, path, status, duration, callerType, callerId, ip,
          maskAndStringifyBody(requestBodyText), maskAndStringifyBody(responseBodyText),
        ).run();
      } catch (err) {
        console.error('Failed to write Api_Call_Logs:', err);
      }
    };

    c.executionCtx.waitUntil(writeLog());
  } catch (err) {
    console.error('API call logging failed:', err);
  }

  if (caughtError) throw caughtError;
});

// --- System Routes ---
app.get('/', (c) => c.text('Mellow Play API is running!'));
app.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));

// Webhooks (No JWT required)
app.post('/api/v1/webhooks/beam', (c) => webhookController.handleBeamWebhook(c));

// Swagger UI - Accessible in development or if ENVIRONMENT is set
app.use('/swagger', async (c, next) => {
  const config = new ConfigService(c.env);
  // Allow access if ENVIRONMENT is development OR if we are running locally (no ENVIRONMENT set yet)
  if (c.env.ENVIRONMENT !== 'development' && c.env.ENVIRONMENT !== undefined && !config.isDev) {
    return c.notFound();
  }
  await next();
});
app.get('/swagger', swaggerUI({ url: '/doc' }));

// OpenAPI Doc
app.get('/doc', (c) => {
  const config = new ConfigService(c.env);
  if (c.env.ENVIRONMENT !== 'development' && c.env.ENVIRONMENT !== undefined && !config.isDev) {
    return c.notFound();
  }
  
  return c.json({
    openapi: '3.0.0',
    info: { title: 'Mellow Play API', version: '1.0.0' },
    servers: [
      { url: 'http://localhost:8787', description: 'Local Development' }
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT'
        }
      }
    },
    paths: {
      '/api/v1/auth/request-otp': { 
        post: { 
          summary: 'Request Phone OTP',
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    phone: { type: 'string', example: '0812345678' }
                  }
                }
              }
            }
          }
        } 
      },
      '/api/v1/auth/register': { 
        post: { 
          summary: 'Verify OTP and Register',
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    phone: { type: 'string' },
                    otp: { type: 'string' },
                    password: { type: 'string' },
                    prefix: { type: 'string', example: 'นาย' },
                    firstName: { type: 'string' },
                    lastName: { type: 'string' },
                    dob: { type: 'string', example: '1990-01-31' },
                    email: { type: 'string' },
                    lineId: { type: 'string' },
                    address: { type: 'string' },
                    pdpaConsent: { type: 'boolean' },
                    marketingConsent: { type: 'boolean' },
                    children: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          name: { type: 'string' },
                          nickname: { type: 'string' },
                          gender: { type: 'string' },
                          dob: { type: 'string', example: '2015-06-20' },
                          relation: { type: 'string' }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        } 
      },
      '/api/v1/auth/login': { 
        post: { 
          summary: 'Login with Phone/Email',
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    login: { type: 'string', description: 'Phone or Email' },
                    password: { type: 'string' }
                  }
                }
              }
            }
          }
        } 
      },
      '/api/v1/profiles/calculate': { 
        post: { 
          summary: 'Calculate Human Design (Protected)',
          security: [{ bearerAuth: [] }]
        } 
      },
      '/api/v1/profiles': { 
        get: { 
          summary: 'List HD Profiles (Protected)',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'userId', in: 'query', required: true, schema: { type: 'string' } }]
        } 
      },
      '/api/v1/journey/nodes': { 
        get: { 
          summary: 'List All Roadmap Nodes (Protected)',
          security: [{ bearerAuth: [] }]
        } 
      },
      '/api/v1/journey/progress/{childId}': { 
        get: { 
          summary: 'Get Child Progress (Protected)',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'childId', in: 'path', required: true, schema: { type: 'string' } }]
        } 
      },
      '/api/v1/journey/album/{childId}': { 
        get: { 
          summary: 'Get Child Album (Media) (Protected)',
          security: [{ bearerAuth: [] }],
          parameters: [{ name: 'childId', in: 'path', required: true, schema: { type: 'string' } }]
        } 
      }
    }
  });
});

// --- Auth Routes ---
app.post('/api/v1/auth/request-otp', (c) => authController.requestOtp(c));
app.post('/api/v1/auth/verify-otp', (c) => authController.verifyOtp(c));
app.get ('/api/v1/auth/email-otp/available', (c) => authController.emailOtpAvailable(c));
app.post('/api/v1/auth/email-otp/request',   (c) => authController.requestEmailOtp(c));
app.post('/api/v1/auth/email-otp/verify',    (c) => authController.verifyEmailOtp(c));
app.get ('/api/v1/auth/reset-password/check', (c) => authController.checkResetToken(c));
app.post('/api/v1/auth/reset-password', (c) => authController.resetPasswordWithToken(c));
app.get ('/api/v1/auth/reset-password/check', (c) => authController.checkResetToken(c));
app.post('/api/v1/auth/reset-password', (c) => authController.resetPasswordWithToken(c));
app.post('/api/v1/auth/register', (c) => authController.register(c));
app.post('/api/v1/auth/login', (c) => authController.login(c));
app.post('/api/v1/auth/google', (c) => authController.googleLogin(c));
app.post('/api/v1/auth/admin/login', (c) => authController.adminLogin(c));
app.post('/api/v1/auth/forgot-password/request-otp', (c) => authController.forgotPasswordRequestOtp(c));
app.post('/api/v1/auth/forgot-password/verify-otp', (c) => authController.forgotPasswordVerifyOtp(c));
app.post('/api/v1/auth/forgot-password/reset', (c) => authController.forgotPasswordReset(c));
app.post('/api/v1/auth/crm/reset-password', (c) => authController.crmResetPassword(c));
app.get('/api/v1/auth/me', (c) => authController.getMe(c));
app.post('/api/v1/auth/change-password', (c) => authController.changePassword(c));
app.post('/api/v1/auth/phone-change/request-current-otp', (c) => authController.requestPhoneChangeCurrentOtp(c));
app.post('/api/v1/auth/phone-change/verify-current-otp', (c) => authController.verifyPhoneChangeCurrentOtp(c));
app.post('/api/v1/auth/phone-change/request-new-otp', (c) => authController.requestPhoneChangeNewOtp(c));
app.post('/api/v1/auth/phone-change/confirm', (c) => authController.confirmPhoneChange(c));
app.post('/api/v1/auth/link-google', (c) => authController.linkGoogle(c));
app.post('/api/v1/auth/unlink-google', (c) => authController.unlinkGoogle(c));

// --- Protected Routes (Require JWT) ---
// A banned account can already never log in again (see authController.login/
// googleLogin), but its existing 30-day token would otherwise stay valid —
// this re-checks current DB state on every request so a ban takes effect
// immediately for someone still signed in, not just on their next login.
const requireActiveUser = (config: ConfigService) => async (c: any, next: any) => {
  // The 403 is built out here, not inside the callback below.
  //
  // hono/jwt calls its `next` and discards whatever comes back — a Next is
  // expected to return void. Returning c.json(...) from in there meant the
  // Response was dropped on the floor: nothing ever set c.res, and Hono
  // answered with "Context is not finalized. Did you forget to return a
  // Response object or await next()?" as a 500. So a banned account got an
  // unexplained server error on every request instead of being told it was
  // suspended, and each one raised an unhandled-error alert.
  let isBanned = false;
  let isMissing = false;
  const jwtResult = await jwt({ secret: config.jwtSecret, alg: 'HS256' })(c, async () => {
    const payload = c.get('jwtPayload');
    if (payload?.userId) {
      const user = await new UserRepository(config.db).findById(payload.userId);
      // No row at all means the account was deleted (findById filters those
      // out) — a token outliving its account must stop working, and checking
      // only is_banned let a deleted account keep using the session it already
      // had until the JWT expired 30 days later.
      if (!user) { isMissing = true; return; }
      if (user.is_banned) { isBanned = true; return; }
    }
    await next();
  });
  if (isMissing) {
    return c.json({ success: false, message: 'ไม่พบบัญชีนี้ในระบบ กรุณาเข้าสู่ระบบใหม่' }, 401);
  }
  if (isBanned) {
    return c.json({ success: false, message: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อเจ้าหน้าที่', banned: true }, 403);
  }
  return jwtResult;
};

app.use('/api/v1/profiles', async (c, next) => {
  const config = new ConfigService(c.env);
  return requireActiveUser(config)(c, next);
});

app.use('/api/v1/profiles/*', async (c, next) => {
  const config = new ConfigService(c.env);
  return requireActiveUser(config)(c, next);
});

app.use('/api/v1/journey/*', async (c, next) => {
  // CRM submits milestone reports here (RecordMilestone.tsx) using a plain,
  // unauthenticated axios call — it never has a consumer-app JWT to send, so
  // gating this path the same as the consumer-facing journey routes made
  // every report submission 401 silently, leaving Child_Journey empty.
  if (c.req.path === '/api/v1/journey/record') return next();
  const config = new ConfigService(c.env);
  return requireActiveUser(config)(c, next);
});

app.get('/api/v1/journey/nodes', (c) => journeyController.listNodes(c));
app.post('/api/v1/profiles/calculate', (c) => profileController.calculate(c));
app.post('/api/v1/profiles/children', (c) => profileController.addChild(c));
app.get('/api/v1/profiles', (c) => profileController.listProfiles(c));
app.get('/api/v1/profiles/booking-roster', (c) => profileController.getBookingRoster(c));
app.put('/api/v1/profiles/children/:childId', (c) => profileController.updateChild(c));
app.delete('/api/v1/profiles/family-members/:id', (c) => profileController.deleteFamilyMember(c));
app.put('/api/v1/profiles/:childId/avatar', (c) => profileController.updateAvatar(c));
app.post('/api/v1/profiles/:childId/upload-avatar', (c) => profileController.uploadAvatar(c));
app.delete('/api/v1/profiles/:childId/photo', (c) => profileController.deletePhoto(c));
app.post('/api/v1/profiles/coupons/transfer', (c) => profileController.transferCoupon(c));
app.post('/api/v1/profiles/avatar', (c) => profileController.uploadParentAvatar(c));
app.get('/api/v1/profiles/bookings/pending', (c) => profileController.getPendingBookings(c));
app.get('/api/v1/profiles/bookings/upcoming', (c) => profileController.getUpcomingBookings(c));
app.get('/api/v1/profiles/bookings/history', (c) => profileController.getHistoryBookings(c));
app.get('/api/v1/profiles/bookings/:id/form-answers', (c) => profileController.getBookingFormAnswers(c));
// What a booking would cost, from the same function that charges it.
app.post('/api/v1/profiles/booking-quote', (c) => pricingController.quoteForParent(c));
app.post('/api/v1/profiles/bookings/:id/cancel', (c) => profileController.cancelMyBooking(c));
app.get('/api/v1/journey/progress/:childId', (c) => journeyController.getChildProgress(c));
app.get('/api/v1/journey/progress-by-booking/:bookingId', (c) => journeyController.getProgressByBooking(c));
// Same lookup, exposed under /admin so RecordMilestone.tsx can prefill an
// existing report — the consumer-only JWT gate on /api/v1/journey/* would
// otherwise 401 the CRM. Left in ADMIN_PUBLIC_ROUTES below (unauthenticated)
// since RecordMilestone.tsx has no CRM login token to send.
app.get('/api/v1/admin/journey/progress-by-booking/:bookingId', (c) => journeyController.getProgressByBooking(c));
app.get('/api/v1/journey/album/:childId', (c) => journeyController.getAlbum(c));

// CRM Route (Protected for Facilitators in production, simplified here)
app.post('/api/v1/journey/record', (c) => journeyController.recordMilestone(c));

// --- Admin/CRM Routes ---
// /api/v1/admin/* and /api/v1/system/* now require a CRM staff JWT
// (type: 'admin', issued by POST /auth/admin/login) except for a small
// allowlist of endpoints the consumer app calls directly without a CRM
// login (course/branch catalog reads, booking create/cancel, coupon-type
// list) — see ADMIN_PUBLIC_ROUTES. PUT /admin/users/:id is shared: CRM staff
// can edit any user, and a consumer can edit their own profile with their
// own (non-admin) JWT.
const ADMIN_PUBLIC_ROUTES: { method: string; pattern: RegExp }[] = [
  { method: 'GET', pattern: /^\/api\/v1\/admin\/branches$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/courses$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/courses\/[^/]+\/coupons$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/courses\/[^/]+\/registration-form$/ },
  // POST only because it carries the names being asked about in a body; it
  // writes nothing. See getRegisteredNamesForCourse for why it takes names
  // instead of returning them.
  { method: 'POST', pattern: /^\/api\/v1\/admin\/courses\/[^/]+\/registered-names$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/registration-forms\/[^/]+\/team-availability$/ },
  // The QR page a confirmation email links to (consumer /checkin/:token). It
  // sat behind requireCrmAuth, so a parent following the link got a 401 — and
  // the app's interceptor reads any 401 as an expired session, so it cleared
  // their login and sent them to /login. The qr_token IS the credential here,
  // the same one staff scan; parent contact details are stripped for callers
  // without a CRM session (see CheckinController.lookup).
  { method: 'GET', pattern: /^\/api\/v1\/admin\/checkin\/lookup\/[^/]+$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/calendar-slots\/upcoming$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/calendar-slots\/courses-with-rounds$/ },
  { method: 'POST', pattern: /^\/api\/v1\/admin\/bookings$/ },
  { method: 'DELETE', pattern: /^\/api\/v1\/admin\/bookings\/[^/]+$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/coupon-types$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/journey\/progress-by-booking\/[^/]+$/ },
  { method: 'POST', pattern: /^\/api\/v1\/admin\/checkin-access\/[^/]+\/verify-pin$/ },
  { method: 'POST', pattern: /^\/api\/v1\/admin\/invite-access\/[^/]+\/verify-pin$/ },
  // Says only whether a PIN is needed and which course the link opens — the
  // guest holding it has not authenticated yet, and cannot until they know.
  { method: 'GET', pattern: /^\/api\/v1\/admin\/invite-access\/[^/]+\/info$/ },
];

// The scanner endpoints a checkin-access session (PIN link, not a real CRM
// login) is allowed to call — nothing else, so a distributed link can never
// reach course/user management even with a forged path.
const CHECKIN_ACCESS_ROUTES: { method: string; pattern: RegExp }[] = [
  { method: 'GET', pattern: /^\/api\/v1\/admin\/checkin\/lookup\/[^/]+$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/checkin\/search-by-phone\/[^/]+$/ },
  // The roster and the day's rounds — read-only. Marking a whole round absent
  // stays out of reach of a shared link on purpose.
  { method: 'GET', pattern: /^\/api\/v1\/admin\/checkin\/rounds$/ },
  { method: 'GET', pattern: /^\/api\/v1\/admin\/checkin\/round-attendance$/ },
  { method: 'POST', pattern: /^\/api\/v1\/admin\/checkin\/\d+\/actions\/\d+\/toggle$/ },
  // Reachable from the shared check-in link, but the handler still requires a
  // staff session — the allowlist only gets it past the blanket admin gate.
  { method: 'GET', pattern: /^\/api\/v1\/admin\/checkin\/\d+\/survey-history$/ },
  // So the scanner can show a booking's full registration-form answers too,
  // not just its own lookup fields — same endpoint the CRM booking list's
  // "ดูข้อมูลเพิ่มเติม" button already uses.
  { method: 'GET', pattern: /^\/api\/v1\/admin\/bookings\/\d+\/form-answers$/ },
];

async function requireCrmAuth(c: any, next: any) {
  const isPublicRoute = ADMIN_PUBLIC_ROUTES.some(
    (r) => r.method === c.req.method && r.pattern.test(c.req.path)
  );
  if (isPublicRoute) return next();

  const authHeader = c.req.header('Authorization');
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return c.json({ success: false, message: 'Unauthorized' }, 401);

  const config = new ConfigService(c.env);
  const payload = await AuthService.verifyToken(token, config.jwtSecret);
  if (!payload) return c.json({ success: false, message: 'Unauthorized' }, 401);

  if (payload.type === 'admin') {
    c.set('crmUser', payload);
    return next();
  }

  // PUT /admin/users/:id also accepts a consumer's own (non-admin) JWT,
  // but only to edit their own profile.
  const selfEditMatch = c.req.method === 'PUT' && c.req.path.match(/^\/api\/v1\/admin\/users\/(\d+)$/);
  if (selfEditMatch && payload.userId === parseInt(selfEditMatch[1])) {
    const user = await new UserRepository(config.db).findById(payload.userId);
    if (user?.is_banned) {
      return c.json({ success: false, message: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อเจ้าหน้าที่', banned: true }, 403);
    }
    return next();
  }

  if (payload.type === 'checkin_access') {
    const isCheckinRoute = CHECKIN_ACCESS_ROUTES.some(
      (r) => r.method === c.req.method && r.pattern.test(c.req.path)
    );
    if (!isCheckinRoute) return c.json({ success: false, message: 'Unauthorized' }, 401);

    const link = await new CheckinAccessLinkRepository(config.db).findById(payload.linkId);
    if (isCheckinLinkUsable(link)) return next();
    return c.json({ success: false, message: 'ลิงก์นี้ถูกยกเลิกหรือหมดอายุแล้ว' }, 403);
  }

  return c.json({ success: false, message: 'Unauthorized' }, 401);
}

app.use('/api/v1/admin/*', requireCrmAuth);
app.use('/api/v1/system/*', requireCrmAuth);

app.get('/api/v1/admin/stats', (c) => adminController.getStats(c));
app.post('/api/v1/admin/users', (c) => adminController.createUser(c));
app.get('/api/v1/admin/users', (c) => adminController.getUsers(c));
app.get('/api/v1/admin/children-directory', (c) => adminController.getChildrenDirectory(c));
app.get('/api/v1/admin/users/:id', (c) => adminController.getUserById(c));
app.put('/api/v1/admin/users/:id', (c) => adminController.updateUser(c));
app.post('/api/v1/admin/users/:id/children', (c) => adminController.addUserChild(c));
app.post('/api/v1/admin/users/:id/upload-avatar', (c) => adminController.uploadUserAvatar(c));
app.put('/api/v1/admin/children/:id', (c) => adminController.updateChildProfile(c));
app.delete('/api/v1/admin/family-members/:id', (c) => adminController.deleteFamilyMember(c));
app.post('/api/v1/admin/users/:id/reset-password', (c) => adminController.resetUserPassword(c));
app.get   ('/api/v1/admin/users/:id/reset-link',  (c) => adminController.getUserResetLink(c));
app.delete('/api/v1/admin/users/:id/reset-token', (c) => adminController.revokeUserResetToken(c));
app.post('/api/v1/admin/users/:id/restore', (c) => adminController.restoreUser(c));
app.delete('/api/v1/admin/users/:id', (c) => adminController.deleteUser(c));
app.post('/api/v1/admin/users/:id/ban', (c) => adminController.banUser(c));
app.delete('/api/v1/admin/users/:id/ban', (c) => adminController.unbanUser(c));
app.get('/api/v1/admin/users/:id/family-roster', (c) => adminController.getUserFamilyRoster(c));
// Correct one family member's own record. The member id is the roster's own
// id shape, which spans three tables — adminController.updateFamilyMember is
// the single place that decodes it.
app.put('/api/v1/admin/users/:userId/family/:memberId', (c) => adminController.updateFamilyMember(c));
app.get('/api/v1/admin/users/:id/coupons', (c) => adminController.getUserCoupons(c));
app.post('/api/v1/admin/users/:id/coupons', (c) => adminController.addUserCoupon(c));
app.put('/api/v1/admin/users/:id/coupons/:couponId', (c) => adminController.updateUserCoupon(c));
app.delete('/api/v1/admin/users/:id/coupons/:couponId', (c) => adminController.deleteUserCoupon(c));
app.get   ('/api/v1/system/logs',        (c) => adminController.getSystemLogs(c));
app.delete('/api/v1/system/logs',        (c) => adminController.clearSystemLogs(c));
app.get   ('/api/v1/system/api-logs',    (c) => adminController.getApiCallLogs(c));
// Email/SMS send history — reads Email_Logs and Sms_Logs, which the
// notification services have been writing all along.
app.get   ('/api/v1/system/email-logs',     (c) => adminController.getEmailLogs(c));
app.get   ('/api/v1/system/email-logs/:id', (c) => adminController.getEmailLogDetail(c));
app.get   ('/api/v1/system/sms-logs',       (c) => adminController.getSmsLogs(c));
app.delete('/api/v1/system/api-logs',    (c) => adminController.clearApiCallLogs(c));
app.get   ('/api/v1/admin/system/settings', (c) => adminController.getSystemSettings(c));
app.put   ('/api/v1/admin/system/settings', (c) => adminController.updateSystemSetting(c));

app.get   ('/api/v1/admin/bookings',     (c) => adminController.getBookings(c));
app.post  ('/api/v1/admin/bookings',     (c) => adminController.createBooking(c));
app.post('/api/v1/admin/booking-quote', (c) => pricingController.quoteForStaff(c));
app.get   ('/api/v1/admin/survey-payments',            (c) => surveyPaymentController.list(c));
app.post  ('/api/v1/admin/survey-payments/:id/verify', (c) => surveyPaymentController.verify(c));
app.post  ('/api/v1/admin/survey-payments/:id/reject', (c) => surveyPaymentController.reject(c));
app.delete('/api/v1/admin/bookings/:id', (c) => adminController.deleteBooking(c));
app.put   ('/api/v1/admin/bookings/:id/staff-note', (c) => adminController.setBookingStaffNote(c));
app.get('/api/v1/admin/crm-users', (c) => adminController.getCrmUsers(c));
app.post('/api/v1/admin/crm-users', (c) => adminController.createCrmUser(c));
app.put('/api/v1/admin/crm-users/:id', (c) => adminController.updateCrmUser(c));
app.delete('/api/v1/admin/crm-users/:id', (c) => adminController.deleteCrmUser(c));
app.post('/api/v1/admin/crm-users/:id/reset-password', (c) => adminController.resetCrmUserPassword(c));
app.delete('/api/v1/admin/crm-users/:id/reset-token', (c) => adminController.revokeCrmUserResetToken(c));
app.get('/api/v1/admin/crm-users/:id/attendance-summary', (c) => hrController.getAttendanceSummary(c));

app.get('/api/v1/admin/courses', (c) => adminController.getCourses(c));
app.post('/api/v1/admin/courses', (c) => adminController.createCourse(c));
app.put('/api/v1/admin/courses/:id', (c) => adminController.updateCourse(c));
app.patch('/api/v1/admin/courses/:id/visibility', (c) => adminController.updateCourseVisibility(c));
app.post('/api/v1/admin/email/test', (c) => adminController.sendTestEmail(c));
app.delete('/api/v1/admin/courses/:id', (c) => adminController.deleteCourse(c));

app.get('/api/v1/image-views', (c) => adminController.getImageViews(c));
app.get('/api/v1/admin/courses/:id/image-views', (c) => adminController.getCourseImageViews(c));
app.put('/api/v1/admin/courses/:id/image-views', (c) => adminController.updateCourseImageViews(c));
app.get('/api/v1/admin/courses/:id/image-focals', (c) => adminController.getCourseImageFocals(c));
app.put('/api/v1/admin/courses/:id/image-focals', (c) => adminController.updateCourseImageFocals(c));
app.get('/api/v1/admin/courses/:id/registration-form', (c) => registrationFormController.getFormForCourse(c));
app.post('/api/v1/admin/courses/:id/registered-names', (c) => registrationFormController.getRegisteredNamesForCourse(c));

app.get('/api/v1/admin/categories', (c) => adminController.getCategories(c));
app.post('/api/v1/admin/categories', (c) => adminController.createCategory(c));
app.put('/api/v1/admin/categories/:id', (c) => adminController.updateCategory(c));
app.delete('/api/v1/admin/categories/:id', (c) => adminController.deleteCategory(c));

// ================= REWARDS & REDEMPTIONS =================
app.get('/api/v1/rewards', (c) => rewardsController.getAvailableRewards(c));
app.post('/api/v1/rewards/redeem', (c) => rewardsController.redeemReward(c));

app.get('/api/v1/admin/rewards', (c) => rewardsController.getAllRewards(c));
app.post('/api/v1/admin/rewards', (c) => rewardsController.createReward(c));
app.put('/api/v1/admin/rewards/:id', (c) => rewardsController.updateReward(c));
app.delete('/api/v1/admin/rewards/:id', (c) => rewardsController.deleteReward(c));

app.get('/api/v1/children/:childId/stamps', (c) => rewardsController.getChildStamps(c));
app.get('/api/v1/children/:childId/badges', (c) => rewardsController.getChildBadges(c));
app.get('/api/v1/stamp-page-backgrounds', (c) => rewardsController.getStampPageBackgrounds(c));

app.get   ('/api/v1/admin/stamp-image-ranges',     (c) => rewardsController.getStampImageRanges(c));
app.post  ('/api/v1/admin/stamp-image-ranges',     (c) => rewardsController.createStampImageRange(c));
app.put   ('/api/v1/admin/stamp-image-ranges/:id', (c) => rewardsController.updateStampImageRange(c));
app.delete('/api/v1/admin/stamp-image-ranges/:id', (c) => rewardsController.deleteStampImageRange(c));

app.get   ('/api/v1/admin/stamp-page-backgrounds',     (c) => rewardsController.getStampPageBackgrounds(c));
app.post  ('/api/v1/admin/stamp-page-backgrounds',     (c) => rewardsController.createStampPageBackground(c));
app.put   ('/api/v1/admin/stamp-page-backgrounds/:id', (c) => rewardsController.updateStampPageBackground(c));
app.delete('/api/v1/admin/stamp-page-backgrounds/:id', (c) => rewardsController.deleteStampPageBackground(c));

// Stamp artwork: a library of designs, and which item/calendar/round uses each.
app.get   ('/api/v1/admin/stamp-designs',          (c) => rewardsController.getStampDesigns(c));
app.post  ('/api/v1/admin/stamp-designs',          (c) => rewardsController.createStampDesign(c));
app.put   ('/api/v1/admin/stamp-designs/:id',      (c) => rewardsController.updateStampDesign(c));
app.delete('/api/v1/admin/stamp-designs/:id',      (c) => rewardsController.deleteStampDesign(c));
app.put   ('/api/v1/admin/stamp-design-bindings',  (c) => rewardsController.setStampDesignBinding(c));
app.get   ('/api/v1/admin/courses/:courseId/reward-settings', (c) => rewardsController.getCourseRewardSettings(c));
app.put   ('/api/v1/admin/courses/:courseId/reward-settings', (c) => rewardsController.setCourseRewardSettings(c));

// Medals: the artwork, and handing them out per booking.
app.get   ('/api/v1/admin/badge-designs',     (c) => rewardsController.getBadgeDesigns(c));
app.put   ('/api/v1/admin/badge-designs',     (c) => rewardsController.upsertBadgeDesign(c));
app.delete('/api/v1/admin/badge-designs/:id', (c) => rewardsController.deleteBadgeDesign(c));

app.get   ('/api/v1/admin/bookings/:bookingId/awards',      (c) => rewardsController.getBookingAwards(c));
app.post  ('/api/v1/admin/bookings/:bookingId/stamp',       (c) => rewardsController.grantBookingStamp(c));
app.delete('/api/v1/admin/bookings/:bookingId/stamp',       (c) => rewardsController.revokeBookingStamp(c));
app.post  ('/api/v1/admin/bookings/:bookingId/badge',       (c) => rewardsController.grantBookingBadge(c));
app.delete('/api/v1/admin/bookings/:bookingId/badge/:tier', (c) => rewardsController.revokeBookingBadge(c));
app.post  ('/api/v1/admin/children/:childId/points',        (c) => rewardsController.adjustPoints(c));

// Heats for a competition: the draw, and the results that hand out the medals.
app.get   ('/api/v1/admin/courses/:courseId/tournament', (c) => tournamentController.getForCourse(c));
app.put   ('/api/v1/admin/courses/:courseId/tournament', (c) => tournamentController.createOrUpdate(c));
app.post  ('/api/v1/admin/tournaments/:tournamentId/heats', (c) => tournamentController.createHeat(c));
app.post  ('/api/v1/admin/tournaments/:tournamentId/generate', (c) => tournamentController.generate(c));

// ── E-certificates ─────────────────────────────────────────────────────────
app.get   ('/api/v1/admin/certificate-templates',      (c) => certificateController.listTemplates(c));
app.post  ('/api/v1/admin/certificate-templates',      (c) => certificateController.createTemplate(c));
app.put   ('/api/v1/admin/certificate-templates/:id',  (c) => certificateController.updateTemplate(c));
app.delete('/api/v1/admin/certificate-templates/:id',  (c) => certificateController.deleteTemplate(c));
app.put   ('/api/v1/admin/certificate-bindings',       (c) => certificateController.setBinding(c));
app.post  ('/api/v1/admin/certificates/issue',         (c) => certificateController.issue(c));
app.post  ('/api/v1/admin/certificates/for-bookings',  (c) => certificateController.listForBookings(c));
app.post  ('/api/v1/admin/certificates/:id/revoke',    (c) => certificateController.revoke(c));
app.post  ('/api/v1/admin/certificates/:id/send',      (c) => certificateController.sendEmail(c));
app.put   ('/api/v1/admin/certificate-templates/:id/active', (c) => certificateController.setTemplateActive(c));
app.get   ('/api/v1/admin/certificates/sample-bookings', (c) => certificateController.sampleBookings(c));
app.get   ('/api/v1/admin/certificates/preview/:bookingId', (c) => certificateController.previewValues(c));
app.post  ('/api/v1/admin/certificates/print-batch',   (c) => certificateController.printBatch(c));

// Public: the printable page and the verification page both read this, and
// neither can require a login — a certificate is meant to be shown to people
// who have no account here.
app.get   ('/api/v1/certificates/:code',               (c) => certificateController.getPublic(c));
app.get   ('/api/v1/my-certificates',                  (c) => certificateController.listMine(c));
app.post  ('/api/v1/admin/tournaments/:tournamentId/links',  (c) => tournamentController.addLink(c));
app.delete('/api/v1/admin/tournaments/:tournamentId/links',  (c) => tournamentController.deleteLink(c));
app.put   ('/api/v1/admin/tournaments/:tournamentId/layout', (c) => tournamentController.saveLayout(c));
app.delete('/api/v1/admin/tournaments/:tournamentId', (c) => tournamentController.remove(c));
app.post  ('/api/v1/admin/tournament-heats/:heatId/advance', (c) => tournamentController.advance(c));
app.put   ('/api/v1/admin/tournament-heats/:heatId',        (c) => tournamentController.updateHeat(c));
app.delete('/api/v1/admin/tournament-heats/:heatId',        (c) => tournamentController.deleteHeat(c));
app.post  ('/api/v1/admin/tournament-heats/:heatId/entries',(c) => tournamentController.addEntries(c));
app.put   ('/api/v1/admin/tournament-entries/:entryId/move',   (c) => tournamentController.moveEntry(c));
app.post  ('/api/v1/admin/tournament-entries/:entryId/advance', (c) => tournamentController.advanceEntry(c));
app.put   ('/api/v1/admin/tournament-entries/:entryId/result', (c) => tournamentController.setResult(c));
app.delete('/api/v1/admin/tournament-entries/:entryId',        (c) => tournamentController.deleteEntry(c));

// ================= NEWS FEED (ข่าวสาร / สื่อความรู้) =================
app.get('/api/v1/news-feed', (c) => newsFeedController.getPublished(c));
app.get('/api/v1/news-feed/:id', (c) => newsFeedController.getOne(c));
app.post('/api/v1/news-feed/:id/like', (c) => newsFeedController.toggleLike(c));
app.get('/api/v1/news-feed/:id/comments', (c) => newsFeedController.getComments(c));
app.post('/api/v1/news-feed/:id/comments', (c) => newsFeedController.addComment(c));
app.get('/api/v1/birthday-wishes', (c) => birthdayWishController.getActive(c));
app.get('/api/v1/admin/birthday-wishes', (c) => birthdayWishController.getAll(c));
app.post('/api/v1/admin/birthday-wishes', (c) => birthdayWishController.create(c));
app.put('/api/v1/admin/birthday-wishes/:id', (c) => birthdayWishController.update(c));
app.delete('/api/v1/admin/birthday-wishes/:id', (c) => birthdayWishController.delete(c));
app.get('/api/v1/admin/news-feed', (c) => newsFeedController.getAll(c));
app.post('/api/v1/admin/news-feed', (c) => newsFeedController.create(c));
app.put('/api/v1/admin/news-feed/:id', (c) => newsFeedController.update(c));
app.delete('/api/v1/admin/news-feed/:id', (c) => newsFeedController.delete(c));

// ================= EVENT ALBUMS (อัลบั้มรูปกิจกรรม) =================
// CRM: albums + photos + face indexes managed under the /admin guard. The
// consumer routes get their own requireActiveUser guard below (albums are
// gated per course booking, so an anonymous caller has nothing to see).
app.get('/api/v1/admin/event-albums/config',            (c) => eventAlbumController.config(c));
app.get('/api/v1/admin/event-albums',                   (c) => eventAlbumController.list(c));
app.get('/api/v1/admin/event-albums/rounds',            (c) => eventAlbumController.rounds(c));
app.get('/api/v1/admin/event-albums/drive-file/:fileId', (c) => eventAlbumController.driveFile(c));
app.post('/api/v1/admin/event-albums',                  (c) => eventAlbumController.create(c));
app.put('/api/v1/admin/event-albums/:id',               (c) => eventAlbumController.update(c));
app.delete('/api/v1/admin/event-albums/:id',            (c) => eventAlbumController.remove(c));
app.get('/api/v1/admin/event-albums/:id/photos',        (c) => eventAlbumController.listPhotos(c));
app.post('/api/v1/admin/event-albums/:id/photos',       (c) => eventAlbumController.addPhotos(c));
app.post('/api/v1/admin/event-albums/:id/publish',      (c) => eventAlbumController.publish(c));
app.post('/api/v1/admin/event-albums/:id/share-link',   (c) => eventAlbumController.shareLink(c));
app.delete('/api/v1/admin/event-albums/:id/share-link', (c) => eventAlbumController.revokeShareLink(c));
app.put('/api/v1/admin/event-albums/photos/:photoId/faces', (c) => eventAlbumController.replaceFaces(c));
app.delete('/api/v1/admin/event-albums/photos/:photoId', (c) => eventAlbumController.removePhoto(c));

// Share links: the token IS the permission, and someone holding one has no
// account to sign in with.
app.get('/api/v1/shared-albums/:token',             (c) => eventAlbumController.getShared(c));
app.post('/api/v1/shared-albums/:token/face-search',(c) => eventAlbumController.faceSearchShared(c));

// No auth middleware on the /event-albums routes either: a 'public' album
// must open without a login (a news post links straight to it). The
// controller resolves the caller optionally and the repository enforces
// per-album visibility — 'booked' albums still require a booking-holding
// account.
app.get('/api/v1/event-albums',                  (c) => eventAlbumController.listMine(c));
app.get('/api/v1/event-albums/:id',              (c) => eventAlbumController.getMine(c));
app.post('/api/v1/event-albums/:id/face-search', (c) => eventAlbumController.faceSearch(c));

// ================= COMMUNITY (member posts on Home) =================
app.get('/api/v1/community/posts', (c) => communityController.getFeed(c));
app.post('/api/v1/community/posts', (c) => communityController.createPost(c));
app.delete('/api/v1/community/posts/:id', (c) => communityController.deletePost(c));
app.post('/api/v1/community/posts/:id/like', (c) => communityController.toggleLike(c));
app.get('/api/v1/community/posts/:id/comments', (c) => communityController.getComments(c));
app.post('/api/v1/community/posts/:id/comments', (c) => communityController.addComment(c));
app.post('/api/v1/community/posts/:id/vote', (c) => communityController.voteOnPoll(c));
app.post('/api/v1/community/posts/:id/report', (c) => communityController.reportPost(c));

// CRM moderation — under /admin/* so requireCrmAuth (registered above) protects it.
app.get('/api/v1/admin/community/reported-posts', (c) => communityController.getReportedPosts(c));
app.post('/api/v1/admin/community/posts/:id/hide', (c) => communityController.hidePost(c));
app.post('/api/v1/admin/community/posts/:id/unhide', (c) => communityController.unhidePost(c));
app.post('/api/v1/admin/community/posts/:id/dismiss-reports', (c) => communityController.dismissReports(c));
app.delete('/api/v1/admin/community/posts/:id', (c) => communityController.adminDeletePost(c));

app.post('/api/v1/contact/messages', (c) => contactController.submitMessage(c));

// Answerable by member or guest — no JWT-requiring middleware wraps these,
// so a missing/invalid token never 401s (which would otherwise bounce a
// guest straight to /login via the consumer app's global 401 interceptor).
app.get('/api/v1/surveys/:idOrSlug',        (c) => surveyController.getPublicForm(c));
app.post('/api/v1/surveys/:idOrSlug/submit', (c) => surveyController.submit(c));
app.post('/api/v1/surveys/:idOrSlug/quote',  (c) => surveyController.quote(c));
app.post('/api/v1/survey-submissions/:id/slip', (c) => surveyController.uploadSlip(c));
// Sessions — several forms behind one link, answered as one questionnaire.
app.get('/api/v1/round-links/:token',                   (c) => sessionController.getRoundLink(c));
app.get('/api/v1/survey-sessions/:idOrSlug',            (c) => sessionController.getPublic(c));
app.post('/api/v1/survey-sessions/:idOrSlug/check-name', (c) => sessionController.checkName(c));
// Unsubscribe carries its own credential in the token — requiring a login to
// stop marketing mail just gets the sender reported as spam instead.
app.post('/api/v1/unsubscribe/:token', (c) => broadcastController.unsubscribe(c));

// ================= ADS (CRM-authored promo cards mixed into the feed) =================
app.get   ('/api/v1/ads/active',        (c) => adsController.getActive(c));
app.post  ('/api/v1/ads/:id/click',     (c) => adsController.recordClick(c));
app.get   ('/api/v1/admin/ads',         (c) => adsController.listAll(c));
app.post  ('/api/v1/admin/ads',         (c) => adsController.create(c));
app.put   ('/api/v1/admin/ads/:id',     (c) => adsController.update(c));
app.delete('/api/v1/admin/ads/:id',     (c) => adsController.remove(c));

// ================= ANALYTICS (Dashboard + course views/reviews) =================
app.get ('/api/v1/admin/analytics',                (c) => analyticsController.getDashboardAnalytics(c));
app.get ('/api/v1/admin/analytics/active-users',   (c) => analyticsController.getActiveUsers(c));
app.get ('/api/v1/admin/analytics/recent-bookings', (c) => analyticsController.getRecentBookings(c));
app.get ('/api/v1/admin/analytics/booking-capacity', (c) => analyticsController.getBookingCapacity(c));
app.get ('/api/v1/admin/analytics/booking-watchlist', (c) => analyticsController.getBookingWatchlist(c));
app.post('/api/v1/admin/analytics/booking-watchlist', (c) => analyticsController.toggleBookingWatch(c));
app.post('/api/v1/visits/ping',                    (c) => analyticsController.pingVisit(c));
app.post('/api/v1/visits/tag-click',               (c) => analyticsController.recordTagClick(c));
app.post('/api/v1/courses/:courseId/view',         (c) => analyticsController.recordCourseView(c));
app.get ('/api/v1/courses/:courseId/reviews',      (c) => analyticsController.getCourseReviews(c));
app.post('/api/v1/courses/reviews',                (c) => analyticsController.createCourseReview(c));

// ================= COURSE ENGAGEMENT (likes/comments on a recommended-class feed card) =================
app.get ('/api/v1/courses/engagement',   (c) => courseEngagementController.getEngagement(c));
app.post('/api/v1/courses/:id/like',     (c) => courseEngagementController.toggleLike(c));
app.get ('/api/v1/courses/:id/comments', (c) => courseEngagementController.getComments(c));
app.post('/api/v1/courses/:id/comments', (c) => courseEngagementController.addComment(c));

// One class by id, for someone who arrived with its link rather than through a
// list. Registered after the fixed /courses/* paths above so "engagement" is
// never read as an id. This is what makes a private class reachable — see
// AdminController.getCourseById and migration 0117.
app.get('/api/v1/courses/:id', (c) => adminController.getCourseById(c));

app.get('/api/v1/admin/coupon-types', (c) => couponController.getCouponTypes(c));
app.post('/api/v1/admin/coupon-types', (c) => couponController.createCouponType(c));
app.put('/api/v1/admin/coupon-types/:id', (c) => couponController.updateCouponType(c));
app.delete('/api/v1/admin/coupon-types/:id', (c) => couponController.deleteCouponType(c));

app.get('/api/v1/admin/courses/:courseId/coupons', (c) => couponController.getCourseCoupons(c));
app.put('/api/v1/admin/courses/:courseId/coupons', (c) => couponController.updateCourseCoupons(c));

app.get('/api/v1/admin/children/:childId/coupons', (c) => couponController.getChildCoupons(c));
app.post('/api/v1/admin/children/:childId/coupons/:couponTypeId/balance', (c) => couponController.updateChildCouponBalance(c));

app.post('/api/v1/admin/upload', (c) => adminController.uploadFile(c));
app.post('/api/v1/admin/translate', (c) => adminController.translateText(c));
app.get('/api/v1/files/*', (c) => adminController.serveFile(c));

app.get('/api/v1/admin/my-schedule', (c) => adminController.getMySchedule(c));

app.get('/api/v1/admin/skills-library', (c) => adminController.getSkillsLibrary(c));
app.post('/api/v1/admin/skills-library', (c) => adminController.createSkill(c));
app.put('/api/v1/admin/skills-library/:id', (c) => adminController.updateSkill(c));
app.delete('/api/v1/admin/skills-library/:id', (c) => adminController.deleteSkill(c));

app.get('/api/v1/admin/settings', (c) => adminController.getSystemSettings(c));
app.post('/api/v1/admin/settings', (c) => adminController.updateSystemSetting(c));
app.get('/api/v1/admin/integration-keys', (c) => adminController.getIntegrationKeys(c));
app.put('/api/v1/admin/integration-keys', (c) => adminController.updateIntegrationKeys(c));
app.post('/api/v1/admin/integration-keys/test', (c) => adminController.testIntegration(c));

app.get   ('/api/v1/admin/branches',              (c) => adminController.getBranches(c));
app.post  ('/api/v1/admin/branches',              (c) => adminController.createBranch(c));
app.get   ('/api/v1/admin/branches/:id',          (c) => adminController.getBranchById(c));
app.patch ('/api/v1/admin/branches/:id',          (c) => adminController.updateBranch(c));
app.delete('/api/v1/admin/branches/:id',          (c) => adminController.deleteBranch(c));
app.get   ('/api/v1/admin/branches/:id/settings', (c) => adminController.getBranchSettings(c));
app.put   ('/api/v1/admin/branches/:id/settings', (c) => adminController.updateBranchSettings(c));

app.get('/api/v1/admin/branch-default-slots', (c) => adminController.getBranchDefaultSlots(c));
app.post('/api/v1/admin/branch-default-slots', (c) => adminController.createBranchDefaultSlot(c));
app.delete('/api/v1/admin/branch-default-slots/:id', (c) => adminController.deleteBranchDefaultSlot(c));

app.get('/api/v1/admin/time-slots', (c) => adminController.getTimeSlots(c));
app.post('/api/v1/admin/time-slots', (c) => adminController.createTimeSlot(c));
app.put('/api/v1/admin/time-slots/:id', (c) => adminController.updateTimeSlot(c));
app.delete('/api/v1/admin/time-slots/clear-day', (c) => adminController.clearDayTimeSlots(c));
app.delete('/api/v1/admin/time-slots/:id', (c) => adminController.deleteTimeSlot(c));

app.get('/api/v1/admin/pos/occupancy', (c) => adminController.getSlotOccupancy(c));
app.post('/api/v1/admin/pos/lookup-member', (c) => adminController.posLookupMember(c));
app.post('/api/v1/admin/pos/topup', (c) => adminController.posProcessTopup(c));
app.post('/api/v1/admin/pos/process-sale',         (c) => adminController.posProcessSale(c));
app.post('/api/v1/admin/pos/process-package-sale', (c) => adminController.posProcessPackageSale(c));

// ── Shop: Service Categories ───────────────────────────────────────────────
app.get   ('/api/v1/admin/service-categories',      (c) => shopController.getServiceCategories(c));
app.post  ('/api/v1/admin/service-categories',      (c) => shopController.createServiceCategory(c));
app.put   ('/api/v1/admin/service-categories/:id',  (c) => shopController.updateServiceCategory(c));
app.delete('/api/v1/admin/service-categories/:id',  (c) => shopController.deleteServiceCategory(c));

// ── Shop: Services ─────────────────────────────────────────────────────────
app.get   ('/api/v1/admin/services',     (c) => shopController.getServices(c));
app.post  ('/api/v1/admin/services',     (c) => shopController.createService(c));
app.put   ('/api/v1/admin/services/:id', (c) => shopController.updateService(c));
app.delete('/api/v1/admin/services/:id', (c) => shopController.deleteService(c));

// ── Shop: Product Categories ───────────────────────────────────────────────
app.get   ('/api/v1/admin/product-categories',      (c) => shopController.getProductCategories(c));
app.post  ('/api/v1/admin/product-categories',      (c) => shopController.createProductCategory(c));
app.put   ('/api/v1/admin/product-categories/:id',  (c) => shopController.updateProductCategory(c));
app.delete('/api/v1/admin/product-categories/:id',  (c) => shopController.deleteProductCategory(c));

// ── Shop: Products ─────────────────────────────────────────────────────────
app.get   ('/api/v1/admin/products',     (c) => shopController.getProducts(c));
app.post  ('/api/v1/admin/products',     (c) => shopController.createProduct(c));
app.put   ('/api/v1/admin/products/:id', (c) => shopController.updateProduct(c));
app.delete('/api/v1/admin/products/:id', (c) => shopController.deleteProduct(c));

// ── Shop: Stock ────────────────────────────────────────────────────────────
app.get ('/api/v1/admin/stock',              (c) => shopController.getStock(c));
app.get ('/api/v1/admin/stock/transactions', (c) => shopController.getStockTransactions(c));
app.post('/api/v1/admin/stock/adjust',       (c) => shopController.adjustStock(c));

// ── HR: Packages ───────────────────────────────────────────────────────────
app.get   ('/api/v1/admin/packages',     (c) => hrController.getPackages(c));
app.post  ('/api/v1/admin/packages',     (c) => hrController.createPackage(c));
app.put   ('/api/v1/admin/packages/:id', (c) => hrController.updatePackage(c));
app.delete('/api/v1/admin/packages/:id', (c) => hrController.deletePackage(c));

// Consumer-facing self-service package storefront (Beam-paid)
app.get ('/api/v1/packages',                    (c) => hrController.getActivePackages(c));
app.post('/api/v1/packages/:id/purchase',       (c) => hrController.purchasePackage(c));
app.get ('/api/v1/packages/purchases/:id',      (c) => hrController.getPackagePurchaseStatus(c));

// ── HR: Campaign Bonuses ───────────────────────────────────────────────────
app.get   ('/api/v1/admin/campaign-bonuses',     (c) => hrController.getCampaigns(c));
app.post  ('/api/v1/admin/campaign-bonuses',     (c) => hrController.createCampaign(c));
app.put   ('/api/v1/admin/campaign-bonuses/:id', (c) => hrController.updateCampaign(c));
app.delete('/api/v1/admin/campaign-bonuses/:id', (c) => hrController.deleteCampaign(c));

// ── HR: Diligence Rules ────────────────────────────────────────────────────
app.get   ('/api/v1/admin/diligence-rules',     (c) => hrController.getDiligenceRules(c));
app.post  ('/api/v1/admin/diligence-rules',     (c) => hrController.createDiligenceRule(c));
app.put   ('/api/v1/admin/diligence-rules/:id', (c) => hrController.updateDiligenceRule(c));
app.delete('/api/v1/admin/diligence-rules/:id', (c) => hrController.deleteDiligenceRule(c));

// ── HR: Attendance ─────────────────────────────────────────────────────────
app.get   ('/api/v1/admin/attendance', (c) => hrController.getAttendance(c));
app.post  ('/api/v1/admin/attendance', (c) => hrController.upsertAttendance(c));
app.delete('/api/v1/admin/attendance', (c) => hrController.deleteAttendance(c));

// ── HR: Leave Requests ─────────────────────────────────────────────────────
app.get ('/api/v1/admin/leave-requests',          (c) => hrController.getLeaveRequests(c));
app.post('/api/v1/admin/leave-requests',           (c) => hrController.createLeaveRequest(c));
app.put ('/api/v1/admin/leave-requests/:id/status',(c) => hrController.updateLeaveStatus(c));

// ── HR: Leave Policies ─────────────────────────────────────────────────────
app.get ('/api/v1/admin/leave-policies', (c) => hrController.getLeavePolicies(c));
app.post('/api/v1/admin/leave-policies', (c) => hrController.upsertLeavePolicy(c));

// ── HR: Expense Advances ────────────────────────────────────────────────────
app.get('/api/v1/admin/expense-advances',            (c) => hrController.getExpenseAdvances(c));
app.post('/api/v1/admin/expense-advances',           (c) => hrController.createExpenseAdvance(c));
app.put('/api/v1/admin/expense-advances/:id/status', (c) => hrController.updateExpenseStatus(c));

// ── HR: Payouts ─────────────────────────────────────────────────────────────
app.get('/api/v1/admin/incentive-summary', (c) => hrController.getMyIncentiveSummary(c));
app.get('/api/v1/admin/payouts',         (c) => hrController.getPayouts(c));
app.post('/api/v1/admin/payouts',        (c) => hrController.createPayout(c));
app.put('/api/v1/admin/payouts/:id/pay',    (c) => hrController.markPayoutPaid(c));
app.post('/api/v1/admin/payouts/generate', (c) => hrController.generatePayout(c));
app.post('/api/v1/admin/payouts/generate-all', (c) => hrController.generatePayoutForAll(c));

// ── Calendars ───────────────────────────────────────────────────────────────
// ================= CONSENT DOCUMENTS (PDPA) =================
// The public reads are public on purpose: a privacy notice nobody can open
// without an account is not a notice, and a form asking for consent has to be
// able to show the wording to a guest. Writes sit under /admin with the rest of
// the CRM. See migration 0119.
app.get   ('/api/v1/consent-documents',                       (c) => consentController.listPublic(c));
app.get   ('/api/v1/consent-documents/key/:key',              (c) => consentController.getPublicByKey(c));
app.get   ('/api/v1/consent-documents/:id/versions/:version',  (c) => consentController.getVersion(c));

app.get   ('/api/v1/admin/consent-documents',                 (c) => consentController.list(c));
app.get   ('/api/v1/admin/consent-documents/active',          (c) => consentController.listActive(c));
app.post  ('/api/v1/admin/consent-documents',                 (c) => consentController.create(c));
app.get   ('/api/v1/admin/consent-documents/:id/versions',     (c) => consentController.listVersions(c));
app.put   ('/api/v1/admin/consent-documents/:id',             (c) => consentController.update(c));
app.post  ('/api/v1/admin/consent-documents/:id/retire',      (c) => consentController.retire(c));
app.post  ('/api/v1/admin/consent-documents/:id/restore',     (c) => consentController.restore(c));

app.get   ('/api/v1/admin/calendars',              (c) => calendarController.getCalendars(c));
app.post  ('/api/v1/admin/calendars',              (c) => calendarController.createCalendar(c));
app.put   ('/api/v1/admin/calendars/:id',          (c) => calendarController.updateCalendar(c));
app.delete('/api/v1/admin/calendars/:id',          (c) => calendarController.deleteCalendar(c));
app.get   ('/api/v1/admin/calendar-slot-rules',    (c) => calendarController.getSlotRules(c));
app.post  ('/api/v1/admin/calendar-slot-rules',    (c) => calendarController.createSlotRule(c));
app.put   ('/api/v1/admin/calendar-slot-rules/:id',(c) => calendarController.updateSlotRule(c));
app.delete('/api/v1/admin/calendar-slot-rules/:id',(c) => calendarController.deleteSlotRule(c));
app.get   ('/api/v1/admin/calendar-holidays',      (c) => calendarController.getHolidays(c));
app.post  ('/api/v1/admin/calendar-holidays',      (c) => calendarController.createHoliday(c));
app.delete('/api/v1/admin/calendar-holidays/:id',  (c) => calendarController.deleteHoliday(c));
app.get   ('/api/v1/admin/calendar-day-labels',      (c) => calendarController.getDayLabels(c));
app.post  ('/api/v1/admin/calendar-day-labels',      (c) => calendarController.saveDayLabel(c));
app.delete('/api/v1/admin/calendar-day-labels/:id',  (c) => calendarController.deleteDayLabel(c));
app.get   ('/api/v1/admin/calendar-slots/upcoming', (c) => calendarController.getUpcomingSlots(c));
app.get   ('/api/v1/admin/calendar-slots/courses-with-rounds', (c) => calendarController.getCoursesWithRounds(c));
app.get   ('/api/v1/admin/calendar-slots/available',(c) => calendarController.getAvailableSlots(c));

// ── Service Queue ───────────────────────────────────────────────────────────
app.get   ('/api/v1/admin/queue',              (c) => queueController.getQueue(c));
app.post  ('/api/v1/admin/queue',              (c) => queueController.createQueueItem(c));
app.put   ('/api/v1/admin/queue/:id/status',   (c) => queueController.updateQueueStatus(c));
app.put   ('/api/v1/admin/queue/:id/staff',    (c) => queueController.assignStaff(c));
app.patch ('/api/v1/admin/queue/:id',          (c) => queueController.updateQueueItem(c));
app.delete('/api/v1/admin/queue/:id',          (c) => queueController.deleteQueueItem(c));

// ── Orders (POS) ────────────────────────────────────────────────────────────
app.get   ('/api/v1/admin/orders',            (c) => orderController.getOrders(c));
app.post  ('/api/v1/admin/orders',            (c) => orderController.createOrder(c));
app.get   ('/api/v1/admin/orders/:id',        (c) => orderController.getOrderById(c));
app.put   ('/api/v1/admin/orders/:id/pay',    (c) => orderController.updatePaymentStatus(c));
app.post  ('/api/v1/admin/orders/:id/cancel', (c) => orderController.cancelOrder(c));
app.delete('/api/v1/admin/orders/:id',        (c) => orderController.deleteOrder(c));

// ── Course Materials ────────────────────────────────────────────────────────
app.get   ('/api/v1/admin/courses/:courseId/materials',   (c) => courseMaterialController.getMaterials(c));
app.post  ('/api/v1/admin/courses/:courseId/materials',   (c) => courseMaterialController.upsertMaterial(c));
app.delete('/api/v1/admin/course-materials/:id',          (c) => courseMaterialController.deleteMaterial(c));
app.post  ('/api/v1/admin/bookings/:bookingId/complete',  (c) => courseMaterialController.completeClass(c));
app.post  ('/api/v1/admin/bookings/:bookingId/cancel',    (c) => courseMaterialController.cancelBooking(c));
app.patch ('/api/v1/admin/bookings/:id/status',           (c) => adminController.updateBookingStatus(c));
app.get   ('/api/v1/admin/bookings/:id/transactions',     (c) => adminController.getBookingTransactions(c));
app.get   ('/api/v1/admin/bookings/:id/form-answers',     (c) => adminController.getBookingFormAnswers(c));
app.put   ('/api/v1/admin/bookings/:id/form-answers',     (c) => adminController.updateBookingFormAnswers(c));
app.get   ('/api/v1/admin/form-submissions',               (c) => adminController.getFormSubmissionsBulk(c));
app.post  ('/api/v1/admin/bookings/:id/pay',              (c) => adminController.payBooking(c));
app.post  ('/api/v1/admin/transactions/:id/void',         (c) => adminController.voidTransaction(c));

// ── Reports ─────────────────────────────────────────────────────────────────
app.get('/api/v1/admin/reports/transactions',   (c) => reportController.getTransactions(c));
app.get('/api/v1/admin/reports/daily-sales',    (c) => reportController.getDailySales(c));
app.get('/api/v1/admin/reports/monthly-sales',  (c) => reportController.getMonthlySales(c));
app.get('/api/v1/admin/reports/best-sellers',   (c) => reportController.getBestSellers(c));
app.get('/api/v1/admin/reports/busiest-days',   (c) => reportController.getBusiestDays(c));
app.get('/api/v1/admin/reports/kpis',           (c) => reportController.getSummaryKPIs(c));
app.get('/api/v1/admin/reports/tag-attribution', (c) => reportController.getTagAttribution(c));
app.get('/api/v1/admin/reports/tag-attribution/people', (c) => reportController.getTagAttributionPeople(c));
app.get('/api/v1/admin/reports/tag-clicks', (c) => reportController.getTagClicks(c));

// Public preview — see RegistrationFormController.getFormPreview for why it
// sits outside /admin.
app.get('/api/v1/registration-forms/:id/preview', (c) => registrationFormController.getFormPreview(c));

app.get('/api/v1/admin/registration-forms',      (c) => registrationFormController.listForms(c));
app.post('/api/v1/admin/registration-forms',     (c) => registrationFormController.createForm(c));
app.get('/api/v1/admin/registration-forms/:id',  (c) => registrationFormController.getForm(c));
app.get('/api/v1/admin/registration-forms/:id/team-availability', (c) => registrationFormController.getTeamAvailability(c));
app.put('/api/v1/admin/registration-forms/:id/team-round-capacity', (c) => registrationFormController.setTeamRoundCapacity(c));
app.put('/api/v1/admin/registration-forms/:id',  (c) => registrationFormController.updateForm(c));
app.delete('/api/v1/admin/registration-forms/:id', (c) => registrationFormController.deleteForm(c));

app.get('/api/v1/admin/survey-forms',           (c) => surveyController.listForms(c));
app.post('/api/v1/admin/survey-forms',          (c) => surveyController.createForm(c));
app.get('/api/v1/admin/survey-forms/:id',       (c) => surveyController.getForm(c));
app.put('/api/v1/admin/survey-forms/:id',       (c) => surveyController.updateForm(c));
app.delete('/api/v1/admin/survey-forms/:id',    (c) => surveyController.deleteForm(c));
app.get('/api/v1/admin/survey-forms/:id/submissions', (c) => surveyController.listSubmissions(c));
app.delete('/api/v1/admin/survey-forms/:id/test-submissions', (c) => surveyController.clearTestSubmissions(c));
app.post('/api/v1/admin/survey-forms/:id/import', (c) => surveyController.importSubmissions(c));
app.get('/api/v1/admin/round-links',               (c) => sessionController.listRoundLinks(c));
app.post('/api/v1/admin/round-links',              (c) => sessionController.createRoundLink(c));
app.delete('/api/v1/admin/round-links/:id',        (c) => sessionController.revokeRoundLink(c));
app.get('/api/v1/admin/survey-sessions',           (c) => sessionController.list(c));
app.post('/api/v1/admin/survey-sessions',          (c) => sessionController.create(c));
app.get('/api/v1/admin/survey-sessions/:id',       (c) => sessionController.get(c));
app.put('/api/v1/admin/survey-sessions/:id',       (c) => sessionController.update(c));
app.delete('/api/v1/admin/survey-sessions/:id',    (c) => sessionController.remove(c));
app.get('/api/v1/admin/survey-sessions/:id/submissions', (c) => sessionController.listSubmissions(c));
app.get('/api/v1/admin/broadcasts',                 (c) => broadcastController.list(c));
app.post('/api/v1/admin/broadcasts',                (c) => broadcastController.create(c));
app.post('/api/v1/admin/broadcasts/preview-audience',(c) => broadcastController.previewAudience(c));
app.get('/api/v1/admin/broadcasts/:id',             (c) => broadcastController.get(c));
app.put('/api/v1/admin/broadcasts/:id',             (c) => broadcastController.update(c));
app.delete('/api/v1/admin/broadcasts/:id',          (c) => broadcastController.remove(c));
app.post('/api/v1/admin/broadcasts/:id/launch',     (c) => broadcastController.launch(c));
app.post('/api/v1/admin/broadcasts/:id/cancel',     (c) => broadcastController.cancel(c));
app.post('/api/v1/admin/broadcasts/drain',          (c) => broadcastController.drainNow(c));

app.get('/api/v1/admin/sms/reminder-candidates', (c) => smsController.getReminderCandidates(c));
app.post('/api/v1/admin/sms/send-reminder', (c) => smsController.sendReminder(c));
app.get('/api/v1/admin/sms/rounds', (c) => smsController.getRounds(c));
app.get('/api/v1/admin/sms/non-registered-members', (c) => smsController.getNonRegisteredMembers(c));
app.get('/api/v1/admin/sms/unsent-confirmations', (c) => smsController.getUnsentConfirmations(c));
app.post('/api/v1/admin/sms/resend-confirmation', (c) => smsController.resendConfirmation(c));

app.post('/api/v1/admin/checkin/no-show',             (c) => checkinController.setNoShow(c));
app.get('/api/v1/admin/checkin/rounds',               (c) => checkinController.rounds(c));
app.get('/api/v1/admin/checkin/round-attendance',     (c) => checkinController.roundAttendance(c));
app.get('/api/v1/admin/checkin/round-teams',          (c) => checkinController.roundTeams(c));
app.get('/api/v1/admin/courses/:id/checkin-actions',  (c) => checkinController.getActions(c));
app.put('/api/v1/admin/courses/:id/checkin-actions',  (c) => checkinController.saveActions(c));
app.get('/api/v1/admin/checkin/lookup/:token',        (c) => checkinController.lookup(c));
app.get('/api/v1/admin/checkin/search-by-phone/:phone', (c) => checkinController.searchByPhone(c));
app.post('/api/v1/admin/checkin/bulk',                 (c) => checkinController.bulkCheck(c));
app.post('/api/v1/admin/checkin/:bookingId/actions/:actionId/toggle', (c) => checkinController.toggleAction(c));
app.get('/api/v1/admin/checkin/:bookingId/survey-history', (c) => checkinController.surveyHistory(c));

// Distributable check-in links — a CRM admin creates a PIN-protected link
// (see CHECKIN_ACCESS_ROUTES/verifyPin below) to hand to volunteers who
// shouldn't get a real CRM login, scoped to just the scanner endpoints above.
app.post('/api/v1/admin/checkin-access-links', (c) => checkinAccessController.create(c));
app.get('/api/v1/admin/checkin-access-links', (c) => checkinAccessController.list(c));
app.post('/api/v1/admin/checkin-access-links/:id/revoke', (c) => checkinAccessController.revoke(c));
app.post('/api/v1/admin/checkin-access/:token/verify-pin', (c) => checkinAccessController.verifyPin(c));

// Distributable invite links — same PIN-link shape as check-in access above,
// but scoped to one course+round instead: unlocks that round's hidden
// invite_capacity (see resolveInviteBoostRuleId) for whoever holds the link,
// while the round still shows as ordinarily full to everyone else.
app.post('/api/v1/admin/invite-access-links', (c) => inviteAccessController.create(c));
app.get('/api/v1/admin/invite-access-links', (c) => inviteAccessController.listForRule(c));
app.post('/api/v1/admin/invite-access-links/:id/revoke', (c) => inviteAccessController.revoke(c));
app.post('/api/v1/admin/invite-access/:token/verify-pin', (c) => inviteAccessController.verifyPin(c));
app.get('/api/v1/admin/invite-access/:token/info', (c) => inviteAccessController.info(c));

// Prize draw game. Player routes live under /draw (outside /admin on purpose:
// they carry their own draw_access session, never a CRM login). CRM routes sit
// under /admin/prize-draw so requireCrmAuth protects them.
app.get ('/api/v1/draw/access/:code/info',       (c) => drawController.accessInfo(c));
app.post('/api/v1/draw/access/:code/verify-pin', (c) => drawController.verifyPin(c));
app.get ('/api/v1/draw/session/config',          (c) => drawController.sessionConfig(c));
app.post('/api/v1/draw/session/play',            (c) => drawController.play(c));

// Kidsanuk rhythm-game studio storage (CRM staff only: under /admin so requireCrmAuth applies).
app.get   ('/api/v1/admin/kidsanuk/sets',                       (c) => kidsanukController.listSets(c));
app.get   ('/api/v1/admin/kidsanuk/sets/:id',                   (c) => kidsanukController.getSet(c));
app.put   ('/api/v1/admin/kidsanuk/sets/:id',                   (c) => kidsanukController.saveSet(c));
app.delete('/api/v1/admin/kidsanuk/sets/:id',                   (c) => kidsanukController.deleteSet(c));
app.get   ('/api/v1/admin/kidsanuk/sets/:id/history',           (c) => kidsanukController.listHistory(c));
app.get   ('/api/v1/admin/kidsanuk/sets/:id/history/:hid',      (c) => kidsanukController.getHistory(c));
app.get   ('/api/v1/admin/kidsanuk/beatmap',                    (c) => kidsanukController.getBeatMap(c));
app.put   ('/api/v1/admin/kidsanuk/beatmap',                    (c) => kidsanukController.saveBeatMap(c));

app.get   ('/api/v1/admin/prize-draw/events',                (c) => drawController.listEvents(c));
app.post  ('/api/v1/admin/prize-draw/events',                (c) => drawController.createEvent(c));
app.get   ('/api/v1/admin/prize-draw/events/:id',            (c) => drawController.getEvent(c));
app.put   ('/api/v1/admin/prize-draw/events/:id',            (c) => drawController.updateEvent(c));
app.delete('/api/v1/admin/prize-draw/events/:id',            (c) => drawController.deleteEvent(c));
app.post  ('/api/v1/admin/prize-draw/events/:id/rotate-link',(c) => drawController.rotateLink(c));
app.get   ('/api/v1/admin/prize-draw/events/:id/logs',       (c) => drawController.listLogs(c));
app.post  ('/api/v1/admin/prize-draw/events/:id/categories', (c) => drawController.createCategory(c));
app.put   ('/api/v1/admin/prize-draw/categories/:id',        (c) => drawController.updateCategory(c));
app.delete('/api/v1/admin/prize-draw/categories/:id',        (c) => drawController.deleteCategory(c));
app.post  ('/api/v1/admin/prize-draw/categories/:id/prizes', (c) => drawController.createPrize(c));
app.put   ('/api/v1/admin/prize-draw/categories/:id/prizes/order', (c) => drawController.reorderPrizes(c));
app.put   ('/api/v1/admin/prize-draw/prizes/:id',            (c) => drawController.updatePrize(c));
app.delete('/api/v1/admin/prize-draw/prizes/:id',            (c) => drawController.deletePrize(c));

app.get('/api/v1/promotions/validate',             (c) => adminController.validatePromoCode(c));
app.get('/api/v1/public/liff-config',              (c) => adminController.getPublicLiffConfig(c));

// ── Promotions CRUD ──────────────────────────────────────────────────────────
app.get   ('/api/v1/admin/promotions',          (c) => adminController.getPromotions(c));
app.post  ('/api/v1/admin/promotions',          (c) => adminController.createPromotion(c));
app.put   ('/api/v1/admin/promotions/:id',      (c) => adminController.updatePromotion(c));
app.delete('/api/v1/admin/promotions/:id',      (c) => adminController.deletePromotion(c));

// ── Campaigns CRUD (Auto-applied Sales) ──────────────────────────────────────
app.get   ('/api/v1/admin/campaigns',           (c) => adminController.getCampaigns(c));
app.post  ('/api/v1/admin/campaigns',           (c) => adminController.createCampaign(c));
app.put   ('/api/v1/admin/campaigns/:id',       (c) => adminController.updateCampaign(c));
app.delete('/api/v1/admin/campaigns/:id',       (c) => adminController.deleteCampaign(c));

// ── Booking Status ───────────────────────────────────────────────────────────
// GET /api/v1/bookings/:id/status was removed rather than implemented. It was
// wired to adminController.getBookingStatus, which has never existed, so it
// only ever returned 500 — and nothing in either frontend calls it (the CRM
// uses PATCH /api/v1/admin/bookings/:id/status, a different route entirely).
//
// It also sat outside both requireCrmAuth prefixes (/api/v1/admin/* and
// /api/v1/system/*), so implementing it as written would have published every
// booking's status to anyone willing to count upwards from id=1. If a public
// status lookup is wanted, it needs an unguessable token or a session check,
// which is a deliberate design decision rather than a bug fix.

// ── Redemptions ─────────────────────────────────────────────────────────────
app.post('/api/v1/redemptions',                    (c) => redemptionController.create(c));
app.get ('/api/v1/redemptions/child/:childId',     (c) => redemptionController.listByChild(c));
app.get ('/api/v1/admin/redemptions/pending',      (c) => redemptionController.listPending(c));
app.post('/api/v1/admin/redemptions/:id/claim',    (c) => redemptionController.claim(c));

// Backstop for anything that throws instead of being caught inline (most
// controllers here catch their own errors and return a 500 JSON body, which
// never reaches this — see the explicit sendAlert() calls at the known
// Payment/SMS/booking failure points instead for those).
app.onError((err, c) => {
  // An HTTPException is a decision, not a crash. hono/jwt throws one with its
  // own 401 and response when a token is missing or invalid; flattening that
  // to 500 made an expired session look like a server fault — the consumer
  // app only redirects to login on a 401, so people sat on a broken screen
  // instead — and raised a false alert for every request they made.
  if (err instanceof HTTPException) return err.getResponse();

  console.error('Unhandled error:', err);
  const config = new ConfigService(c.env);
  sendAlert(config.db, 'Unhandled API Error', {
    path: `${c.req.method} ${c.req.path}`,
    error: err.message,
  }).catch(() => {});
  return c.json({ success: false, message: 'Internal server error' }, 500);
});

// 30-day retention cleanup for Api_Call_Logs and System_Logs — runs once a
// day via the Cloudflare Cron Trigger configured in wrangler.toml
// ([triggers]/[env.dev.triggers]). Manual "delete now" buttons in the CRM
// (adminController.clearApiCallLogs / clearSystemLogs) delete on the exact
// same 30-day cutoff, so the automatic and manual paths never disagree.
//
// Two triggers now share this handler (see wrangler.toml): the daily cleanup,
// and a five-minute tick that drains the broadcast queue. The drain runs on
// every tick regardless of which cron fired — it is a cheap no-op when nothing
// is queued, and skipping it on the daily tick would mean a campaign launched
// at 18:59 sitting still for the one tick that matters least.
const DAILY_CRON = '0 19 * * *';

async function scheduled(event: ScheduledEvent, env: Bindings, _ctx: ExecutionContext) {
  const config = new ConfigService(env);

  // Abandoned checkouts used to be cleared by whoever happened to load a
  // calendar next; it belongs here, off the request path. Runs on both crons —
  // the five-minute one does the work, the daily one costs nothing extra.
  try {
    await new CalendarRepository(config.db).expirePendingBookings();
  } catch (err) {
    console.error('Expiring pending bookings failed:', err);
  }

  if (event.cron === DAILY_CRON) {
    const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    try {
      await config.db.prepare('DELETE FROM Api_Call_Logs WHERE created_at < ?').bind(cutoff).run();
      await config.db.prepare('DELETE FROM System_Logs WHERE created_at < ?').bind(cutoff).run();
    } catch (err) {
      console.error('Scheduled log cleanup failed:', err);
    }
  }

  try {
    await drainBroadcasts(config.db, config);
  } catch (err) {
    console.error('Broadcast drain failed:', err);
  }
}

export default { fetch: app.fetch, scheduled };
