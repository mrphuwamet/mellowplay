import React, { useEffect, useMemo, useState, Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, Navigate } from 'react-router-dom';
import { useGuardedNavigate } from './utils/unsavedChanges';
import {
  Alert,
  AppBar,
  Avatar,
  Box,
  Button,
  Chip,
  Collapse,
  Container,
  Dialog,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Menu,
  MenuItem,
  Toolbar,
  Typography,
  CircularProgress,
  Tooltip,
} from '@mui/material';
import {
  AccessTime as OTIcon,
  AccountBalanceWallet as ExpenseIcon,
  EventAvailable as LeaveIcon,
  AutoStories as SkillsLibIcon,
  Badge as BadgeIcon,
  CalendarMonth as ScheduleIcon,
  Dashboard as DashboardIcon,
  EventNote as BookingIcon,
  QrCodeScanner as CheckinScannerMenuIcon,
  ExpandLess,
  ExpandMore,
  Menu as MenuIcon,
  ChevronLeft as ChevronLeftIcon,
  ChevronRight as ChevronRightIcon,
  HistoryEdu as ReportIcon,
  Logout as LogoutIcon,
  MonetizationOn as IncentiveIcon,
  Payments as PayoutIcon,
  People as PeopleIcon,
  PointOfSale as PosIcon,
  Security as SecurityIcon,
  Http as ApiLogsMenuIcon,
  Settings as SettingsIcon,
  Store as StoreIcon,
  SwapHoriz as SwitchIcon,
  AccountBalance as FinanceIcon,
  Inventory2 as PackageIcon,
  Campaign as CampaignMenuIcon,
  Storefront as ShopIcon,
  QueuePlayNext as QueueMenuIcon,
  MiscellaneousServices as ServiceMenuIcon,
  Inventory as ProductMenuIcon,
  Warehouse as StockMenuIcon,
  CardGiftcard as GiftMenuIcon,
  LocalActivity as TicketIcon,
  LocalOffer as PromoIcon,
  Feed as NewsFeedMenuIcon,
  Flag as CommunityModerationMenuIcon,
  Campaign as AdsMenuIcon,
  Grade as StampImageMenuIcon,
  WorkspacePremium as CertificateMenuIcon,
  TrendingUp as SalesMenuIcon,
  EventSeat as BookingOverviewMenuIcon,
  Link as TagAttributionMenuIcon,
  Assignment as RegistrationFormMenuIcon,
  Quiz as SurveyMenuIcon,
  Gavel as ConsentMenuIcon,
  Lock as LockMenuIcon,
  Celebration as EventMenuIcon,
  MiscellaneousServices as CourseServiceMenuIcon,
  ManageSearch as ChildDirectoryMenuIcon,
  Sms as SmsMenuIcon,
  EmojiEvents as TournamentMenuIcon,
  VolumeUp as AnnouncerMenuIcon,
} from '@mui/icons-material';
import logo from './assets/logo.svg';

import Dashboard from './pages/Dashboard';
import DashboardBookings from './pages/DashboardBookings';
import Login from './pages/Login';
import ResetPassword from './pages/ResetPassword';
import UserManagement from './pages/UserManagement';
import ChildrenDirectory from './pages/ChildrenDirectory';
import BookingManagement from './pages/BookingManagement';
import CheckinScanner from './pages/CheckinScanner';
import CheckinAccessScanner from './pages/CheckinAccessScanner';
import CrmUserManagement from './pages/CrmUserManagement';
import CourseManagement from './pages/CourseManagement';
import RegistrationFormManagement from './pages/RegistrationFormManagement';
import SurveyManagement from './pages/SurveyManagement';
import ConsentDocumentManagement from './pages/ConsentDocumentManagement';
import PrizeDrawManagement from './pages/PrizeDrawManagement';
import MessageLogs from './pages/MessageLogs';
import BroadcastManagement from './pages/BroadcastManagement';
import SurveyResponses from './pages/SurveyResponses';
import SurveyPayments from './pages/SurveyPayments';
import SmsNotifications from './pages/SmsNotifications';
import IncentiveTracking from './pages/IncentiveTracking';
import MySchedule from './pages/MySchedule';
import AttendanceManagement from './pages/AttendanceManagement';
import LeaveManagement from './pages/LeaveManagement';
import ExpenseAdvance from './pages/ExpenseAdvance';
import Payout from './pages/Payout';
import SystemSettings from './pages/SystemSettings';
import MyProfile from './pages/MyProfile';
import RolePermissionManagement from './pages/RolePermissionManagement';
import SkillsLibraryManagement from './pages/SkillsLibraryManagement';
import PackageManagement from './pages/PackageManagement';
import CampaignManagement from './pages/CampaignManagement';
import ServiceManagement from './pages/ServiceManagement';
import ProductManagement from './pages/ProductManagement';
import StockManagement from './pages/StockManagement';
import CalendarManagement from './pages/CalendarManagement';
import CouponManagement from './pages/CouponManagement';
import PromotionManagement from './pages/PromotionManagement';
import SaleCampaignManagement from './pages/SaleCampaignManagement';
import Reports from './pages/Reports';
import ClassBooking from './pages/ClassBooking';
import ServiceQueueBoard from './pages/ServiceQueueBoard';
import POSNew from './pages/POSNew';
import POSBookingView from './pages/POSBookingView';
import POSSalesHistory from './pages/POSSalesHistory';
import RedemptionManagement from './pages/RedemptionManagement';
import RewardsManagement from './pages/RewardsManagement';
import NewsFeedManagement from './pages/NewsFeedManagement';
import EventAlbumManagement from './pages/EventAlbumManagement';
import CommunityModeration from './pages/CommunityModeration';
import AdsManagement from './pages/AdsManagement';
import BirthdayWishManagement from './pages/BirthdayWishManagement';
import StampImageManagement from './pages/StampImageManagement';
import TournamentManagement from './pages/TournamentManagement';
import CertificateDesigner from './pages/CertificateDesigner';
import BookingAnnouncer from './pages/BookingAnnouncer';
import { SystemLogs } from './pages/SystemLogs';
import { ApiCallLogs } from './pages/ApiCallLogs';
import {
  canAccessFeature,
  FeatureKey,
  getRoleDisplayLabel,
  getRoleLabels,
  UserRole,
} from './utils/rolePermissions';

// Code-split: these two dashboards pull in recharts + jspdf/html2canvas and
// are only needed by super_admin-level roles, so keep them out of the main
// bundle for everyone else.
const SalesDashboard = lazy(() => import('./pages/SalesDashboard'));
const TagAttributionDashboard = lazy(() => import('./pages/TagAttributionDashboard'));

const drawerWidth = 280;
// Collapsed keeps the icons: a rail you can still navigate from beats a
// sidebar that disappears and has to be summoned back to move anywhere.
const drawerCollapsedWidth = 72;

