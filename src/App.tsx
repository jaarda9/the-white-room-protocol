import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import React, { useEffect, useState, lazy, Suspense } from "react";
import InstallGate from "@/components/InstallGate";
import { isBrowserAccessAllowed, isStandaloneDisplay } from "@/lib/install-mode";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { SystemDock } from "@/components/SystemDock";
import EmergencyQuestWatcher from "@/components/EmergencyQuestWatcher";
import SystemGuide from "@/components/SystemGuide";
import WhatsNewCard from "@/components/WhatsNewCard";
import WeeklyAnalysisRunner from "@/components/WeeklyAnalysisRunner";
import Dashboard from "./pages/Dashboard";
import Profile from "./pages/Profile";
import QuestSession from "./pages/QuestSession";
import Analytics from "./pages/Analytics";
import SocialLab from "./pages/SocialLab";
import PhysicalLab from "./pages/PhysicalLab";
import MentalLab from "./pages/MentalLab";
import MentalSkills from "./pages/MentalSkills";
import WeeklyReport from "./pages/WeeklyReport";
import KnowledgeLab from "./pages/KnowledgeLab";
import KnowledgeDomain from "./pages/KnowledgeDomain";
import Achievements from "./pages/Achievements";
import Challenges from "./pages/Challenges";
import ChessLab from "./pages/ChessLab";
import SkillForge from "./pages/SkillForge";
import KinnuLab from "./pages/KinnuLab";
import DailyProtocol from "./pages/DailyProtocol";
import DailyPhysicalLab from "./pages/DailyPhysicalLab";
import DailyNutritionLab from "./pages/DailyNutritionLab";
import DailyMentalLab from "./pages/DailyMentalLab";
import DailySpiritualLab from "./pages/DailySpiritualLab";
import HunterCodex from "./pages/HunterCodex";
import GateDetail from "./pages/GateDetail";
import Login from "./pages/Login";
import CalendarPage from "./pages/CalendarPage";
import Leaderboard from "./pages/Leaderboard";
import Messages from "./pages/Messages";
import Party from "./pages/Party";
import NotFound from "./pages/NotFound";
import ErrorBoundary from "./components/ErrorBoundary";
import { forceSyncToDatabase } from "./lib/storage-sync";
import { getUserProfile } from "./lib/storage";

const queryClient = new QueryClient();

// AI provider test console — local dev only. import.meta.env.DEV is false in production builds,
// so Vite drops this import and the page never ships to players.
const ChatGPTTest = import.meta.env.DEV ? lazy(() => import("./pages/ChatGPTTest")) : null;

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-primary font-mono text-sm animate-pulse">LOADING SYSTEM...</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const LevelRoute = ({
  minLevel,
  children,
}: {
  minLevel: number;
  children: React.ReactNode;
}) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-primary font-mono text-sm animate-pulse">LOADING SYSTEM...</p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const profile = getUserProfile();
  if (profile.level < minLevel) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
};

