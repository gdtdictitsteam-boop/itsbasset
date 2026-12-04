/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { LanguageProvider } from './contexts/LanguageContext';
import { LocationProvider, useLocationContext } from './contexts/LocationContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { InventoryProvider } from './contexts/InventoryContext';
import { ProtectedRoute } from './components/ProtectedRoute';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { UserManagementModal } from './components/UserManagementModal';
import { DashboardView } from './views/DashboardView';
import { InventoryView } from './views/InventoryView';
import { StockInView } from './views/StockInView';
import { StockOutView } from './views/StockOutView';
import { HandoverView } from './views/HandoverView';
import { AuditTrailView } from './views/AuditTrailView';
import { NewItemView } from './views/NewItemView';
import { AdjustmentView } from './views/AdjustmentView';
import { ExecutiveReportView } from './views/ExecutiveReportView';
import { UserLogsView } from './views/UserLogsView';
import { useLanguage } from './contexts/LanguageContext';
import { logUserActivity } from './lib/activityLogger';

function MainLayout() {
  const [currentView, setCurrentView] = useState('dashboard');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { t } = useLanguage();
  const { user, userProfile, userDisplayName, userLocationId, userRole, isBranchUser, isCentralAdmin } = useAuth();
  const { allLocationsList, assignedBranchLocation } = useLocationContext();

  // Enforce view restriction for BranchUser and block removed 'sql' view for all roles:
  useEffect(() => {
    if (currentView === 'sql' || currentView === 'sql-schema' || currentView === 'database') {
      setCurrentView('dashboard');
      return;
    }
    if (isBranchUser && !['dashboard', 'inventory', 'executiveReport', 'stockOut', 'adjustment', 'auditTrail'].includes(currentView)) {
      setCurrentView('dashboard');
    }
  }, [isBranchUser, currentView]);

  // Non-blocking VIEW_DATA logger for Dashboard, Inventory, and Reports (5-min same-session deduplication handled inside activityLogger)
  useEffect(() => {
    const viewDetailsMap: Record<string, string> = {
      dashboard: 'ចូលមើលផ្ទាំងគ្រប់គ្រង (Dashboard)',
      inventory: 'ចូលមើលស្តុកបច្ចុប្បន្ន (Inventory)',
      executiveReport: 'ចូលមើលរបាយការណ៍រួម (Reports)',
    };
    const detail = viewDetailsMap[currentView];
    if (!detail) return;

    const email = userProfile?.email || user?.email;
    if (!email) return;

    const rawLocId = String(userLocationId || userProfile?.location_id || '').trim();
    const matchedLoc = allLocationsList.find(
      (l) =>
        l.id !== 'ALL' &&
        (String(l.id) === rawLocId || String(l.code).toUpperCase() === rawLocId.toUpperCase())
    );
    const resolvedBranch =
      (userProfile as any)?.branch_name ||
      assignedBranchLocation?.name_kh ||
      matchedLoc?.name_kh ||
      (isCentralAdmin ? 'ស្តុកសម្ភារបច្ចេកទេស HQ-ITSB' : '');

    void logUserActivity({
      user: {
        id: userProfile?.id || user?.id,
        email,
        full_name: userDisplayName || userProfile?.full_name,
        role: userRole,
        location_id: rawLocId || null,
        branch_name: resolvedBranch,
      },
      action_type: 'VIEW_DATA',
      action_detail: detail,
    });
  }, [
    currentView,
    user?.id,
    user?.email,
    userProfile,
    userDisplayName,
    userLocationId,
    userRole,
    isCentralAdmin,
    assignedBranchLocation,
    allLocationsList,
  ]);

  const renderView = () => {
    // If BranchUser, allow the permitted views (dashboard, inventory & executiveReport locked to assigned branch)
    if (isBranchUser) {
      switch (currentView) {
        case 'dashboard':
          return <DashboardView onNavigate={(view) => setCurrentView(view)} />;
        case 'inventory':
          return <InventoryView />;
        case 'executiveReport':
          return <ExecutiveReportView />;
        case 'stockOut':
          return <StockOutView />;
        case 'adjustment':
          return <AdjustmentView />;
        case 'auditTrail':
          return <AuditTrailView />;
        default:
          return <DashboardView onNavigate={(view) => setCurrentView(view)} />;
      }
    }

    // Full access for CentralAdmin (excluding removed SQL viewer)
    switch (currentView) {
      case 'dashboard':
        return <DashboardView onNavigate={(view) => setCurrentView(view)} />;
      case 'inventory':
        return <InventoryView />;
      case 'executiveReport':
        return <ExecutiveReportView />;
      case 'stockIn':
        return (
          <ProtectedRoute allowedRoles={['CentralAdmin', 'Admin-GDT']}>
            <StockInView onNavigate={(view) => setCurrentView(view)} />
          </ProtectedRoute>
        );
      case 'handover':
        return <HandoverView />;
      case 'newSku':
        return (
          <ProtectedRoute allowedRoles={['CentralAdmin', 'Admin-GDT']}>
            <NewItemView />
          </ProtectedRoute>
        );
      case 'stockOut':
        return <StockOutView />;
      case 'adjustment':
        return <AdjustmentView />;
      case 'auditTrail':
        return <AuditTrailView />;
      case 'userLogs':
        return (
          <ProtectedRoute allowedRoles={['CentralAdmin', 'Admin-GDT']}>
            <UserLogsView />
          </ProtectedRoute>
        );
      default:
        return <DashboardView onNavigate={(view) => setCurrentView(view)} />;
    }
  };

  return (
    <div className="flex flex-col h-screen w-full max-w-[100vw] bg-[#EBF4F0] text-[#0B3C2D] overflow-hidden overflow-x-hidden font-siemreap app-shell">
      <div className="no-print">
        <Header onOpenMobileMenu={() => setIsMobileMenuOpen(true)} />
      </div>
      
      <div className="flex flex-1 overflow-hidden relative">
        <div className="no-print flex">
          <Sidebar
            currentView={currentView}
            setCurrentView={setCurrentView}
            isOpen={isMobileMenuOpen}
            onClose={() => setIsMobileMenuOpen(false)}
          />
        </div>
        
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 md:p-6 pb-24 lg:pb-6 ml-0 lg:-ml-5 mr-0 mt-0 lg:-mt-[11px] bg-[#F4F7F6] print-main-container">
          {renderView()}
        </main>
      </div>

      {/* User Management & RBAC Modal for CentralAdmin */}
      <div className="no-print">
        <UserManagementModal />
      </div>

      {/* Fixed Mobile Bottom Navigation Bar (< lg) */}
      <MobileBottomNav currentView={currentView} onNavigate={setCurrentView} />

      <footer className="no-print hidden lg:flex bg-[#D2EADF] border-t border-[#B8DEC8] py-2 sm:py-2.5 px-3 sm:px-6 flex-col sm:flex-row justify-between items-center gap-1 text-[10px] sm:text-[11px] font-semibold text-[#124D3A] shrink-0 text-center sm:text-left">
        <div className="flex items-center space-x-2 sm:space-x-4">
          <span>Version 2.4.0-stable</span>
          <span className="text-[#8BCAAD]">|</span>
          <span>Support: it-support@tax.gov.kh</span>
        </div>
        <div className="truncate max-w-full">
          {t.copyright}
        </div>
      </footer>
    </div>
  );
}

function AuthenticatedApp() {
  return (
    <ProtectedRoute>
      <MainLayout />
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <LocationProvider>
          <InventoryProvider>
            <AuthenticatedApp />
          </InventoryProvider>
        </LocationProvider>
      </AuthProvider>
    </LanguageProvider>
  );
}