// Static path lists per group, used only to decide which group should
// auto-expand for the current URL — kept separate from the permission-
// filtered menuEntries memo below so this doesn't need to be recomputed
// per-permission-change.
const GROUP_PATHS: Record<string, string[]> = {
  dashboard: ['/crm/dashboard/overview', '/crm/dashboard/bookings', '/crm/dashboard/sales', '/crm/dashboard/tag-attribution'],
  people: ['/crm/staff', '/crm/parents'],
  classes: ['/crm/courses', '/crm/events', '/crm/course-services', '/crm/registration-forms', '/crm/consent-documents', '/crm/surveys', '/crm/calendars', '/crm/bookings', '/crm/booking-announcer', '/crm/tournaments', '/crm/certificates', '/crm/sms-notifications'],
  marketing: ['/crm/broadcasts', '/crm/packages', '/crm/coupons', '/crm/promotions', '/crm/sale-campaigns', '/crm/rewards', '/crm/redemptions', '/crm/stamp-images', '/crm/news-feed', '/crm/community-moderation', '/crm/ads'],
  shop: ['/crm/services', '/crm/products', '/crm/stock'],
  finance: ['/crm/my-schedule', '/crm/incentives', '/crm/attendance', '/crm/leave', '/crm/expense-advance', '/crm/payout', '/crm/campaign-bonus'],
  system: ['/crm/reports', '/crm/settings', '/crm/permissions', '/crm/system-logs', '/crm/api-logs', '/crm/message-logs'],
};

interface MenuItemConfig {
  text: string;
  path: string;
  icon: React.ReactNode;
  feature: FeatureKey;
  // When true, the item is always shown (not filtered out) but rendered
  // disabled with a lock icon + tooltip — used for the two gated dashboard
  // tabs so non-privileged roles can see the features exist.
  locked?: boolean;
}

interface MenuGroupConfig {
  type: 'group';
  label: string;
  icon: React.ReactNode;
  groupKey: string;
  children: MenuItemConfig[];
}

type MenuEntry = MenuItemConfig | MenuGroupConfig;

const AccessDenied = () => (
  <Alert severity="warning" sx={{ mt: 2 }}>
    คุณไม่มีสิทธิ์เข้าถึงหน้านี้ กรุณาติดต่อ Super Admin
  </Alert>
);

const PinDialog = ({
  open,
  onClose,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: (pin: string) => void;
}) => {
  const [digits, setDigits] = useState('');
  const [shake, setShake] = useState(false);

  const handleDigit = (d: string) => {
    if (digits.length < 5) setDigits((p) => p + d);
  };
  const handleBack = () => setDigits((p) => p.slice(0, -1));

  React.useEffect(() => {
    if (!open) setDigits('');
  }, [open]);

  // Auto-submits as soon as the 5th digit lands — no separate Confirm tap,
  // matching the consumer app's login PIN pad. A wrong PIN resets `digits`
  // via the 'pin-wrong' listener below, so this can safely re-fire on retry.
  React.useEffect(() => {
    if (digits.length === 5) onConfirm(digits);
  }, [digits]);

  const triggerShake = () => {
    setShake(true);
    setTimeout(() => setShake(false), 500);
  };

  React.useEffect(() => {
    // expose shake trigger to parent via custom event
    const handler = () => { setDigits(''); triggerShake(); };
    window.addEventListener('pin-wrong', handler);
    return () => window.removeEventListener('pin-wrong', handler);
  }, []);

  const numPad = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['', '0', '⌫'],
  ];

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" PaperProps={{ sx: { borderRadius: 4, p: 1 } }}>
      <DialogTitle sx={{ textAlign: 'center', fontWeight: 800, pb: 0 }}>
        ยืนยันตัวตนเพื่อเข้าโหมด CRM
      </DialogTitle>
      <Box sx={{ px: 4, pt: 1, pb: 0, textAlign: 'center' }}>
        <Typography variant="body2" color="text.secondary">กรอก PIN 5 หลัก</Typography>
      </Box>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          gap: 1.5,
          pt: 3,
          pb: 2,
          animation: shake ? 'pinShake 0.4s ease' : 'none',
          '@keyframes pinShake': {
            '0%,100%': { transform: 'translateX(0)' },
            '20%,60%': { transform: 'translateX(-8px)' },
            '40%,80%': { transform: 'translateX(8px)' },
          },
        }}
      >
        {Array.from({ length: 5 }).map((_, i) => (
          <Box
            key={i}
            sx={{
              width: 16,
              height: 16,
              borderRadius: '50%',
              border: '2px solid',
              borderColor: i < digits.length ? 'primary.main' : 'grey.400',
              bgcolor: i < digits.length ? 'primary.main' : 'transparent',
              transition: 'all 0.15s',
            }}
          />
        ))}
      </Box>
      <Box sx={{ px: 4, pb: 3 }}>
        {numPad.map((row, ri) => (
          <Box key={ri} sx={{ display: 'flex', gap: 1.5, mb: 1.5, justifyContent: 'center' }}>
            {row.map((key, ki) => (
              <Button
                key={ki}
                variant={key === '' ? 'text' : 'outlined'}
                disabled={key === ''}
                onClick={() => {
                  if (key === '⌫') handleBack();
                  else handleDigit(key);
                }}
                sx={{
                  width: 64,
                  height: 64,
                  fontSize: key === '⌫' ? '1.3rem' : '1.4rem',
                  fontWeight: 700,
                  borderRadius: 3,
                  minWidth: 0,
                  visibility: key === '' ? 'hidden' : 'visible',
                }}
              >
                {key}
              </Button>
            ))}
          </Box>
        ))}
        <Button fullWidth onClick={onClose} sx={{ mt: 1, borderRadius: 3, fontWeight: 700 }}>
          ยกเลิก
        </Button>
      </Box>
    </Dialog>
  );
};

/**
 * How long a confirmed PIN stays confirmed.
 *
 * The PIN is the lock on the CRM side of a shared counter machine — the thing
 * that stops a POS user wandering into the office screens. Asking for it on
 * every refresh made it a tax on the people it is meant to let through, and a
 * tax that is paid twenty times a day stops being read as a lock at all. A
 * day is the length of a shift: the next person on the machine tomorrow types
 * it again.
 */
const PIN_TTL_MS = 24 * 60 * 60 * 1000;
const pinUnlockKey = (userId: any) => `crm_pin_unlocked_until_${userId}`;