const AppRoutes = () => {
  const { user, loading } = useAuth();

  return (
    <Routes>
      <Route path="/login" element={loading ? null : user ? <Navigate to="/" replace /> : <Login />} />
      <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
      <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
      <Route path="/quest/:id" element={<ProtectedRoute><QuestSession /></ProtectedRoute>} />
      <Route path="/analytics" element={<ProtectedRoute><Analytics /></ProtectedRoute>} />
      <Route path="/social-lab" element={<ProtectedRoute><SocialLab /></ProtectedRoute>} />
      <Route path="/physical-lab" element={<ProtectedRoute><PhysicalLab /></ProtectedRoute>} />
      <Route path="/mental-lab" element={<ProtectedRoute><MentalLab /></ProtectedRoute>} />
      <Route path="/mental-skills" element={<ProtectedRoute><MentalSkills /></ProtectedRoute>} />
      <Route path="/weekly-report" element={<ProtectedRoute><WeeklyReport /></ProtectedRoute>} />
      <Route path="/knowledge-lab" element={<ProtectedRoute><KnowledgeLab /></ProtectedRoute>} />
      <Route path="/knowledge/:domain" element={<ProtectedRoute><KnowledgeDomain /></ProtectedRoute>} />
      <Route path="/achievements" element={<ProtectedRoute><Achievements /></ProtectedRoute>} />
      <Route path="/challenges" element={<ProtectedRoute><Challenges /></ProtectedRoute>} />
      <Route path="/chess-lab" element={<ProtectedRoute><ChessLab /></ProtectedRoute>} />
      {ChatGPTTest && (
        <Route path="/chatgpt-test" element={<ProtectedRoute><Suspense fallback={null}><ChatGPTTest /></Suspense></ProtectedRoute>} />
      )}
      <Route path="/skill-forge" element={<ProtectedRoute><SkillForge /></ProtectedRoute>} />
      <Route path="/daily-protocol" element={<ProtectedRoute><DailyProtocol /></ProtectedRoute>} />
      <Route path="/dailymental" element={<ProtectedRoute><DailyMentalLab /></ProtectedRoute>} />
      <Route path="/daily-protocol/mental" element={<ProtectedRoute><DailyMentalLab /></ProtectedRoute>} />
      <Route path="/daily-mental" element={<ProtectedRoute><DailyMentalLab /></ProtectedRoute>} />
      <Route path="/dailyphysical" element={<ProtectedRoute><DailyPhysicalLab /></ProtectedRoute>} />
      <Route path="/daily-protocol/physical" element={<ProtectedRoute><DailyPhysicalLab /></ProtectedRoute>} />
      <Route path="/daily-physical" element={<ProtectedRoute><DailyPhysicalLab /></ProtectedRoute>} />
      <Route path="/dailynutrition" element={<ProtectedRoute><DailyNutritionLab /></ProtectedRoute>} />
      <Route path="/daily-protocol/nutrition" element={<ProtectedRoute><DailyNutritionLab /></ProtectedRoute>} />
      <Route path="/daily-nutrition" element={<ProtectedRoute><DailyNutritionLab /></ProtectedRoute>} />
      <Route path="/dailyspiritual" element={<ProtectedRoute><DailySpiritualLab /></ProtectedRoute>} />
      <Route path="/daily-protocol/spiritual" element={<ProtectedRoute><DailySpiritualLab /></ProtectedRoute>} />
      <Route path="/daily-spiritual" element={<ProtectedRoute><DailySpiritualLab /></ProtectedRoute>} />
      <Route path="/calendar" element={<ProtectedRoute><CalendarPage /></ProtectedRoute>} />
      <Route path="/leaderboard" element={<ProtectedRoute><Leaderboard /></ProtectedRoute>} />
      <Route path="/messages" element={<ProtectedRoute><Messages /></ProtectedRoute>} />
      <Route path="/party" element={<ProtectedRoute><Party /></ProtectedRoute>} />
      <Route path="/kinnu-lab" element={<ProtectedRoute><KinnuLab /></ProtectedRoute>} />
      <Route path="/codex" element={<ProtectedRoute><HunterCodex /></ProtectedRoute>} />
      <Route path="/gates/:id" element={<ProtectedRoute><GateDetail /></ProtectedRoute>} />
      <Route path="/research-lab" element={<Navigate to="/kinnu-lab" replace />} />
      {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
};

const App = () => {
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      // Installability (InstallGate) depends on this worker; register even if `load` already fired.
      const registerWorker = () => {
        navigator.serviceWorker
          .register('/sw.js')
          .then((registration) => {
            console.log('[PWA] Service Worker registered:', registration.scope);
            setInterval(() => { registration.update(); }, 60 * 60 * 1000);
            registration.addEventListener('updatefound', () => {
              const newWorker = registration.installing;
              if (newWorker) {
                newWorker.addEventListener('statechange', () => {
                  if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                    if (confirm('A new version is available. Reload to update?')) {
                      window.location.reload();
                    }
                  }
                });
              }
            });
          })
          .catch((error) => {
            console.error('[PWA] Service Worker registration failed:', error);
          });
      };
      if (document.readyState === 'complete') registerWorker();
      else window.addEventListener('load', registerWorker, { once: true });
    }

    const handleBeforeUnload = () => {
      // forceSaveUserData() always uses keepalive now, so this survives the
      // document tearing down instead of getting cancelled mid-flight.
      forceSyncToDatabase().catch(error => {
        console.error('Failed to sync on unload:', error);
      });
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      forceSyncToDatabase().catch(error => {
        console.error('Failed to sync on unmount:', error);
      });
    };
  }, []);

  // Install-only: a plain browser tab gets installation instructions instead of the app
  // (decided once per page load; installing opens a new standalone window).
  const [installRequired] = useState(() => !isStandaloneDisplay() && !isBrowserAccessAllowed());
  if (installRequired) return <InstallGate />;

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <SystemDock />
            <SystemGuide />
            <WhatsNewCard />
            <WeeklyAnalysisRunner />
            <EmergencyQuestWatcher />
            <ErrorBoundary>
              <AppRoutes />
            </ErrorBoundary>
          </TooltipProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
};

export default App;
