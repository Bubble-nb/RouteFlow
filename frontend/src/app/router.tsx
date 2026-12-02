import { createBrowserRouter, Navigate } from "react-router-dom";

import { MainTabsLayout } from "../components/MainTabsLayout";
import AccountProfilePage from "../pages/AccountProfilePage";
import AdminPage from "../pages/AdminPage";
import CollectionsPage from "../pages/CollectionsPage";
import CommunityPage from "../pages/CommunityPage";
import CreatePage from "../pages/CreatePage";
import EditTripPage from "../pages/EditTripPage";
import ExecutionPage from "../pages/ExecutionPage";
import ExplorePage from "../pages/ExplorePage";
import HistoryPage from "../pages/HistoryPage";
import HomePage from "../pages/HomePage";
import MemoriesPage from "../pages/MemoriesPage";
import JourneyPage from "../pages/JourneyPage";
import JournalsPage from "../pages/JournalsPage";
import JournalDetailPage from "../pages/JournalDetailPage";
import ImportConfirmPage from "../pages/ImportConfirmPage";
import ImportPage from "../pages/ImportPage";
import LeaderboardPage from "../pages/LeaderboardPage";
import MapTabPage from "../pages/MapTabPage";
import NewTripPage from "../pages/NewTripPage";
import OptimizePage from "../pages/OptimizePage";
import Phase0Page from "../pages/Phase0Page";
import ProfilePage from "../pages/ProfilePage";
import RecordsPage from "../pages/RecordsPage";
import SettingsPage from "../pages/SettingsPage";
import TripPage from "../pages/TripPage";

export const router = createBrowserRouter([
  {
    element: <MainTabsLayout />,
    children: [
      { path: "/", element: <ExplorePage /> },
      { path: "/journeys", element: <HomePage /> },
      { path: "/records", element: <RecordsPage /> },
      { path: "/memories", element: <MemoriesPage /> },
      { path: "/community", element: <CommunityPage /> },
      { path: "/profile", element: <ProfilePage /> },
    ],
  },
  { path: "/journey", element: <JourneyPage /> },
  { path: "/collections", element: <CollectionsPage /> },
  { path: "/journals", element: <JournalsPage /> },
  { path: "/journals/:journalId", element: <JournalDetailPage /> },
  { path: "/u/:accountId", element: <AccountProfilePage /> },
  { path: "/leaderboard", element: <LeaderboardPage /> },
  { path: "/map", element: <MapTabPage /> },
  { path: "/new", element: <CreatePage /> },
  { path: "/new/manual", element: <NewTripPage /> },
  { path: "/history", element: <HistoryPage /> },
  { path: "/settings", element: <SettingsPage /> },
  { path: "/admin", element: <AdminPage /> },
  { path: "/import", element: <ImportPage /> },
  { path: "/import/confirm", element: <ImportConfirmPage /> },
  { path: "/trip/:tripId", element: <TripPage /> },
  { path: "/trip/:tripId/edit", element: <EditTripPage /> },
  { path: "/trip/:tripId/execute", element: <ExecutionPage /> },
  { path: "/trip/:tripId/optimize", element: <OptimizePage /> },
  { path: "/phase0", element: <Phase0Page /> },
  { path: "*", element: <Navigate to="/" replace /> },
]);

/**
 * Every RouteFlow navigation uses the same Apple-style crossfade-and-settle
 * View Transition, including back buttons and programmatic pushes. React
 * Router still handles the actual route change; this only enables its
 * browser-native transition wrapper.
 */
type RouterNavigate = typeof router.navigate;
const originalNavigate = router.navigate.bind(router) as RouterNavigate;
router.navigate = ((to: unknown, options?: unknown) => {
  if (typeof to === "number") {
    return originalNavigate(to);
  }
  const requested = (options as Record<string, unknown> | undefined)?.viewTransition;
  if (requested === false) {
    return originalNavigate(
      to as Parameters<RouterNavigate>[0],
      options as Parameters<RouterNavigate>[1],
    );
  }
  return originalNavigate(
    to as Parameters<RouterNavigate>[0],
    {
      ...(options as Record<string, unknown> | undefined),
      viewTransition: true,
      flushSync: true,
    } as Parameters<RouterNavigate>[1],
  );
}) as RouterNavigate;