const AppContent = () => {
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isPosMode, setIsPosMode] = useState(false);
  const [permissionTick, setPermissionTick] = useState(0);
  const [roleLabelsMap, setRoleLabelsMap] = useState<Record<string, string>>(getRoleLabels());
  const [crmUnlocked, setCrmUnlocked] = useState(false);
  // Per user, because the key the PIN is checked against is per user too, and
  // a stamp left by one account must not open the screens for the next one to
  // sign in on the same machine.
  useEffect(() => {
    if (!currentUser?.id) return;
    try {
      const until = Number(localStorage.getItem(pinUnlockKey(currentUser.id)) || 0);
      if (until > Date.now()) setCrmUnlocked(true);
    } catch { /* storage unavailable: behave as before and ask */ }
  }, [currentUser?.id]);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Kept in localStorage, not state alone: someone who collapses the menu to
  // get room for a canvas wants it collapsed on the next page too, and on the
  // next visit.
  const [navCollapsed, setNavCollapsed] = useState(() => localStorage.getItem('crm_nav_collapsed') === '1');
  useEffect(() => { localStorage.setItem('crm_nav_collapsed', navCollapsed ? '1' : '0'); }, [navCollapsed]);
  const navWidth = navCollapsed ? drawerCollapsedWidth : drawerWidth;
  const [railFlyout, setRailFlyout] = useState<{ anchorEl: HTMLElement; group: MenuGroupConfig } | null>(null);
  // A flyout anchored to a button that is about to be replaced by the full menu
  // would hang in mid-air, so opening the sidebar closes it.
  useEffect(() => { if (!navCollapsed) setRailFlyout(null); }, [navCollapsed]);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const [key, paths] of Object.entries(GROUP_PATHS)) {
      if (paths.some((p) => window.location.pathname === p)) initial[key] = true;
    }
    return initial;
  });
  const location = useLocation();
  // Guarded, so every menu item, breadcrumb and logo click below asks a screen
  // with unsaved work before walking away from it. One line rather than a
  // check at each of the dozen call sites, none of which would be remembered.
  const navigate = useGuardedNavigate();

  useEffect(() => {
    for (const [key, paths] of Object.entries(GROUP_PATHS)) {
      if (paths.some((p) => location.pathname === p)) {
        setOpenGroups((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
      }
    }
  }, [location.pathname]);

  // Close the mobile nav drawer after picking a page — otherwise it stays
  // open covering the new page until manually dismissed.
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const userJson = localStorage.getItem('crm_user');
    const token = localStorage.getItem('crm_token');
    
    if (userJson && token) {
      setCurrentUser(JSON.parse(userJson));
      // Detect mode from URL if possible
      if (location.pathname.startsWith('/pos')) setIsPosMode(true);
      else if (location.pathname.startsWith('/crm')) setIsPosMode(false);
    } else if (location.pathname !== '/login' && location.pathname !== '/reset-password') {
      navigate('/login');
    }
    setLoading(false);
  }, [location.pathname, navigate]);

  const handleLogout = () => {
    // Signing out is the one deliberate "lock it" gesture there is, so it
    // must not leave the day's unlock behind for whoever sits down next.
    try { if (currentUser?.id) localStorage.removeItem(pinUnlockKey(currentUser.id)); } catch { /* nothing to remove */ }
    setCrmUnlocked(false);
    localStorage.removeItem('crm_token');
    localStorage.removeItem('crm_user');
    setCurrentUser(null);
    navigate('/login');
  };

  const isDarkMode = !isPosMode;

  useEffect(() => {
    const handlePermissionUpdated = () => {
      setPermissionTick((prev) => prev + 1);
      setRoleLabelsMap(getRoleLabels());
    };
    window.addEventListener('permissions-updated', handlePermissionUpdated);
    return () => window.removeEventListener('permissions-updated', handlePermissionUpdated);
  }, []);

  const hasPermission = (feature: FeatureKey) => {
    void permissionTick;
    if (!currentUser) return false;
    return canAccessFeature(currentUser.role, feature);
  };

  const financeChildren: MenuItemConfig[] = useMemo(() => {
    const all: MenuItemConfig[] = [
      { text: 'ตารางงานของฉัน', icon: <ScheduleIcon />, path: '/crm/my-schedule', feature: 'my_schedule' },
      { text: 'ข้อมูลรายได้ (Incentive)', icon: <IncentiveIcon />, path: '/crm/incentives', feature: 'incentives' },
      { text: 'บันทึกวันทำงาน / OT', icon: <OTIcon />, path: '/crm/attendance', feature: 'attendance' },
      { text: 'ระบบลางาน', icon: <LeaveIcon />, path: '/crm/leave', feature: 'leave_requests' },
      { text: 'เบิกเงินสำรองจ่าย', icon: <ExpenseIcon />, path: '/crm/expense-advance', feature: 'expense_advance' },
      { text: 'ระบบ Payout', icon: <PayoutIcon />, path: '/crm/payout', feature: 'payout' },
      { text: 'โบนัสแคมเปญ', icon: <CampaignMenuIcon />, path: '/crm/campaign-bonus', feature: 'campaign_bonus' },
    ];
    return all.filter((item) => hasPermission(item.feature));
  }, [permissionTick, currentUser]);

  const menuEntries = useMemo((): MenuEntry[] => {
    if (!currentUser) return [];
    if (isPosMode) {
      const posItems: MenuItemConfig[] = [
        { text: 'ระบบขาย (POS)',     icon: <PosIcon />,       path: '/pos',               feature: 'pos_dashboard' },
        { text: 'จองคลาสเรียน',      icon: <BookingIcon />,   path: '/pos/class-booking', feature: 'pos_dashboard' },
        { text: 'จองคิวบริการ',       icon: <QueueMenuIcon />, path: '/pos/service-queue', feature: 'pos_dashboard' },
        { text: 'ดูรายการจอง',        icon: <ScheduleIcon />,  path: '/pos/bookings',      feature: 'pos_dashboard' },
        { text: 'ประวัติการขาย',      icon: <StoreIcon />,     path: '/pos/sales-history', feature: 'pos_dashboard' },
      ];
      return posItems.filter((item) => hasPermission(item.feature));
    }

    // Dashboard is its own collapsible group (Overview always visible;
    // Sales shown to everyone but locked+tooltipped when the current role
    // lacks the feature) — everything else below is bucketed into
    // permission-filtered groups so the sidebar reads as ~7 items instead
    // of ~20 when fully expanded.
    const filtered: MenuEntry[] = [
      {
        type: 'group',
        label: 'แดชบอร์ด',
        icon: <DashboardIcon />,
        groupKey: 'dashboard',
        children: [
          { text: 'ภาพรวม', icon: <DashboardIcon />, path: '/crm/dashboard/overview', feature: 'dashboard' },
          { text: 'ภาพรวมการจอง', icon: <BookingOverviewMenuIcon />, path: '/crm/dashboard/bookings', feature: 'dashboard' },
          { text: 'ยอดขายและรายได้', icon: <SalesMenuIcon />, path: '/crm/dashboard/sales', feature: 'dashboard_sales', locked: !hasPermission('dashboard_sales') },
          { text: 'ติดตาม Tag', icon: <TagAttributionMenuIcon />, path: '/crm/dashboard/tag-attribution', feature: 'dashboard_tag_attribution', locked: !hasPermission('dashboard_tag_attribution') },
        ],
      } as MenuGroupConfig,
    ];

    const pushGroup = (groupKey: string, label: string, icon: React.ReactNode, itemsAll: MenuItemConfig[]) => {
      const children = itemsAll.filter((item) => hasPermission(item.feature));
      if (children.length > 0) {
        filtered.push({ type: 'group', label, icon, groupKey, children } as MenuGroupConfig);
      }
    };

    pushGroup('people', 'ผู้ใช้งาน', <PeopleIcon />, [
      { text: 'จัดการพนักงาน', icon: <BadgeIcon />, path: '/crm/staff', feature: 'crm_users' },
      { text: 'จัดการผู้ใช้งาน (ลูกค้า)', icon: <PeopleIcon />, path: '/crm/parents', feature: 'consumer_users' },
      { text: 'ค้นหาเด็ก + ผู้ปกครอง', icon: <ChildDirectoryMenuIcon />, path: '/crm/children-directory', feature: 'consumer_users' },
    ]);

    pushGroup('classes', 'คลาสเรียนและการจอง', <BookingIcon />, [
      { text: 'จัดการข้อมูลคลาส', icon: <ReportIcon />, path: '/crm/courses', feature: 'courses' },
      { text: 'จัดการกิจกรรม (Event)', icon: <EventMenuIcon />, path: '/crm/events', feature: 'courses' },
      { text: 'จัดการบริการ (Service)', icon: <CourseServiceMenuIcon />, path: '/crm/course-services', feature: 'courses' },
      { text: 'จัดการแบบฟอร์มลงทะเบียน', icon: <RegistrationFormMenuIcon />, path: '/crm/registration-forms', feature: 'courses' },
      { text: 'แบบสอบถาม/แบบทดสอบ', icon: <SurveyMenuIcon />, path: '/crm/surveys', feature: 'courses' },
      { text: 'เอกสารความยินยอม (PDPA)', icon: <ConsentMenuIcon />, path: '/crm/consent-documents', feature: 'courses' },
      { text: 'จัดการปฏิทิน', icon: <ScheduleIcon />, path: '/crm/calendars', feature: 'settings' },
      { text: 'รายการลงทะเบียนทั้งหมด', icon: <BookingIcon />, path: '/crm/bookings', feature: 'bookings' },
      { text: 'ประกาศการจองใหม่', icon: <AnnouncerMenuIcon />, path: '/crm/booking-announcer', feature: 'bookings' },
      { text: 'จัดการแข่งขัน', icon: <TournamentMenuIcon />, path: '/crm/tournaments', feature: 'bookings' },
      { text: 'ออกแบบเกียรติบัตร', icon: <CertificateMenuIcon />, path: '/crm/certificates', feature: 'bookings' },
      { text: 'การแจ้งเตือน', icon: <SmsMenuIcon />, path: '/crm/sms-notifications', feature: 'bookings' },
      { text: 'สแกน QR เช็คอิน', icon: <CheckinScannerMenuIcon />, path: '/crm/checkin-scanner', feature: 'bookings' },
    ]);

    pushGroup('marketing', 'การตลาดและสิทธิประโยชน์', <CampaignMenuIcon />, [
      { text: 'จัดการแพ็คเกจ', icon: <PackageIcon />, path: '/crm/packages', feature: 'packages' },
      { text: 'จัดการคูปอง', icon: <TicketIcon />, path: '/crm/coupons', feature: 'packages' },
      { text: 'จัดการโปรโมชัน', icon: <PromoIcon />, path: '/crm/promotions', feature: 'packages' },
      { text: 'จัดการแคมเปญลดราคา', icon: <CampaignMenuIcon />, path: '/crm/sale-campaigns', feature: 'packages' },
      { text: 'จัดการของรางวัล', icon: <GiftMenuIcon />, path: '/crm/rewards', feature: 'bookings' },
      { text: 'รายการแลกของรางวัล', icon: <GiftMenuIcon />, path: '/crm/redemptions', feature: 'bookings' },
      { text: 'จับรางวัล (Prize Draw)', icon: <GiftMenuIcon />, path: '/crm/prize-draw', feature: 'packages' },
      { text: 'แสตมป์ & เหรียญรางวัล', icon: <StampImageMenuIcon />, path: '/crm/stamp-images', feature: 'stamp_images' },
      { text: 'จัดการฟีดข่าวสาร', icon: <NewsFeedMenuIcon />, path: '/crm/news-feed', feature: 'news_feed' },
      { text: 'อัลบั้มรูปกิจกรรม', icon: <NewsFeedMenuIcon />, path: '/crm/event-albums', feature: 'news_feed' },
      { text: 'ตรวจสอบโพสต์ชุมชน', icon: <CommunityModerationMenuIcon />, path: '/crm/community-moderation', feature: 'news_feed' },
      { text: 'คลังคำอวยพรวันเกิด', icon: <NewsFeedMenuIcon />, path: '/crm/birthday-wishes', feature: 'news_feed' },
      { text: 'โฆษณาในฟีด', icon: <AdsMenuIcon />, path: '/crm/ads', feature: 'ads' },
      { text: 'ส่งข่าวสาร/ประชาสัมพันธ์', icon: <CampaignMenuIcon />, path: '/crm/broadcasts', feature: 'settings' },
    ]);

    pushGroup('shop', 'สินค้าและบริการ', <ShopIcon />, [
      { text: 'จัดการบริการ', icon: <ServiceMenuIcon />, path: '/crm/services', feature: 'services' },
      { text: 'จัดการรายการสินค้า', icon: <ProductMenuIcon />, path: '/crm/products', feature: 'products' },
      { text: 'จัดการสต๊อก', icon: <StockMenuIcon />, path: '/crm/stock', feature: 'stock' },
    ]);

    if (financeChildren.length > 0) {
      filtered.push({
        type: 'group',
        label: 'การเงินและบุคลากร',
        icon: <FinanceIcon />,
        groupKey: 'finance',
        children: financeChildren,
      } as MenuGroupConfig);
    }

    pushGroup('system', 'ระบบ', <SettingsIcon />, [
      { text: 'รายงาน', icon: <ReportIcon />, path: '/crm/reports', feature: 'dashboard' },
      { text: 'ตั้งค่าระบบและสาขา', icon: <SettingsIcon />, path: '/crm/settings', feature: 'settings' },
      { text: 'จัดการสิทธิ์เข้าถึง', icon: <SecurityIcon />, path: '/crm/permissions', feature: 'permissions' },
      { text: 'System Logs', icon: <SecurityIcon />, path: '/crm/system-logs', feature: 'settings' },
      { text: 'API Call Logs', icon: <ApiLogsMenuIcon />, path: '/crm/api-logs', feature: 'settings' },
      { text: 'ประวัติส่งอีเมล/SMS', icon: <SmsMenuIcon />, path: '/crm/message-logs', feature: 'settings' },
    ]);

    return filtered;
  }, [isPosMode, permissionTick, currentUser, financeChildren]);

  const getRoleInfo = (role: string) => {
    switch (role) {
      case 'super_admin':
        return { label: getRoleDisplayLabel(role, roleLabelsMap), color: 'error' };
      case 'play_facilitator':
        return { label: getRoleDisplayLabel(role, roleLabelsMap), color: 'success' };
      case 'operator':
        return { label: getRoleDisplayLabel(role, roleLabelsMap), color: 'info' };
      default:
        return { label: getRoleDisplayLabel(role, roleLabelsMap), color: 'default' };
    }
  };

  const protect = (feature: FeatureKey, element: React.ReactNode) =>
    hasPermission(feature) ? element : <AccessDenied />;

  const roleInfo = getRoleInfo(currentUser?.role || '');

  /**
   * The sidebar at 72px.
   *
   * A group cannot show its children below itself here — there is no room for
   * their labels — so it opens them in a flyout instead, which is what every
   * icon rail that has grouped navigation does. Built from the same
   * menuEntries as the full menu, so permissions, locking and active state are
   * decided in exactly one place.
   */
  const railButton = (opts: {
    key: string; icon: React.ReactNode; label: string; active: boolean;
    onClick: (e: React.MouseEvent<HTMLElement>) => void;
  }) => (
    <Tooltip key={opts.key} title={opts.label} placement="right" arrow>
      <IconButton
        onClick={opts.onClick}
        sx={{
          width: 44, height: 44, borderRadius: 2.5, position: 'relative',
          color: opts.active
            ? (isDarkMode ? 'white' : 'primary.main')
            : (isDarkMode ? 'rgba(255,255,255,0.65)' : 'text.secondary'),
          bgcolor: opts.active
            ? (isDarkMode ? 'rgba(255,255,255,0.10)' : 'rgba(116,82,214,0.10)')
            : 'transparent',
          // A left accent as well as a tint: at this size the tint alone is
          // easy to miss, and which section you are in is the one thing the
          // rail still has to say.
          '&::before': opts.active ? {
            content: '""', position: 'absolute', left: -10, top: 10, bottom: 10,
            width: 3, borderRadius: 3, bgcolor: isDarkMode ? 'secondary.main' : 'primary.main',
          } : undefined,
          '&:hover': { bgcolor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(116,82,214,0.06)' },
        }}
      >
        {opts.icon}
      </IconButton>
    </Tooltip>
  );

  const collapsedDrawer = (
    <Box sx={{
      height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center',
      bgcolor: isDarkMode ? '#1e293b' : 'white',
      color: isDarkMode ? 'white' : 'text.primary',
    }}>
      {/* The logo box, not the wordmark: a 48px-wide lockup in a 72px rail is
          the cropped mess this replaces. */}
      <Box sx={{ py: 2.5 }}>
        <Box
          onClick={() => navigate('/crm')}
          sx={{
            width: 40, height: 40, borderRadius: 2.5, cursor: 'pointer',
            bgcolor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(116,82,214,0.08)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <img src={logo} alt="Mellow Play" style={{ width: 26, filter: isDarkMode ? 'brightness(0) invert(1)' : 'none' }} />
        </Box>
      </Box>

      <Tooltip title={`${currentUser?.fullName || currentUser?.name || 'Admin'} · ${roleInfo.label}`} placement="right" arrow>
        <Avatar
          onClick={() => navigate('/profile')}
          sx={{
            bgcolor: isDarkMode ? 'secondary.main' : 'primary.main',
            width: 36, height: 36, fontSize: '0.9rem', fontWeight: 600, cursor: 'pointer', mb: 1.5,
          }}
        >
          {currentUser?.fullName?.[0] || currentUser?.name?.[0] || 'A'}
        </Avatar>
      </Tooltip>

      <Divider flexItem sx={{ mx: 1.5, opacity: 0.5, bgcolor: isDarkMode ? 'rgba(255,255,255,0.1)' : 'divider' }} />

      <Stack spacing={0.5} alignItems="center" sx={{ flexGrow: 1, overflowY: 'auto', overflowX: 'hidden', py: 1.5, width: '100%', '&::-webkit-scrollbar': { width: 0 } }}>
        {menuEntries.map(entry => {
          if ((entry as MenuGroupConfig).type === 'group') {
            const group = entry as MenuGroupConfig;
            return railButton({
              key: group.groupKey,
              icon: group.icon,
              label: group.label,
              active: group.children.some(ch => location.pathname === ch.path),
              onClick: e => setRailFlyout({ anchorEl: e.currentTarget, group }),
            });
          }
          const item = entry as MenuItemConfig;
          return railButton({
            key: item.text,
            icon: item.icon,
            label: item.text,
            active: location.pathname === item.path,
            onClick: () => navigate(item.path),
          });
        })}
      </Stack>

      <Divider flexItem sx={{ mx: 1.5, opacity: 0.5, bgcolor: isDarkMode ? 'rgba(255,255,255,0.1)' : 'divider' }} />

      <Stack spacing={1} alignItems="center" sx={{ py: 2 }}>
        <Tooltip title={isPosMode ? 'สลับไปโหมด CRM' : 'สลับไปโหมด POS'} placement="right" arrow>
          <IconButton
            onClick={() => {
              if (isPosMode) { setIsPosMode(false); navigate('/crm'); }
              else { setCrmUnlocked(false); setIsPosMode(true); navigate('/pos'); }
            }}
            sx={{
              width: 44, height: 44, borderRadius: 2.5, color: 'white',
              bgcolor: isDarkMode ? 'secondary.main' : 'primary.main',
              '&:hover': { bgcolor: isDarkMode ? 'secondary.dark' : 'primary.dark' },
            }}
          >
            <SwitchIcon />
          </IconButton>
        </Tooltip>
        <Tooltip title="ออกจากระบบ" placement="right" arrow>
          <IconButton onClick={handleLogout} sx={{ width: 44, height: 44, borderRadius: 2.5, color: isDarkMode ? 'rgba(255,255,255,0.65)' : 'text.secondary' }}>
            <LogoutIcon />
          </IconButton>
        </Tooltip>
      </Stack>

      {/* The children a group would have shown below itself, shown beside it
          instead. Labels are the whole point of opening it, so they are here in
          full — locking and all. */}
      <Menu
        open={!!railFlyout}
        anchorEl={railFlyout?.anchorEl}
        onClose={() => setRailFlyout(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        MenuListProps={{ dense: true }}
        slotProps={{ paper: { sx: { ml: 1, minWidth: 220, borderRadius: 2.5 } } }}
      >
        <Typography variant="caption" sx={{ px: 2, py: 1, display: 'block', fontWeight: 800, color: 'text.disabled' }}>
          {railFlyout?.group.label}
        </Typography>
        {(railFlyout?.group.children || []).map(child => (
          <MenuItem
            key={child.text}
            disabled={!!child.locked}
            selected={location.pathname === child.path}
            onClick={() => { if (!child.locked) { navigate(child.path); setRailFlyout(null); } }}
            sx={{ borderRadius: 1.5, mx: 0.5, fontWeight: 600, fontSize: '0.85rem' }}
          >
            <ListItemIcon sx={{ minWidth: 32, color: 'inherit' }}>{child.icon}</ListItemIcon>
            {child.text}
            {child.locked && <LockMenuIcon sx={{ fontSize: 15, opacity: 0.6, ml: 'auto' }} />}
          </MenuItem>
        ))}
      </Menu>
    </Box>
  );

  const drawer = (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: isDarkMode ? '#1e293b' : 'white',
        color: isDarkMode ? 'white' : 'text.primary',
        transition: 'all 0.3s',
      }}
    >
      <Box sx={{ px: 3, py: 4, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
        <img src={logo} alt="Mellow Play" style={{ height: 48, filter: isDarkMode ? 'brightness(0) invert(1)' : 'none' }} />
        <Typography
          variant="h6"
          color={isDarkMode ? 'inherit' : 'primary'}
          sx={{ fontWeight: 500, fontSize: '1.15rem', letterSpacing: '-0.01em', textAlign: 'center' }}
        >
          {isPosMode ? 'Mellow Play POS' : 'Mellow Play CRM'}
        </Typography>
      </Box>

      <Box sx={{ px: 2, pb: 2 }}>
        <Box
          onClick={() => navigate('/profile')}
          sx={{
            px: 1.5,
            py: 1,
            bgcolor: isDarkMode ? 'rgba(255,255,255,0.05)' : 'rgba(116, 82, 214, 0.04)',
            borderRadius: 2.5,
            border: '1px solid',
            borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(116, 82, 214, 0.08)',
            display: 'flex',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 1.5,
            cursor: 'pointer',
            transition: 'all 0.2s',
            '&:hover': {
              bgcolor: isDarkMode ? 'rgba(255,255,255,0.1)' : 'rgba(116, 82, 214, 0.08)',
              borderColor: isDarkMode ? 'rgba(255,255,255,0.2)' : 'rgba(116, 82, 214, 0.2)',
            },
          }}
        >
          <Avatar
            sx={{ bgcolor: isDarkMode ? 'secondary.main' : 'primary.main', width: 34, height: 34, fontSize: '0.95rem', fontWeight: 500, flexShrink: 0 }}
          >
            {currentUser?.fullName?.[0] || currentUser?.name?.[0] || 'A'}
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="body2"
              sx={{ fontWeight: 600, lineHeight: 1.3, fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
            >
              {currentUser?.fullName || currentUser?.name || 'Admin'}
            </Typography>
            <Chip
              label={roleInfo.label}
              color={roleInfo.color as any}
              size="small"
              sx={{ fontWeight: 700, fontSize: '9px', height: 16, mt: 0.3, '& .MuiChip-label': { px: 0.75 } }}
            />
            {(currentUser?.role === 'super_admin' || currentUser?.selectedBranchName) && (
              <Typography variant="caption" sx={{ display: 'block', mt: 0.5, fontWeight: 700, color: 'primary.main' }}>
                สาขา: {currentUser?.role === 'super_admin' ? 'ทุกสาขา' : currentUser?.selectedBranchName}
              </Typography>
            )}
          </Box>
        </Box>
      </Box>

      <Divider sx={{ mx: 2, opacity: 0.5, bgcolor: isDarkMode ? 'rgba(255,255,255,0.1)' : 'divider' }} />

      <Box
        sx={{
          flexGrow: 1,
          overflowY: 'auto',
          mt: 2,
          '&::-webkit-scrollbar': { width: 4 },
          '&::-webkit-scrollbar-track': { background: 'transparent' },
          '&::-webkit-scrollbar-thumb': { background: 'rgba(255,255,255,0.2)', borderRadius: 4 },
          '&::-webkit-scrollbar-thumb:hover': { background: 'rgba(255,255,255,0.4)' },
          scrollbarWidth: 'thin',
          scrollbarColor: 'rgba(255,255,255,0.2) transparent',
        }}
      >
        <List>
          {menuEntries.map((entry) => {
            if ((entry as MenuGroupConfig).type === 'group') {
              const group = entry as MenuGroupConfig;
              const isChildActive = group.children.some((c) => location.pathname === c.path);
              return (
                <React.Fragment key={group.groupKey}>
                  <ListItem disablePadding>
                    <ListItemButton
                      onClick={() => setOpenGroups((prev) => ({ ...prev, [group.groupKey]: !prev[group.groupKey] }))}
                      sx={{
                        ml: 0,
                        mr: 1.5,
                        mb: 0.5,
                        pl: 4,
                        borderRadius: '0 24px 24px 0',
                        color: isChildActive
                          ? (isDarkMode ? 'white' : 'primary.main')
                          : (isDarkMode ? 'rgba(255,255,255,0.7)' : 'text.primary'),
                        bgcolor: isChildActive
                          ? (isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(116,82,214,0.06)')
                          : 'transparent',
                      }}
                    >
                      <ListItemIcon sx={{ minWidth: 38, color: 'inherit' }}>{group.icon}</ListItemIcon>
                      <ListItemText primary={group.label} primaryTypographyProps={{ fontWeight: 600, fontSize: '0.875rem' }} />
                      {openGroups[group.groupKey]
                        ? <ExpandLess sx={{ fontSize: 18 }} />
                        : <ExpandMore sx={{ fontSize: 18 }} />}
                    </ListItemButton>
                  </ListItem>
                  <Collapse in={!!openGroups[group.groupKey]} timeout="auto" unmountOnExit>
                    <List disablePadding>
                      {group.children.map((child) => {
                        const locked = !!child.locked;
                        const button = (
                          <ListItemButton
                            onClick={() => { if (!locked) navigate(child.path); }}
                            selected={!locked && location.pathname === child.path}
                            disabled={locked}
                            sx={{
                              ml: 0,
                              mr: 1.5,
                              mb: 0.5,
                              pl: 7,
                              borderRadius: '0 24px 24px 0',
                              color: isDarkMode ? 'rgba(255,255,255,0.7)' : 'text.primary',
                              '&.Mui-selected': {
                                backgroundColor: isDarkMode ? 'secondary.main' : 'primary.light',
                                color: 'white',
                                '& .MuiListItemIcon-root': { color: 'white' },
                                '&:hover': { backgroundColor: isDarkMode ? 'secondary.dark' : 'primary.main' },
                              },
                            }}
                          >
                            <ListItemIcon sx={{ minWidth: 34, color: 'inherit', fontSize: '1rem' }}>{child.icon}</ListItemIcon>
                            <ListItemText primary={child.text} primaryTypographyProps={{ fontWeight: 500, fontSize: '0.8rem' }} />
                            {locked && <LockMenuIcon sx={{ fontSize: 15, opacity: 0.6 }} />}
                          </ListItemButton>
                        );
                        return (
                          <ListItem key={child.text} disablePadding>
                            {locked ? (
                              <Tooltip title="คุณไม่มีสิทธิ์เข้าถึงหน้านี้" arrow placement="right">
                                <span style={{ width: '100%' }}>{button}</span>
                              </Tooltip>
                            ) : button}
                          </ListItem>
                        );
                      })}
                    </List>
                  </Collapse>
                </React.Fragment>
              );
            }

            const item = entry as MenuItemConfig;
            return (
              <ListItem key={item.text} disablePadding>
                <ListItemButton
                  onClick={() => navigate(item.path)}
                  selected={location.pathname === item.path}
                  sx={{
                    ml: 0,
                    mr: 1.5,
                    mb: 0.5,
                    pl: 4,
                    borderRadius: '0 24px 24px 0',
                    color: isDarkMode ? 'rgba(255,255,255,0.7)' : 'text.primary',
                    '&.Mui-selected': {
                      backgroundColor: isDarkMode ? 'secondary.main' : 'primary.light',
                      color: 'white',
                      '& .MuiListItemIcon-root': { color: 'white' },
                      '&:hover': { backgroundColor: isDarkMode ? 'secondary.dark' : 'primary.main' },
                    },
                  }}
                >
                  <ListItemIcon sx={{ minWidth: 38, color: 'inherit' }}>{item.icon}</ListItemIcon>
                  <ListItemText primary={item.text} primaryTypographyProps={{ fontWeight: 500, fontSize: '0.875rem' }} />
                </ListItemButton>
              </ListItem>
            );
          })}
        </List>
      </Box>

      <Box sx={{ p: 2 }}>
        <Button
          fullWidth
          variant="contained"
          color={isDarkMode ? 'secondary' : 'primary'}
          startIcon={<SwitchIcon />}
          onClick={() => {
            if (isPosMode) {
              setIsPosMode(false);
              navigate('/crm');
            } else {
              setCrmUnlocked(false);
              setIsPosMode(true);
              navigate('/pos');
            }
          }}
          sx={{ borderRadius: 3, py: 1, fontWeight: 800, fontSize: '12px' }}
        >
          {isPosMode ? 'สลับไปโหมด CRM' : 'สลับไปโหมด POS'}
        </Button>
      </Box>

      <Divider sx={{ mx: 2, opacity: 0.5, bgcolor: isDarkMode ? 'rgba(255,255,255,0.1)' : 'divider' }} />

      <List sx={{ pb: 2 }}>
        <ListItem disablePadding>
          <ListItemButton
            onClick={handleLogout}
            sx={{
              ml: 0,
              mr: 1.5,
              pl: 4,
              borderRadius: '0 24px 24px 0',
              color: isDarkMode ? 'rgba(255,255,255,0.7)' : 'text.primary',
            }}
          >
            <ListItemIcon sx={{ minWidth: 38, color: 'inherit' }}>
              <LogoutIcon />
            </ListItemIcon>
            <ListItemText primary="ออกจากระบบ" primaryTypographyProps={{ fontWeight: 500, fontSize: '0.875rem' }} />
          </ListItemButton>
        </ListItem>
      </List>
    </Box>
  );

  const handlePinConfirm = (pin: string) => {
    const userId = currentUser?.id;
    const storedPin = localStorage.getItem(`crm_pin_${userId}`) || '00000';
    if (pin === storedPin) {
      setCrmUnlocked(true);
      try { localStorage.setItem(pinUnlockKey(userId), String(Date.now() + PIN_TTL_MS)); } catch { /* then it asks again next time, as before */ }
    } else {
      window.dispatchEvent(new Event('pin-wrong'));
    }
  };

  const handlePinCancel = () => {
    setIsPosMode(true);
    navigate('/pos');
  };

  const isCheckinAccessRoute = location.pathname.startsWith('/checkin-access/');

  if (loading && !isCheckinAccessRoute) return <Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}><CircularProgress /></Box>;
  if (!currentUser && location.pathname !== '/login' && location.pathname !== '/reset-password' && !isCheckinAccessRoute) return null;

  if (location.pathname === '/login') {
    return <Routes><Route path="/login" element={<Login />} /></Routes>;
  }

  if (location.pathname === '/reset-password') {
    return <Routes><Route path="/reset-password" element={<ResetPassword />} /></Routes>;
  }

  // Fully public — a volunteer opening this link has no CRM account at
  // all, so it must render before (and regardless of) the `currentUser`
  // gate above. PIN-gated inside CheckinAccessScanner itself.
  if (isCheckinAccessRoute) {
    return <Routes><Route path="/checkin-access/:token" element={<CheckinAccessScanner />} /></Routes>;
  }

  const needsPin = !isPosMode && !crmUnlocked;

  return (
    <>
      {/* ── Blurred layout — pointer-events disabled until PIN is confirmed ── */}
      <Box
        sx={{
          display: 'flex',
          bgcolor: isDarkMode ? '#f1f5f9' : '#f8fafc',
          minHeight: '100vh',
          transition: 'filter 0.3s, background-color 0.3s',
          filter: needsPin ? 'blur(8px)' : 'none',
          pointerEvents: needsPin ? 'none' : 'auto',
          userSelect: needsPin ? 'none' : 'auto',
        }}
      >
        {/* ── Mobile top bar — the permanent sidebar is hidden below `sm`,
            so this is the only way to open navigation on a phone. ── */}
        <AppBar
          position="fixed"
          elevation={0}
          sx={{
            display: { xs: 'flex', sm: 'none' },
            bgcolor: isDarkMode ? '#1e293b' : 'white',
            color: isDarkMode ? 'white' : 'text.primary',
            borderBottom: '1px solid',
            borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : '#f1f3f9',
          }}
        >
          <Toolbar sx={{ gap: 1.5 }}>
            <IconButton edge="start" onClick={() => setMobileOpen(true)} sx={{ color: 'inherit' }}>
              <MenuIcon />
            </IconButton>
            <img src={logo} alt="Mellow Play" style={{ height: 28, filter: isDarkMode ? 'brightness(0) invert(1)' : 'none' }} />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {isPosMode ? 'POS' : 'CRM'}
            </Typography>
          </Toolbar>
        </AppBar>

        <Box component="nav" sx={{ width: { sm: navWidth }, flexShrink: { sm: 0 }, transition: 'width 0.2s' }}>
          {/* Mobile: temporary/overlay drawer, toggled by the hamburger above */}
          <Drawer
            variant="temporary"
            open={mobileOpen}
            onClose={() => setMobileOpen(false)}
            ModalProps={{ keepMounted: true }}
            sx={{
              display: { xs: 'block', sm: 'none' },
              '& .MuiDrawer-paper': { boxSizing: 'border-box', width: drawerWidth },
            }}
          >
            {drawer}
          </Drawer>

          {/* Desktop: always-visible sidebar */}
          <Drawer
            variant="permanent"
            sx={{
              display: { xs: 'none', sm: 'block' },
              '& .MuiDrawer-paper': {
                boxSizing: 'border-box',
                width: navWidth,
                overflowX: 'hidden',
                transition: 'width 0.2s',
                // Collapsed is a different component, not this one with its
                // labels hidden — see collapsedDrawer. Squeezing the full menu
                // into 76px left a cropped logo, a three-line title, an empty
                // user card and a stack of orphaned expand arrows.
                borderRight: isDarkMode ? 'none' : '1px solid #f1f3f9',
                borderRadius: '0 24px 24px 0',
                boxShadow: isDarkMode ? '10px 0 30px rgba(0,0,0,0.1)' : '5px 0 20px rgba(0,0,0,0.02)',
              },
            }}
            open
          >
            {navCollapsed ? collapsedDrawer : drawer}
          </Drawer>

          {/* Sits on the sidebar's own edge rather than in a toolbar: the
              control belongs to the thing it moves, and the edge is where the
              hand already is when the sidebar is in the way. */}
          <IconButton
            onClick={() => setNavCollapsed(v => !v)}
            title={navCollapsed ? 'ขยายเมนู' : 'หุบเมนู'}
            sx={{
              display: { xs: 'none', sm: 'flex' },
              position: 'fixed', top: 18, left: navWidth - 14, zIndex: theme => theme.zIndex.drawer + 2,
              width: 28, height: 28, bgcolor: 'background.paper',
              border: '1px solid', borderColor: 'divider', boxShadow: 2,
              transition: 'left 0.2s',
              '&:hover': { bgcolor: 'background.paper' },
            }}
          >
            {navCollapsed ? <ChevronRightIcon sx={{ fontSize: 18 }} /> : <ChevronLeftIcon sx={{ fontSize: 18 }} />}
          </IconButton>
        </Box>

        <Box component="main" sx={{ flexGrow: 1, p: { xs: 2, sm: 4 }, width: { sm: `calc(100% - ${navWidth}px)` }, minWidth: 0, transition: 'width 0.2s' }}>
          {/* Spacer matching the fixed mobile AppBar's height, so content
              doesn't render underneath it — invisible on sm+ since the
              AppBar itself is hidden there. */}
          <Toolbar sx={{ display: { xs: 'flex', sm: 'none' } }} />
          <Container maxWidth={isPosMode ? false : 'xl'} disableGutters sx={{ px: { xs: 0, sm: 2 } }}>
            {/* ── Routes only render after PIN unlock — prevents any API calls ── */}
            {!needsPin && (
          <Routes>
            {/* Root Redirect */}
            <Route path="/" element={<Navigate to={isPosMode ? "/pos" : "/crm/dashboard/overview"} replace />} />
            
            {/* POS Routes */}
            <Route path="/pos"                element={protect('pos_dashboard', <POSNew />)} />
            <Route path="/pos/class-booking"  element={protect('pos_dashboard', <ClassBooking />)} />
            <Route path="/pos/service-queue"  element={protect('pos_dashboard', <ServiceQueueBoard />)} />
            <Route path="/pos/bookings"        element={protect('pos_dashboard', <POSBookingView />)} />
            <Route path="/pos/sales-history"   element={protect('pos_dashboard', <POSSalesHistory />)} />
            
            {/* CRM Routes */}
            <Route path="/crm" element={protect('dashboard', <Dashboard />)} />
            <Route path="/crm/dashboard/overview" element={protect('dashboard', <Dashboard />)} />
          <Route path="/crm/dashboard/bookings" element={protect('dashboard', <DashboardBookings />)} />
            <Route
              path="/crm/dashboard/sales"
              element={protect('dashboard_sales', (
                <Suspense fallback={<Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}><CircularProgress /></Box>}>
                  <SalesDashboard />
                </Suspense>
              ))}
            />
            <Route
              path="/crm/dashboard/tag-attribution"
              element={protect('dashboard_tag_attribution', (
                <Suspense fallback={<Box sx={{ display: 'flex', justifyContent: 'center', py: 10 }}><CircularProgress /></Box>}>
                  <TagAttributionDashboard />
                </Suspense>
              ))}
            />
            <Route path="/crm/staff" element={protect('crm_users', <CrmUserManagement />)} />
            <Route path="/crm/parents" element={protect('consumer_users', <UserManagement currentUserRole={currentUser?.role} />)} />
            <Route path="/crm/children-directory" element={protect('consumer_users', <ChildrenDirectory />)} />
            <Route path="/crm/courses" element={protect('courses', <CourseManagement />)} />
            <Route path="/crm/events" element={protect('courses', <CourseManagement courseType="event" />)} />
            <Route path="/crm/course-services" element={protect('courses', <CourseManagement courseType="service" />)} />
            <Route path="/crm/registration-forms" element={protect('courses', <RegistrationFormManagement />)} />
            <Route path="/crm/surveys" element={protect('courses', <SurveyManagement />)} />
            <Route path="/crm/prize-draw" element={protect('packages', <PrizeDrawManagement />)} />
            <Route path="/crm/consent-documents" element={protect('courses', <ConsentDocumentManagement />)} />
            <Route path="/crm/message-logs" element={protect('settings', <MessageLogs />)} />
            <Route path="/crm/broadcasts" element={protect('settings', <BroadcastManagement />)} />
            <Route path="/crm/surveys/:id/responses" element={protect('courses', <SurveyResponses />)} />
            <Route path="/crm/surveys/:id/payments" element={protect('courses', <SurveyPayments />)} />
            <Route path="/crm/booking-announcer" element={protect('bookings', <BookingAnnouncer />)} />
            <Route path="/crm/tournaments"       element={protect('bookings', <TournamentManagement />)} />
            <Route path="/crm/certificates"     element={protect('bookings', <CertificateDesigner />)} />
            <Route path="/crm/sms-notifications" element={protect('bookings', <SmsNotifications />)} />
            <Route path="/crm/packages" element={protect('packages', <PackageManagement />)} />
            <Route path="/crm/users" element={protect('crm_users', <CrmUserManagement />)} />
            <Route path="/crm/redemptions" element={protect('bookings', <RedemptionManagement />)} />
            <Route path="/crm/rewards" element={protect('bookings', <RewardsManagement />)} />
            <Route path="/crm/bookings" element={protect('bookings', <BookingManagement />)} />
            <Route path="/crm/checkin-scanner" element={protect('bookings', <CheckinScanner />)} />
            <Route path="/crm/my-schedule" element={protect('my_schedule', <MySchedule />)} />
            <Route path="/crm/class-booking" element={<Navigate to="/pos/class-booking" replace />} />
            <Route path="/crm/service-queue" element={<Navigate to="/pos/service-queue" replace />} />
            <Route path="/crm/incentives" element={protect('incentives', <IncentiveTracking />)} />
            <Route path="/crm/attendance" element={protect('attendance', <AttendanceManagement canApprove={hasPermission('leave_approval')} />)} />
            <Route path="/crm/leave" element={protect('leave_requests', <LeaveManagement canApprove={hasPermission('leave_approval')} isAdmin={hasPermission('settings')} />)} />
            <Route path="/crm/expense-advance" element={protect('expense_advance', <ExpenseAdvance />)} />
            <Route path="/crm/payout" element={protect('payout', <Payout />)} />
            <Route path="/crm/campaign-bonus" element={protect('campaign_bonus', <CampaignManagement />)} />
            <Route path="/crm/services" element={protect('services', <ServiceManagement />)} />
            <Route path="/crm/products" element={protect('products', <ProductManagement />)} />
            <Route path="/crm/stock"    element={protect('stock',    <StockManagement />)} />
            <Route path="/crm/settings" element={protect('settings', <SystemSettings />)} />
            <Route path="/crm/permissions" element={protect('permissions', <RolePermissionManagement currentUserRole={currentUser?.role} />)} />
            <Route path="/crm/system-logs" element={protect('settings', <SystemLogs />)} />
            <Route path="/crm/api-logs" element={protect('settings', <ApiCallLogs />)} />
            <Route path="/crm/skills-library"  element={protect('skills_library', <SkillsLibraryManagement currentUserRole={currentUser?.role} />)} />
            <Route path="/crm/reports"         element={protect('dashboard', <Reports />)} />
            <Route path="/crm/calendars"       element={protect('settings', <CalendarManagement />)} />
            <Route path="/crm/news-feed"       element={protect('news_feed', <NewsFeedManagement />)} />
            <Route path="/crm/event-albums"    element={protect('news_feed', <EventAlbumManagement />)} />
            <Route path="/crm/community-moderation" element={protect('news_feed', <CommunityModeration />)} />
            <Route path="/crm/birthday-wishes" element={protect('news_feed', <BirthdayWishManagement />)} />
            <Route path="/crm/ads"             element={protect('ads', <AdsManagement />)} />
            <Route path="/crm/stamp-images"    element={protect('stamp_images', <StampImageManagement />)} />
            <Route path="/crm/coupons"         element={protect('packages', <CouponManagement />)} />
            <Route path="/crm/promotions"      element={protect('packages', <PromotionManagement />)} />
            <Route path="/crm/sale-campaigns"  element={protect('packages', <SaleCampaignManagement />)} />
            <Route path="/crm/class-booking"   element={protect('bookings', <ClassBooking />)} />
            <Route path="/crm/service-queue"   element={protect('services', <ServiceQueueBoard />)} />
            
            {/* Shared Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/profile" element={protect('profile', <MyProfile />)} />
          </Routes>
            )}
          </Container>
        </Box>
      </Box>

      {/* ── PIN dialog — renders via portal outside the blurred box ── */}
      <PinDialog
        open={needsPin}
        onClose={handlePinCancel}
        onConfirm={handlePinConfirm}
      />
    </>
  );
};

function App() {
  return (
    <Router>
      <AppContent />
    </Router>
  );
}

export default App;
