import { QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { type ComponentType, createContext, lazy, type ReactNode, Suspense, use, useEffect, useState } from 'react';
import { createBrowserRouter, Link, Route, RouterProvider, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from './components/Icon.tsx';
import { ScreenErrorBoundary, ScreenLoadProblem } from './components/ScreenErrorBoundary.tsx';
import { ScreenSkeleton } from './components/ScreenSkeleton.tsx';
import { ToastProvider } from './components/ToastProvider.tsx';
import { useToast } from './lib/ui/toast.ts';
import { PreferencesProvider } from './components/PreferencesProvider.tsx';
import { AuthCallbackScreen } from './features/auth/AuthCallbackScreen.tsx';
import { AuthScreen } from './features/auth/AuthScreen.tsx';
import { WhatsNewSheet } from './features/whats-new/WhatsNewSheet.tsx';
import { ActiveWorkoutBar } from './features/workout/ActiveWorkoutBar.tsx';
import { WorkoutScreen } from './features/workout/WorkoutScreen.tsx';
import { useBroadcastWrites } from './lib/query/writes.ts';
import { createQueryClient } from './lib/query/query-client.ts';
import { parseAuthCallback } from './lib/platform/auth-links.ts';
import { RESUME_SCREEN } from './lib/platform/route-scroll-rules.ts';
import { activeTabPath } from './lib/platform/tab-rules.ts';
import { useAuthSession } from './lib/platform/use-auth-session.ts';
import { useRouteFocusAndTitle } from './lib/platform/use-route-focus.ts';
import { OfflineBanner } from './pwa/OfflineBanner.tsx';
import { setUpdateUser } from './pwa/register-service-worker.ts';
import { useLaunchRouting } from './pwa/use-launch-routing.ts';
import { UpdateBanner } from './pwa/UpdateBanner.tsx';

const SCREEN_PRELOAD_DELAY_MS = 1_000;
const tabScreenLoaders: (() => Promise<unknown>)[] = [];

function lazyScreen<Name extends string, Props extends object>(
  load: () => Promise<Record<Name, ComponentType<Props>>>,
  name: Name,
) {
  return lazy(async () => ({ default: (await load())[name] }));
}

function lazyTabScreen<Name extends string, Props extends object>(
  load: () => Promise<Record<Name, ComponentType<Props>>>,
  name: Name,
) {
  tabScreenLoaders.push(load);
  return lazyScreen(load, name);
}

function preloadTabScreens(): void {
  for (const load of tabScreenLoaders) load().catch(() => undefined);
}

function whenIdle(run: () => void): () => void {
  if (typeof window.requestIdleCallback === 'function') {
    const idle = window.requestIdleCallback(run);
    return () => window.cancelIdleCallback(idle);
  }
  const timer = setTimeout(run, SCREEN_PRELOAD_DELAY_MS);
  return () => clearTimeout(timer);
}

const CollectionScreen = lazyTabScreen(() => import('./features/collection/CollectionScreen.tsx'), 'CollectionScreen');
const ExerciseProgressScreen = lazyScreen(
  () => import('./features/collection/ExerciseProgressScreen.tsx'),
  'ExerciseProgressScreen',
);
const ItemsScreen = lazyScreen(() => import('./features/collection/ItemsScreen.tsx'), 'ItemsScreen');
const ExercisesScreen = lazyScreen(() => import('./features/exercises/ExercisesScreen.tsx'), 'ExercisesScreen');
const FriendProfileScreen = lazyScreen(
  () => import('./features/friends/FriendProfileScreen.tsx'),
  'FriendProfileScreen',
);
const FriendsScreen = lazyTabScreen(() => import('./features/friends/FriendsScreen.tsx'), 'FriendsScreen');
const HiscoresScreen = lazyScreen(() => import('./features/friends/HiscoresScreen.tsx'), 'HiscoresScreen');
const HistoryScreen = lazyScreen(() => import('./features/history/HistoryScreen.tsx'), 'HistoryScreen');
const SessionDetailScreen = lazyScreen(
  () => import('./features/history/SessionDetailScreen.tsx'),
  'SessionDetailScreen',
);
const EditProfileScreen = lazyScreen(() => import('./features/profile/EditProfileScreen.tsx'), 'EditProfileScreen');
const FriendPreviewScreen = lazyScreen(
  () => import('./features/profile/FriendPreviewScreen.tsx'),
  'FriendPreviewScreen',
);
const ProfileScreen = lazyTabScreen(() => import('./features/profile/ProfileScreen.tsx'), 'ProfileScreen');
const SettingsScreen = lazyScreen(() => import('./features/profile/SettingsScreen.tsx'), 'SettingsScreen');
const GarminImportScreen = lazyScreen(() => import('./features/profile/GarminImportScreen.tsx'), 'GarminImportScreen');
const ActiveProgramScreen = lazyScreen(
  () => import('./features/programs/ActiveProgramScreen.tsx'),
  'ActiveProgramScreen',
);
const ProgramPlanScreen = lazyScreen(() => import('./features/programs/ProgramPlanScreen.tsx'), 'ProgramPlanScreen');
const ProgramEditor = lazyScreen(() => import('./features/programs/ProgramEditor.tsx'), 'ProgramEditor');
const ProgramEnrollScreen = lazyScreen(
  () => import('./features/programs/ProgramEnrollScreen.tsx'),
  'ProgramEnrollScreen',
);
const ProgramsScreen = lazyScreen(() => import('./features/programs/ProgramsScreen.tsx'), 'ProgramsScreen');
const StatsScreen = lazyScreen(() => import('./features/stats/StatsScreen.tsx'), 'StatsScreen');
const RecordTimelineScreen = lazyScreen(
  () => import('./features/stats/RecordTimelineScreen.tsx'),
  'RecordTimelineScreen',
);
const WeeklyRecapScreen = lazyScreen(() => import('./features/stats/WeeklyRecapScreen.tsx'), 'WeeklyRecapScreen');
const StrengthLevelScreen = lazyScreen(() => import('./features/stats/StrengthLevelScreen.tsx'), 'StrengthLevelScreen');
const SkillsScreen = lazyTabScreen(() => import('./features/skills/SkillsScreen.tsx'), 'SkillsScreen');
const SkillScreen = lazyScreen(() => import('./features/skills/SkillScreen.tsx'), 'SkillScreen');
const BodyScreen = lazyScreen(() => import('./features/skills/BodyScreen.tsx'), 'BodyScreen');
const DiariesScreen = lazyScreen(() => import('./features/diaries/DiariesScreen.tsx'), 'DiariesScreen');
const QuestsScreen = lazyScreen(() => import('./features/quests/QuestsScreen.tsx'), 'QuestsScreen');
const RevealScreen = lazyScreen(() => import('./features/summary/RevealScreen.tsx'), 'RevealScreen');
const WhatsNewScreen = lazyScreen(() => import('./features/whats-new/WhatsNewScreen.tsx'), 'WhatsNewScreen');
const DesignScreen = import.meta.env.DEV
  ? lazyScreen(() => import('./features/design/DesignScreen.tsx'), 'DesignScreen')
  : null;

const TABS: { to: string; label: string; icon: IconName }[] = [
  { to: '/', label: 'Train', icon: 'train' },
  { to: '/skills', label: 'Skills', icon: 'skills' },
  { to: '/collection', label: 'Collection', icon: 'log' },
  { to: '/friends', label: 'Friends', icon: 'friends' },
  { to: '/profile', label: 'Profile', icon: 'profile' },
];

export function App() {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <UpdateBanner />
      <OfflineBanner />
      <Screens />
    </QueryClientProvider>
  );
}

const TAB_PATHS = TABS.map((tab) => tab.to);

function TabBar() {
  const { pathname } = useLocation();
  const active = activeTabPath(pathname, TAB_PATHS);
  return (
    <nav className="tab-bar" aria-label="Main">
      {TABS.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          state={RESUME_SCREEN}
          className={tab.to === active ? 'tab active' : 'tab'}
          aria-current={tab.to === active ? 'page' : undefined}
        >
          <Icon name={tab.icon} />
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

function RouteFocusAndTitle() {
  useRouteFocusAndTitle();
  return null;
}

function LaunchRouting() {
  useLaunchRouting();
  return null;
}

function UnknownPath() {
  const { showToast } = useToast();
  const navigate = useNavigate();
  useEffect(() => {
    showToast("That page doesn't exist, so here is Train.");
    void navigate('/', { replace: true });
  }, [showToast, navigate]);
  return null;
}

function RouteView({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <div key={pathname} className="route-view">
      {children}
    </div>
  );
}

function Screens() {
  const auth = useAuthSession();
  const queryClient = useQueryClient();
  useBroadcastWrites();
  const signedInUserId = auth.status === 'signed-in' ? auth.session.user.id : null;
  useEffect(() => setUpdateUser(signedInUserId), [signedInUserId]);
  useEffect(() => {
    if (signedInUserId === null) return;
    return () => queryClient.clear();
  }, [queryClient, signedInUserId]);
  useEffect(() => {
    if (signedInUserId === null) return;
    return whenIdle(preloadTabScreens);
  }, [signedInUserId]);
  const [callback, setCallback] = useState(() => parseAuthCallback(window.location.href));

  if (callback) return <AuthCallbackScreen callback={callback} onDone={() => setCallback(null)} />;
  if (auth.status === 'loading') return <ScreenSkeleton panels={1} />;
  if (auth.status === 'signed-out') return <AuthScreen />;

  const userId = auth.session.user.id;
  return (
    <PreferencesProvider key={userId} userId={userId}>
      <SignedInAccount value={{ userId, email: auth.session.user.email ?? null }}>
        <SignedInRouter />
      </SignedInAccount>
    </PreferencesProvider>
  );
}

const SignedInAccount = createContext({ userId: '', email: null as string | null });

let signedInRouter: ReturnType<typeof createBrowserRouter> | null = null;

function SignedInRouter() {
  signedInRouter ??= createBrowserRouter([
    { path: '*', element: <SignedInShell />, errorElement: <ScreenLoadProblem /> },
  ]);
  return <RouterProvider router={signedInRouter} />;
}

function SignedInShell() {
  const { userId, email } = use(SignedInAccount);
  return (
    <ToastProvider>
      <RouteFocusAndTitle />
      <LaunchRouting />
      <ScreenErrorBoundary>
        <Suspense fallback={<ScreenSkeleton />}>
          <RouteView>
            <Routes>
              <Route path="/" element={<WorkoutScreen key={userId} userId={userId} />} />
              <Route path="/reveal" element={<RevealScreen userId={userId} />} />
              <Route path="/skills" element={<SkillsScreen userId={userId} />} />
              <Route path="/skills/quests" element={<QuestsScreen userId={userId} />} />
              <Route path="/skills/diaries" element={<DiariesScreen userId={userId} />} />
              <Route path="/skills/body" element={<BodyScreen userId={userId} />} />
              <Route path="/skills/:skillKey" element={<SkillScreen userId={userId} />} />
              <Route path="/collection" element={<CollectionScreen userId={userId} />} />
              <Route path="/collection/items" element={<ItemsScreen userId={userId} />} />
              <Route path="/collection/exercises/:exerciseId" element={<ExerciseProgressScreen userId={userId} />} />
              <Route path="/collection/history" element={<HistoryScreen userId={userId} />} />
              <Route path="/collection/history/:sessionId" element={<SessionDetailScreen userId={userId} />} />
              <Route path="/collection/stats" element={<StatsScreen userId={userId} />} />
              <Route path="/collection/stats/records" element={<RecordTimelineScreen userId={userId} />} />
              <Route path="/collection/stats/strength-level" element={<StrengthLevelScreen userId={userId} />} />
              <Route path="/collection/stats/recap/:week" element={<WeeklyRecapScreen userId={userId} />} />
              <Route path="/friends" element={<FriendsScreen userId={userId} />} />
              <Route path="/friends/hiscores" element={<HiscoresScreen />} />
              <Route path="/friends/:friendId" element={<FriendProfileScreen />} />
              <Route path="/profile" element={<ProfileScreen userId={userId} />} />
              <Route path="/profile/edit" element={<EditProfileScreen userId={userId} />} />
              <Route path="/profile/preview" element={<FriendPreviewScreen userId={userId} />} />
              <Route path="/profile/settings" element={<SettingsScreen userId={userId} email={email} />} />
              <Route path="/profile/settings/whats-new" element={<WhatsNewScreen />} />
              <Route path="/profile/settings/garmin-import" element={<GarminImportScreen userId={userId} />} />
              <Route path="/exercises" element={<ExercisesScreen userId={userId} />} />
              <Route path="/programs" element={<ProgramsScreen userId={userId} />} />
              <Route path="/programs/enroll/:key" element={<ProgramEnrollScreen userId={userId} />} />
              <Route path="/programs/active" element={<ActiveProgramScreen userId={userId} />} />
              <Route path="/programs/active/plan" element={<ProgramPlanScreen userId={userId} />} />
              <Route path="/programs/new" element={<ProgramEditor userId={userId} creating />} />
              <Route path="/programs/:programId" element={<ProgramEditor userId={userId} />} />
              {DesignScreen && <Route path="/design" element={<DesignScreen />} />}
              <Route path="*" element={<UnknownPath />} />
            </Routes>
          </RouteView>
        </Suspense>
      </ScreenErrorBoundary>
      <ActiveWorkoutBar userId={userId} />
      <TabBar />
      <WhatsNewSheet userId={userId} />
    </ToastProvider>
  );
}
