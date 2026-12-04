import { supabase, isSupabaseConfigured } from './supabase';

export type UserActivityActionType = 'LOGIN' | 'VIEW_DATA' | 'UPDATE_DATA';

export interface LogUserActivityParams {
  user: any;
  action_type: UserActivityActionType;
  action_detail: string;
}

export interface UserActivityLogRow {
  id?: string;
  user_id?: string | null;
  user_email: string;
  user_name: string;
  user_role: string;
  location_id?: string | null;
  branch_name: string;
  action_type: UserActivityActionType | string;
  action_detail: string;
  device_type: 'Mobile' | 'Website' | string;
  created_at: string;
}

const VIEW_LOG_THROTTLE_MS = 5 * 60 * 1000; // 5 minutes
const SESSION_THROTTLE_STORAGE_KEY = 'gdt_user_activity_view_throttle';
const inMemoryViewThrottle = new Map<string, number>();

// Remember unsupported optional columns if schema uses a narrower set
const omittedColumnsCache = new Set<string>();

function isValidUuid(val: unknown): val is string {
  return (
    typeof val === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim())
  );
}

function getDeviceType(): 'Mobile' | 'Website' {
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 'Mobile';
  }
  return 'Website';
}

function getThrottleMap(): Record<string, number> {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(SESSION_THROTTLE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed;
        }
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return {};
}

function setThrottleTimestamp(key: string, timestamp: number) {
  inMemoryViewThrottle.set(key, timestamp);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const map = getThrottleMap();
      map[key] = timestamp;
      window.sessionStorage.setItem(SESSION_THROTTLE_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage access errors
  }
}

