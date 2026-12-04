import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useLocationContext } from '../contexts/LocationContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { normalizeActivityLogRow, UserActivityLogRow } from '../lib/activityLogger';
import {
  Activity,
  Search,
  RefreshCw,
  Calendar,
  Users,
  LogIn,
  Eye,
  Edit3,
  Monitor,
  Smartphone,
  ShieldAlert,
  Clock,
  Filter,
} from 'lucide-react';

function getCurrentMonthValue(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function toLocalMonthKey(isoString: string): string {
  try {
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return '';
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
  } catch {
    return '';
  }
}

function formatDateTimeKh(isoString?: string | null): string {
  if (!isoString) return 'មិនទាន់មាន';
  try {
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return 'មិនទាន់មាន';
    const dd = String(dt.getDate()).padStart(2, '0');
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const yyyy = dt.getFullYear();
    const hh = String(dt.getHours()).padStart(2, '0');
    const min = String(dt.getMinutes()).padStart(2, '0');
    return `${dd}/${mm}/${yyyy} • ${hh}:${min}`;
  } catch {
    return 'មិនទាន់មាន';
  }
}

export function UserLogsView() {
  const { isCentralAdmin, usersList, fetchUsersList } = useAuth();
  const { allLocationsList } = useLocationContext();

  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthValue);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [activeSection, setActiveSection] = useState<'ALL' | 'SUMMARY' | 'DETAILS'>('ALL');
  const [logs, setLogs] = useState<UserActivityLogRow[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Pagination for Detailed Log table
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'ALL'>(25);

  const resolveBranchLabel = useCallback(
    (locId?: string | null, branchName?: string | null, role?: string | null): string => {
      if (branchName && branchName.trim()) {
        return branchName.trim();
      }
      const rawLoc = String(locId || '').trim();
      if (rawLoc) {
        const legacyMap: Record<string, string> = {
          '1': 'HQ-ITSB',
          '2': '7MK',
          '3': 'CKM',
          '4': 'DKO',
          '5': 'DPE',
          '6': 'TKO',
          '24': 'KPC',
        };
        const targetCode = legacyMap[rawLoc] || rawLoc;
        const matched = allLocationsList.find(
          (l) =>
            String(l.id) === rawLoc ||
            String(l.code).toUpperCase() === targetCode.toUpperCase()
        );
        if (matched) {
          return matched.code && matched.code !== 'ALL'
            ? `[${matched.code}] ${matched.name_kh}`
            : matched.name_kh;
        }
      }
      if (role === 'CentralAdmin' || role === 'Admin-GDT') {
        return '[HQ-ITSB] ស្តុកសម្ភារបច្ចេកទេស HQ-ITSB';
      }
      return '-';
    },
    [allLocationsList]
  );

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    setFetchError(null);

    if (!isSupabaseConfigured()) {
      setLogs([]);
      setLoading(false);
      return;
    }

    try {
      const [yStr, mStr] = selectedMonth.split('-');
      const year = Number(yStr) || new Date().getFullYear();
      const monthIndex = (Number(mStr) || 1) - 1;

      // Buffer by +/- 1 day to handle timezone offsets accurately, then strictly filter in local month
      const startBuffered = new Date(year, monthIndex, 0, 0, 0, 0);
      const endBuffered = new Date(year, monthIndex + 1, 2, 23, 59, 59);

      let queryData: any[] | null = null;
      let queryErr: any = null;

      const primaryRes = await supabase
        .from('user_activity_logs')
        .select('*')
        .gte('created_at', startBuffered.toISOString())
        .lte('created_at', endBuffered.toISOString())
        .order('created_at', { ascending: false })
        .limit(3000);

      if (primaryRes.error) {
        // Fallback if table timestamp column uses a different name or order clause differs
        const fallbackRes = await supabase
          .from('user_activity_logs')
          .select('*')
          .limit(2000);
        queryData = fallbackRes.data;
        queryErr = fallbackRes.error;
      } else {
        queryData = primaryRes.data;
        queryErr = primaryRes.error;
      }

      if (queryErr) {
        console.warn('Error querying user_activity_logs:', queryErr);
        setFetchError(queryErr.message || 'មិនអាចទាញយកទិន្នន័យប្រវត្តិចូលប្រើប្រាស់បានទេ');
        setLogs([]);
      } else {
        const normalized = (queryData || [])
          .map(normalizeActivityLogRow)
          .filter((row) => {
            const rowMonth = toLocalMonthKey(row.created_at);
            return !rowMonth || rowMonth === selectedMonth;
          })
          .sort(
            (a, b) =>
              new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
          );
        setLogs(normalized);
      }
    } catch (err: any) {
      console.warn('Exception fetching user_activity_logs:', err);
      setFetchError(err?.message || 'មានបញ្ហាបច្ចេកទេសក្នុងការទាញទិន្នន័យ');
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [selectedMonth]);

  useEffect(() => {
    fetchUsersList();
  }, [fetchUsersList]);

  useEffect(() => {
    fetchLogs();
    setCurrentPage(1);
  }, [fetchLogs]);

  // Build Monthly Summary per officer (including officers with 0 activity this month)
  const monthlySummaryRows = useMemo(() => {
    type OfficerAgg = {
      key: string;
      name: string;
      email: string;
      role: string;
      branch: string;
      loginCount: number;
      viewCount: number;
      updateCount: number;
      lastActive: string | null;
    };

    const map = new Map<string, OfficerAgg>();

    // Seed all officers from user_profiles
    usersList.forEach((u) => {
      const email = String(u.email || '').trim().toLowerCase();
      if (!email) return;
      map.set(email, {
        key: email,
        name: u.full_name || email.split('@')[0],
        email,
        role: u.role || 'BranchUser',
        branch: resolveBranchLabel(u.location_id, u.branch_name || u.branch, u.role),
        loginCount: 0,
        viewCount: 0,
        updateCount: 0,
        lastActive: null,
      });
    });

    // Aggregate month logs (logs are sorted newest-first)
    logs.forEach((log) => {
      const email = String(log.user_email || '').trim().toLowerCase();
      if (!email) return;

      let existing = map.get(email);
      if (!existing) {
        existing = {
          key: email,
          name: log.user_name || email.split('@')[0],
          email,
          role: log.user_role || 'BranchUser',
          branch: resolveBranchLabel(log.location_id, log.branch_name, log.user_role),
          loginCount: 0,
          viewCount: 0,
          updateCount: 0,
          lastActive: null,
        };
        map.set(email, existing);
      } else if ((!existing.branch || existing.branch === '-') && log.branch_name) {
        existing.branch = resolveBranchLabel(log.location_id, log.branch_name, log.user_role);
      }

      if (log.action_type === 'LOGIN') {
        existing.loginCount += 1;
      } else if (log.action_type === 'VIEW_DATA') {
        existing.viewCount += 1;
      } else if (log.action_type === 'UPDATE_DATA') {
        existing.updateCount += 1;
      }

      if (
        !existing.lastActive ||
        new Date(log.created_at).getTime() > new Date(existing.lastActive).getTime()
      ) {
        existing.lastActive = log.created_at;
      }
    });

    const query = searchQuery.trim().toLowerCase();
    const list = Array.from(map.values()).filter((row) => {
      if (!query) return true;
      return (
        row.name.toLowerCase().includes(query) ||
        row.email.toLowerCase().includes(query) ||
        row.branch.toLowerCase().includes(query)
      );
    });

    // Sort: most recently active first, then by login/update count, then name
    return list.sort((a, b) => {
      const tA = a.lastActive ? new Date(a.lastActive).getTime() : 0;
      const tB = b.lastActive ? new Date(b.lastActive).getTime() : 0;
      if (tB !== tA) return tB - tA;
      return a.name.localeCompare(b.name);
    });
  }, [usersList, logs, searchQuery, resolveBranchLabel]);

  // Filter detailed logs
  const filteredDetailedLogs = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (actionFilter !== 'ALL' && log.action_type !== actionFilter) {
        return false;
      }
      if (!query) return true;
      const branch = resolveBranchLabel(log.location_id, log.branch_name, log.user_role).toLowerCase();
      return (
        log.user_name.toLowerCase().includes(query) ||
        log.user_email.toLowerCase().includes(query) ||
        branch.includes(query) ||
        log.action_detail.toLowerCase().includes(query) ||
        log.action_type.toLowerCase().includes(query)
      );
    });
  }, [logs, actionFilter, searchQuery, resolveBranchLabel]);

  const paginatedDetailedLogs = useMemo(() => {
    if (itemsPerPage === 'ALL') return filteredDetailedLogs;
    const startIdx = (currentPage - 1) * itemsPerPage;
    return filteredDetailedLogs.slice(startIdx, startIdx + itemsPerPage);
  }, [filteredDetailedLogs, currentPage, itemsPerPage]);

  const totalPages = useMemo(() => {
    if (itemsPerPage === 'ALL' || filteredDetailedLogs.length === 0) return 1;
    return Math.ceil(filteredDetailedLogs.length / itemsPerPage);
  }, [filteredDetailedLogs.length, itemsPerPage]);

  // Monthly summary metrics
  const stats = useMemo(() => {
    const totalOfficers = monthlySummaryRows.length;
    const loggedInOfficers = monthlySummaryRows.filter((r) => r.loginCount > 0).length;
    const updatedOfficers = monthlySummaryRows.filter((r) => r.updateCount > 0).length;
    const totalEvents = logs.length;
    return { totalOfficers, loggedInOfficers, updatedOfficers, totalEvents };
  }, [monthlySummaryRows, logs.length]);

  if (!isCentralAdmin) {
    return (
      <div className="max-w-xl mx-auto mt-10 bg-white border border-rose-200 rounded-2xl p-6 text-center shadow-xs font-siemreap">
        <div className="w-12 h-12 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-3">
          <ShieldAlert size={24} />
        </div>
        <h2 className="text-base font-bold text-slate-900">មិនមានសិទ្ធិចូលប្រើទំព័រនេះទេ (Access Denied)</h2>
        <p className="text-xs text-slate-600 mt-1">
          ទំព័រប្រវត្តិចូលប្រើប្រាស់ (User Logs) អាចចូលមើលបានតែគណនី CentralAdmin ប៉ុណ្ណោះ។
        </p>
      </div>
    );
  }

  const renderActionBadge = (type: string) => {
    switch (type) {
      case 'LOGIN':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
            <LogIn size={12} />
            LOGIN
          </span>
        );
      case 'VIEW_DATA':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-teal-50 text-teal-700 border border-teal-200 whitespace-nowrap">
            <Eye size={12} />
            VIEW_DATA
          </span>
        );
      case 'UPDATE_DATA':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200 whitespace-nowrap">
            <Edit3 size={12} />
            UPDATE_DATA
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
            {type || 'OTHER'}
          </span>
        );
    }
  };

  return (
    <div className="space-y-5 font-siemreap pb-6">
      {/* Page Header & Controls */}
      <div className="bg-white rounded-2xl border border-[#CDE5DA] shadow-xs p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2.5 bg-[#E1F2EA] text-[#03291E] rounded-xl border border-[#BDE0D0] shrink-0">
              <Activity size={22} />
            </div>
            <div>
              <h1 className="text-base sm:text-xl font-bold text-[#03291E]">
                ប្រវត្តិការចូលប្រើប្រាស់ប្រព័ន្ធ (User Activity Logs)
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                តាមដានការចូលប្រើប្រាស់ ការមើលទិន្នន័យស្តុក និងការធ្វើបច្ចុប្បន្នភាពប្រចាំខែរបស់មន្ត្រីសាខាទាំងអស់
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              fetchUsersList();
              fetchLogs();
            }}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[40px] rounded-xl bg-[#03291E] hover:bg-[#1E6047] text-white text-xs font-bold transition-colors shadow-2xs disabled:opacity-60 cursor-pointer self-start md:self-auto"
          >
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            <span>ធ្វើបច្ចុប្បន្នភាព</span>
          </button>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 pt-2 border-t border-slate-100">
          {/* Month / Year Picker */}
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1.5">
              <Calendar size={13} className="text-[#1E6047]" />
              <span>ប្រចាំខែ / ឆ្នាំ (Month / Year)</span>
            </label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => {
                if (e.target.value) {
                  setSelectedMonth(e.target.value);
                }
              }}
              className="w-full px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white transition-all"
            />
          </div>

          {/* Search Input */}
          <div className="lg:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1.5">
              <Search size={13} className="text-[#1E6047]" />
              <span>ស្វែងរកមន្ត្រី ឬ សាខា (Search)</span>
            </label>
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="ឈ្មោះមន្ត្រី, អ៊ីមែល ឬ ឈ្មោះសាខា..."
                className="w-full pl-9 pr-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-medium text-slate-800 outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white transition-all"
              />
            </div>
          </div>

          {/* Action Type Filter */}
          <div className="lg:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1.5">
              <Filter size={13} className="text-[#1E6047]" />
              <span>ប្រភេទសកម្មភាព</span>
            </label>
            <select
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full px-3 py-2 min-h-[40px] bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white transition-all cursor-pointer"
            >
              <option value="ALL">ទាំងអស់ (All)</option>
              <option value="LOGIN">LOGIN</option>
              <option value="VIEW_DATA">VIEW_DATA</option>
              <option value="UPDATE_DATA">UPDATE_DATA</option>
            </select>
          </div>

          {/* Display Tab Selector */}
          <div className="lg:col-span-3 flex flex-col justify-end">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">ទម្រង់បង្ហាញ (View Mode)</label>
            <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 min-h-[40px]">
              <button
                type="button"
                onClick={() => setActiveSection('ALL')}
                className={`text-[11px] font-bold rounded-lg px-2 py-1 transition-all cursor-pointer ${
                  activeSection === 'ALL'
                    ? 'bg-white text-[#03291E] shadow-2xs border border-[#CDE5DA]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                ទាំងពីរ
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('SUMMARY')}
                className={`text-[11px] font-bold rounded-lg px-2 py-1 transition-all cursor-pointer ${
                  activeSection === 'SUMMARY'
                    ? 'bg-white text-[#03291E] shadow-2xs border border-[#CDE5DA]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                សង្ខេបខែ
              </button>
              <button
                type="button"
                onClick={() => setActiveSection('DETAILS')}
                className={`text-[11px] font-bold rounded-lg px-2 py-1 transition-all cursor-pointer ${
                  activeSection === 'DETAILS'
                    ? 'bg-white text-[#03291E] shadow-2xs border border-[#CDE5DA]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                លម្អិត
              </button>
            </div>
          </div>
        </div>

        {/* Summary Mini Stat Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="bg-[#F2F9F6] border border-[#CDE5DA] rounded-xl p-3 flex items-center gap-3">
            <div className="p-2 bg-white rounded-lg border border-[#CDE5DA] text-[#1E6047] shrink-0">
              <Users size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-600 truncate">មន្ត្រីសរុប</div>
              <div className="text-base sm:text-lg font-bold text-[#03291E]">{stats.totalOfficers} នាក់</div>
            </div>
          </div>

          <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 flex items-center gap-3">
            <div className="p-2 bg-white rounded-lg border border-emerald-200 text-emerald-700 shrink-0">
              <LogIn size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-emerald-800 truncate">បាន Login ក្នុងខែ</div>
              <div className="text-base sm:text-lg font-bold text-emerald-900">{stats.loggedInOfficers} នាក់</div>
            </div>
          </div>

          <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 flex items-center gap-3">
            <div className="p-2 bg-white rounded-lg border border-blue-200 text-blue-700 shrink-0">
              <Edit3 size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-blue-800 truncate">បានធ្វើបច្ចុប្បន្នភាព</div>
              <div className="text-base sm:text-lg font-bold text-blue-900">{stats.updatedOfficers} នាក់</div>
            </div>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center gap-3">
            <div className="p-2 bg-white rounded-lg border border-slate-200 text-slate-700 shrink-0">
              <Clock size={18} />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-600 truncate">កំណត់ត្រាសរុបក្នុងខែ</div>
              <div className="text-base sm:text-lg font-bold text-slate-900">{stats.totalEvents} ដង</div>
            </div>
          </div>
        </div>

        {fetchError && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium">
            ⚠️ ការជូនដំណឹង Supabase: {fetchError}
          </div>
        )}
      </div>

      {/* SECTION 1: Monthly User Activity Summary Table */}
      {(activeSection === 'ALL' || activeSection === 'SUMMARY') && (
        <div className="bg-white rounded-2xl border border-[#CDE5DA] shadow-xs overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-[#F2F9F6] border-b border-[#CDE5DA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#03291E]">
                តារាងសង្ខេបសកម្មភាពមន្ត្រីប្រចាំខែ ({selectedMonth})
              </h2>
              <p className="text-[11px] text-slate-500">
                បង្ហាញពីការចូលប្រើ ការចូលមើលស្តុក និងការធ្វើបច្ចុប្បន្នភាពទិន្នន័យរបស់មន្ត្រីម្នាក់ៗ
              </p>
            </div>
            <span className="text-xs font-bold text-[#1E6047] bg-white px-3 py-1 rounded-lg border border-[#CDE5DA] self-start sm:self-auto">
              បង្ហាញ {monthlySummaryRows.length} គណនី
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                  <th className="py-3 px-4">ឈ្មោះមន្ត្រី & អ៊ីមែល</th>
                  <th className="py-3 px-4">សាខាប្រចាំការ</th>
                  <th className="py-3 px-4 text-center">ចំនួនដង Login ក្នុងខែ</th>
                  <th className="py-3 px-4 text-center">បានចូលមើលសម្ភារ?</th>
                  <th className="py-3 px-4 text-center">បានធ្វើបច្ចុប្បន្នភាពទិន្នន័យ?</th>
                  <th className="py-3 px-4">ចូលប្រើចុងក្រោយ (Last Active)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {loading && monthlySummaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-xs">
                      កំពុងទាញយកទិន្នន័យ...
                    </td>
                  </tr>
                ) : monthlySummaryRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-xs">
                      មិនមានទិន្នន័យមន្ត្រីត្រូវនឹងការស្វែងរកឡើយ
                    </td>
                  </tr>
                ) : (
                  monthlySummaryRows.map((row) => (
                    <tr key={row.key} className="hover:bg-[#F7FCFA] transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-bold text-[#03291E] text-xs sm:text-sm">{row.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{row.email}</div>
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700 max-w-[240px]">
                        <div className="truncate" title={row.branch}>
                          {row.branch}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center">
                        {row.loginCount > 0 ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                            {row.loginCount} ដង
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 whitespace-nowrap">
                            មិនទាន់ Login
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {row.viewCount > 0 ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-teal-100 text-teal-800 border border-teal-200 whitespace-nowrap">
                            បានមើល ({row.viewCount} ដង)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 whitespace-nowrap">
                            មិនទាន់មើល
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {row.updateCount > 0 ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800 border border-blue-200 whitespace-nowrap">
                            បានធ្វើបច្ចុប្បន្នភាព ({row.updateCount} ដង)
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500 border border-slate-200 whitespace-nowrap">
                            មិនទាន់មាន
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-600 whitespace-nowrap">
                        {formatDateTimeKh(row.lastActive)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 2: Detailed Activity Log Table */}
      {(activeSection === 'ALL' || activeSection === 'DETAILS') && (
        <div className="bg-white rounded-2xl border border-[#CDE5DA] shadow-xs overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 bg-[#F2F9F6] border-b border-[#CDE5DA] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-[#03291E]">
                ប្រវត្តិសកម្មភាពលម្អិត (Detailed Activity Log)
              </h2>
              <p className="text-[11px] text-slate-500">
                រៀបតាមលំដាប់ពេលវេលាចុងក្រោយបំផុត (Newest First) សម្រាប់ខែ {selectedMonth}
              </p>
            </div>

            <div className="flex items-center gap-2 self-start sm:self-auto">
              <span className="text-[11px] font-semibold text-slate-600">បង្ហាញ៖</span>
              <select
                value={String(itemsPerPage)}
                onChange={(e) => {
                  const val = e.target.value;
                  setItemsPerPage(val === 'ALL' ? 'ALL' : Number(val));
                  setCurrentPage(1);
                }}
                className="px-2.5 py-1 bg-white border border-[#CDE5DA] rounded-lg text-xs font-bold text-[#03291E] outline-none cursor-pointer"
              >
                <option value="25">25 ជួរ</option>
                <option value="50">50 ជួរ</option>
                <option value="100">100 ជួរ</option>
                <option value="ALL">ទាំងអស់ ({filteredDetailedLogs.length})</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[860px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
                  <th className="py-3 px-4">កាលបរិច្ឆេទ/ម៉ោង</th>
                  <th className="py-3 px-4">មន្ត្រី</th>
                  <th className="py-3 px-4">សាខា</th>
                  <th className="py-3 px-4">ប្រភេទសកម្មភាព</th>
                  <th className="py-3 px-4">ព័ត៌មានលម្អិត</th>
                  <th className="py-3 px-4 text-center">ឧបករណ៍</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                {loading && paginatedDetailedLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-xs">
                      កំពុងទាញយកប្រវត្តិសកម្មភាព...
                    </td>
                  </tr>
                ) : paginatedDetailedLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500 text-xs">
                      មិនមានកំណត់ត្រាសកម្មភាពសម្រាប់ខែ {selectedMonth} នេះឡើយ
                    </td>
                  </tr>
                ) : (
                  paginatedDetailedLogs.map((log, idx) => {
                    const branchText = resolveBranchLabel(log.location_id, log.branch_name, log.user_role);
                    const isMobile = String(log.device_type).toLowerCase() === 'mobile';
                    return (
                      <tr key={log.id || `${log.user_email}-${log.created_at}-${idx}`} className="hover:bg-[#F7FCFA] transition-colors">
                        <td className="py-3 px-4 text-xs font-mono text-slate-700 whitespace-nowrap">
                          {formatDateTimeKh(log.created_at)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-[#03291E] text-xs sm:text-sm">
                            {log.user_name || log.user_email}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">{log.user_email}</div>
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-slate-700 max-w-[220px]">
                          <div className="truncate" title={branchText}>
                            {branchText}
                          </div>
                        </td>
                        <td className="py-3 px-4">{renderActionBadge(log.action_type)}</td>
                        <td className="py-3 px-4 text-xs text-slate-700 font-medium max-w-[320px]">
                          {log.action_detail || '-'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold border whitespace-nowrap ${
                              isMobile
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {isMobile ? <Smartphone size={12} /> : <Monitor size={12} />}
                            {isMobile ? 'Mobile' : 'Website'}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          {itemsPerPage !== 'ALL' && totalPages > 1 && (
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="text-slate-600 font-medium">
                ទំព័រទី {currentPage} នៃ {totalPages} (សរុប {filteredDetailedLogs.length} កំណត់ត្រា)
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  មុន
                </button>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  បន្ទាប់
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
