/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ReactNode } from 'react';
import { BrandLogo } from './components/BrandLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AppProvider, useAppContext } from './context/AppContext';
import { LoginScreen } from './pages/LoginPage';
import { MemberDashboardScreen } from './pages/MemberDashboardPage';
import { SignupFlow } from './pages/SignupPage';
import { DashboardScreen } from './pages/TrainerDashboardPage';

function AppRouter() {
  const {
    theme,
    toggleTheme,
    route,
    setRoute,
    session,
    isAuthInitializing,
    loginNotice,
    setLoginNotice,
    todayKey,
    members,
    operatingSettings,
    scheduleMap,
    setScheduleMap,
    approvalRequests,
    setApprovalRequests,
    payments,
    setPayments,
    activeMember,
    activeMemberTrainer,
    defaultWorkspaceTrainer,
    workspaceTrainerMeta,
    handleUpdateMember,
    handleSaveOperatingSettings,
    handleRequestBooking,
    handleCancelBooking,
    handleChangeTrainer,
    handleLogout,
    completeLogin,
  } = useAppContext();

  if (isAuthInitializing) {
    return (
      <div className="min-h-screen w-full bg-white dark:bg-[#141518] flex flex-col items-center justify-center gap-4 px-4">
        <BrandLogo size="lg" />
        <p className="text-sm font-medium text-zinc-500 dark:text-zinc-400 animate-pulse">
          계정 정보를 불러오는 중입니다...
        </p>
      </div>
    );
  }

  let activeContent: ReactNode;

  if (route === 'dashboard' && session?.mode === 'authenticated') {
    if (session.role === 'member') {
      activeContent = (
        <MemberDashboardScreen
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogout={handleLogout}
          member={activeMember}
          trainerName={activeMemberTrainer.name}
          trainerEmail={activeMemberTrainer.email}
          trainerCenterName={activeMemberTrainer.centerName}
          trainerCode={activeMemberTrainer.code}
          defaultWorkspaceTrainer={defaultWorkspaceTrainer}
          onChangeTrainer={handleChangeTrainer}
          todayKey={todayKey}
          scheduleMap={scheduleMap}
          operatingSettings={operatingSettings}
          onRequestBooking={handleRequestBooking}
          onCancelBooking={handleCancelBooking}
        />
      );
    } else {
      activeContent = (
        <DashboardScreen
          theme={theme}
          onToggleTheme={toggleTheme}
          onLogout={handleLogout}
          session={session}
          trainerCode={session.trainerCode || workspaceTrainerMeta?.trainerCode}
          todayKey={todayKey}
          scheduleMap={scheduleMap}
          setScheduleMap={setScheduleMap}
          approvalRequests={approvalRequests}
          setApprovalRequests={setApprovalRequests}
          payments={payments}
          setPayments={setPayments}
          members={members}
          onUpdateMember={handleUpdateMember}
          operatingSettings={operatingSettings}
          onSaveOperatingSettings={handleSaveOperatingSettings}
        />
      );
    }
  } else if (
    route === 'signup-role' ||
    route === 'signup-trainer' ||
    route === 'signup-member-info' ||
    route === 'signup-member-code'
  ) {
    activeContent = (
      <SignupFlow
        route={route}
        theme={theme}
        onToggleTheme={toggleTheme}
        onNavigate={setRoute}
        onCompleteSignup={(notice) => {
          setLoginNotice(notice);
          setRoute('login');
        }}
      />
    );
  } else {
    activeContent = (
      <LoginScreen
        theme={theme}
        onToggleTheme={toggleTheme}
        bannerNotice={loginNotice}
        onDismissBanner={() => setLoginNotice(null)}
        onNavigateSignup={() => {
          setLoginNotice(null);
          setRoute('signup-role');
        }}
        onLoginSuccess={completeLogin}
      />
    );
  }

  return activeContent;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