export function resetViewActivityThrottle() {
  inMemoryViewThrottle.clear();
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(SESSION_THROTTLE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
}

function shouldSkipDuplicateView(email: string, actionDetail: string): boolean {
  const key = `${email.toLowerCase()}::${actionDetail}`;
  const now = Date.now();

  const memTs = inMemoryViewThrottle.get(key) || 0;
  const sessionMap = getThrottleMap();
  const sessTs = Number(sessionMap[key] || 0);
  const lastLoggedAt = Math.max(memTs, sessTs);

  if (lastLoggedAt > 0 && now - lastLoggedAt < VIEW_LOG_THROTTLE_MS) {
    return true;
  }

  setThrottleTimestamp(key, now);
  return false;
}

function extractUserFields(rawUser: any) {
  const email = String(
    rawUser?.email ||
    rawUser?.user_email ||
    ''
  )
    .trim()
    .toLowerCase();

  const fullName = String(
    rawUser?.full_name ||
    rawUser?.user_name ||
    rawUser?.user_metadata?.full_name ||
    rawUser?.name ||
    (email ? email.split('@')[0] : '') ||
    'មន្ត្រីរាជការ'
  ).trim();

  const rawRole = String(
    rawUser?.role ||
    rawUser?.user_role ||
    rawUser?.user_metadata?.role ||
    'BranchUser'
  ).trim();
  const normalizedRole =
    rawRole === 'CentralAdmin' || rawRole === 'Admin-GDT' ? 'CentralAdmin' : 'BranchUser';

  const rawLocId =
    rawUser?.location_id ??
    rawUser?.user_metadata?.location_id ??
    null;

  const branchName = String(
    rawUser?.branch_name ||
    rawUser?.location_name ||
    rawUser?.branch ||
    rawUser?.user_metadata?.branch_name ||
    ''
  ).trim();

  const rawId = rawUser?.id || rawUser?.user_id || null;

  return {
    userId: isValidUuid(rawId) ? rawId.trim() : null,
    email,
    fullName,
    role: normalizedRole,
    locationId: rawLocId !== null && rawLocId !== undefined ? String(rawLocId).trim() : null,
    branchName,
  };
}

/**
 * Non-blocking background activity logger for public.user_activity_logs.
 * Guaranteed never to throw or interrupt Sign In or inventory operations.
 */
export async function logUserActivity({
  user,
  action_type,
  action_detail,
}: LogUserActivityParams): Promise<void> {
  try {
    if (!user || !isSupabaseConfigured()) return;

    const extracted = extractUserFields(user);
    if (!extracted.email) return;

    // Reset 5-minute view cache on fresh LOGIN; deduplicate VIEW_DATA within 5 minutes in the same session
    if (action_type === 'LOGIN') {
      resetViewActivityThrottle();
    } else if (action_type === 'VIEW_DATA') {
      if (shouldSkipDuplicateView(extracted.email, action_detail)) {
        return;
      }
    }

    const deviceType = getDeviceType();
    const resolvedBranch =
      extracted.branchName ||
      (extracted.role === 'CentralAdmin' ? 'ស្តុកសម្ភារបច្ចេកទេស HQ-ITSB' : '');

    // Build payload supporting standard Supabase user_activity_logs schema
    const payload: Record<string, any> = {
      user_id: extracted.userId,
      user_email: extracted.email,
      user_name: extracted.fullName,
      user_role: extracted.role,
      location_id: isValidUuid(extracted.locationId) ? extracted.locationId : null,
      branch_name: resolvedBranch || null,
      action_type,
      action_detail,
      device_type: deviceType,
    };

    // Strip any columns previously discovered as absent in this table
    omittedColumnsCache.forEach((col) => {
      delete payload[col];
    });

    let { error } = await supabase.from('user_activity_logs').insert([payload]);

    // Graceful retry if table uses slightly different column names (e.g. email/full_name/role) or omits optional columns
    let attempts = 0;
    while (error && attempts < 5) {
      attempts += 1;
      const errMsg = String(error.message || '');
      const colMatch = errMsg.match(/Could not find the '([^']+)' column/i);

      if (colMatch && colMatch[1]) {
        const missingCol = colMatch[1];
        omittedColumnsCache.add(missingCol);
        delete payload[missingCol];

        // Map to common alternative column names if primary wasn't found
        if (missingCol === 'user_email' && !omittedColumnsCache.has('email')) {
          payload.email = extracted.email;
        } else if (missingCol === 'user_name' && !omittedColumnsCache.has('full_name')) {
          payload.full_name = extracted.fullName;
        } else if (missingCol === 'user_role' && !omittedColumnsCache.has('role')) {
          payload.role = extracted.role;
        } else if (missingCol === 'branch_name' && !omittedColumnsCache.has('location_name')) {
          payload.location_name = resolvedBranch || null;
        }

        const retryRes = await supabase.from('user_activity_logs').insert([payload]);
        error = retryRes.error;
        continue;
      }

      // Handle UUID syntax mismatch if location_id or user_id expects text/uuid differently
      if (error.code === '22P02') {
        if (payload.location_id) {
          payload.location_id = null;
        } else if (payload.user_id) {
          payload.user_id = null;
        } else {
          break;
        }
        const retryRes = await supabase.from('user_activity_logs').insert([payload]);
        error = retryRes.error;
        continue;
      }

      break;
    }

    if (error) {
      console.warn('Non-blocking user_activity_logs insert notice:', error.message || error);
    }
  } catch (e) {
    console.warn('Non-blocking user_activity_logs error:', e);
  }
}

/**
 * Normalize a row fetched from public.user_activity_logs regardless of column aliases
 */
export function normalizeActivityLogRow(row: any): UserActivityLogRow {
  return {
    id: row?.id ? String(row.id) : undefined,
    user_id: row?.user_id ? String(row.user_id) : null,
    user_email: String(row?.user_email || row?.email || '').trim().toLowerCase(),
    user_name: String(row?.user_name || row?.full_name || row?.name || '').trim(),
    user_role: String(row?.user_role || row?.role || 'BranchUser').trim(),
    location_id: row?.location_id ? String(row.location_id) : null,
    branch_name: String(row?.branch_name || row?.location_name || row?.branch || '').trim(),
    action_type: String(row?.action_type || '').toUpperCase(),
    action_detail: String(row?.action_detail || '').trim(),
    device_type: String(row?.device_type || 'Website').trim(),
    created_at: String(row?.created_at || row?.logged_at || row?.timestamp || new Date().toISOString()),
  };
}
