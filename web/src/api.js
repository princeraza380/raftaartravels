// Raftaar Travel Frontend API Client

const ENV_API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const TOKEN_KEY = 'raftaar_auth_token';
const USER_KEY = 'raftaar_auth_user';
const LOGIN_AT_KEY = 'raftaar_login_at';
const LAST_ACTIVITY_KEY = 'raftaar_last_activity_at';
const SERVER_URL_KEY = 'raftaar_api_base_url';
export const SESSION_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutes inactivity timeout

export function isNativeApp() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.Capacitor?.isNativePlatform?.() ||
    window.location.protocol === 'capacitor:' ||
    window.location.protocol === 'file:'
  );
}

const SAFE_LOCAL_HTTP_RE = /^http:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/i;

function isAllowedApiOrigin(url) {
  if (!url) return false;
  if (/^https:\/\/[A-Za-z0-9._-]+(:\d+)?$/i.test(url)) return true;
  if (isNativeApp() || !import.meta.env.PROD) {
    return SAFE_LOCAL_HTTP_RE.test(url);
  }
  return false;
}

export function getDefaultApiBaseUrl() {
  if (ENV_API_URL) return ENV_API_URL;
  return isNativeApp() ? 'http://10.0.2.2:8000' : '';
}

export function getApiBaseUrl() {
  if (import.meta.env.PROD && ENV_API_URL) return ENV_API_URL;
  try {
    const custom = localStorage.getItem(SERVER_URL_KEY);
    const clean = custom ? custom.trim().replace(/\/+$/, '') : '';
    if (clean && isAllowedApiOrigin(clean)) {
      return clean;
    }
  } catch {
    // ignore storage errors
  }
  return getDefaultApiBaseUrl();
}

export function setApiBaseUrl(url) {
  const clean = (url || '').trim().replace(/\/+$/, '');
  if (clean && isAllowedApiOrigin(clean)) {
    localStorage.setItem(SERVER_URL_KEY, clean);
  } else {
    localStorage.removeItem(SERVER_URL_KEY);
  }
}

export function touchUserActivity() {
  try {
    if (localStorage.getItem(TOKEN_KEY)) {
      localStorage.setItem(LAST_ACTIVITY_KEY, String(Date.now()));
    }
  } catch {
    // ignore storage errors
  }
}

export function getTokenIssueTime() {
  try {
    return Number(localStorage.getItem(LOGIN_AT_KEY) || 0);
  } catch {
    return 0;
  }
}

export function getLastActivityTime() {
  try {
    return Number(localStorage.getItem(LAST_ACTIVITY_KEY) || localStorage.getItem(LOGIN_AT_KEY) || 0);
  } catch {
    return 0;
  }
}

export function isSessionExpired() {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    if (!token) return false;
    const rawActivity = localStorage.getItem(LAST_ACTIVITY_KEY) || localStorage.getItem(LOGIN_AT_KEY);
    if (!rawActivity) return true;
    const idleMs = Date.now() - Number(rawActivity);
    return !Number.isFinite(idleMs) || idleMs >= SESSION_MAX_AGE_MS || idleMs < 0;
  } catch {
    return true;
  }
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(LOGIN_AT_KEY);
  localStorage.removeItem(LAST_ACTIVITY_KEY);
}

export function getAuthToken() {
  if (isSessionExpired()) {
    clearAuthSession();
    return '';
  }
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setAuthSession(token, user) {
  if (token) {
    const now = String(Date.now());
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(LOGIN_AT_KEY, now);
    localStorage.setItem(LAST_ACTIVITY_KEY, now);
  }
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function getStoredUser() {
  if (isSessionExpired()) {
    clearAuthSession();
    return null;
  }
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// Global API loading & error event tracker
let activeBlockingCount = 0;
let activeBackgroundCount = 0;
let activeLabel = 'Loading...';

function inferLoadingMeta(endpoint, method) {
  const path = String(endpoint || '').split('?')[0];
  if (path.includes('/api/auth/me/')) return { label: 'Verifying session...', skip: true, background: true };
  if (path.includes('/api/rail/stations/')) return { label: 'Searching stations...', skip: false, background: true };
  if (path.includes('/api/rail/trains/autocomplete/')) return { label: 'Searching trains...', skip: false, background: true };
  if (path.includes('/api/trips/geocode/')) return { label: 'Finding location...', skip: false, background: true };
  if (path.includes('/api/trips/locations/')) return { label: 'Loading locations...', skip: false, background: true };
  if (path.includes('/api/rail/trains/search/')) return { label: 'Searching trains...', skip: false, background: false };
  if (path.includes('/schedule/')) return { label: 'Loading train route...', skip: false, background: false };
  if (path.includes('/availability/')) return { label: 'Checking seat availability...', skip: false, background: false };
  if (path.includes('/live-status/') || path.includes('/live-board/')) return { label: 'Checking live status...', skip: false, background: true };
  if (path.includes('/api/rail/book/')) return { label: 'Booking train ticket...', skip: false, background: false };
  if (path.includes('/api/trips/search/')) return { label: 'Searching buses...', skip: false, background: false };
  if (path.includes('/hold/') || path.includes('/release/')) return { label: 'Updating seats...', skip: false, background: false };
  if (path.includes('/api/bookings/create/')) return { label: 'Confirming booking...', skip: false, background: false };
  if (path.includes('/api/rides/estimate/')) return { label: 'Calculating fares...', skip: false, background: true };
  if (path.includes('/api/rides/request/')) return { label: 'Booking ride...', skip: false, background: false };
  if (path.includes('/api/rides/')) return { label: 'Loading rides...', skip: false, background: method === 'GET' };
  if (path.includes('/api/auth/login/') || path.includes('/api/auth/phone-login/')) return { label: 'Signing in...', skip: false, background: false };
  if (path.includes('/api/auth/register/')) return { label: 'Creating account...', skip: false, background: false };
  if (path.includes('/api/auth/forgot-password/') || path.includes('/api/auth/reset-password')) return { label: 'Verifying security code...', skip: false, background: false };
  if (path.includes('/api/auth/profile/')) return { label: 'Updating profile...', skip: false, background: false };
  if (path.includes('/api/auth/change-password/')) return { label: 'Updating password...', skip: false, background: false };
  if (path.includes('/api/payments/')) return { label: 'Processing payment...', skip: false, background: false };
  if (path.includes('/api/admin/')) return { label: 'Loading dashboard...', skip: false, background: method === 'GET' };
  if (path.includes('/api/driver/')) return { label: 'Updating ride...', skip: false, background: method === 'GET' };
  return { label: 'Loading...', skip: false, background: false };
}

function emitLoadingState() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('raftaar:loading', {
      detail: {
        blockingCount: activeBlockingCount,
        backgroundCount: activeBackgroundCount,
        label: activeLabel,
      },
    })
  );
}

function emitApiError(message) {
  if (typeof window === 'undefined' || !message) return;
  window.dispatchEvent(new CustomEvent('raftaar:api-error', { detail: { message } }));
}

export async function apiRequest(
  endpoint,
  method = 'GET',
  data = null,
  customHeaders = {},
  { skipActivityTouch = false, skipGlobalLoader = false, loaderLabel = '', backgroundLoader = null } = {}
) {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint}`;
  const token = getAuthToken();
  const meta = inferLoadingMeta(endpoint, method);
  const shouldSkip = skipGlobalLoader || meta.skip;
  const isBg = backgroundLoader === null ? meta.background : Boolean(backgroundLoader);

  if (!shouldSkip) {
    activeLabel = loaderLabel || meta.label || 'Loading...';
    if (isBg) {
      activeBackgroundCount += 1;
    } else {
      activeBlockingCount += 1;
    }
    emitLoadingState();
  }

  const headers = {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...customHeaders,
  };

  const options = {
    method,
    headers,
  };

  if (data && (method === 'POST' || method === 'PUT' || method === 'PATCH')) {
    options.body = JSON.stringify(data);
  }

  try {
    const res = await fetch(url, options);
    const refreshedToken = res.headers?.get?.('X-Refreshed-Token');
    if (refreshedToken) {
      localStorage.setItem(TOKEN_KEY, refreshedToken);
      localStorage.setItem(LOGIN_AT_KEY, String(Date.now()));
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401 && token) {
        clearAuthSession();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('raftaar:session-expired'));
        }
      }
      const errMsg = json.error || json.detail || json.message || `HTTP ${res.status}`;
      const err = new Error(errMsg);
      err.status = res.status;
      err.data = json;
      if (!shouldSkip && res.status !== 401 && res.status !== 404) {
        emitApiError(errMsg);
      }
      throw err;
    }
    if (token && !skipActivityTouch) touchUserActivity();
    return json;
  } catch (err) {
    if (isNativeApp() && err instanceof TypeError) {
      const msg = `Cannot reach backend at ${baseUrl || 'server'}. Check Server Connection settings (use http://10.0.2.2:8000 on emulator or http://<PC-IP>:8000 on phone).`;
      if (!shouldSkip) emitApiError(msg);
      throw new Error(msg);
    }
    if (!shouldSkip && !err?.status && err?.message) {
      emitApiError(err.message);
    }
    console.error(`API Error on ${method} ${endpoint}:`, err);
    throw err;
  } finally {
    if (!shouldSkip) {
      if (isBg) {
        activeBackgroundCount = Math.max(0, activeBackgroundCount - 1);
      } else {
        activeBlockingCount = Math.max(0, activeBlockingCount - 1);
      }
      emitLoadingState();
    }
  }
}

export async function downloadAuthenticatedFile(endpoint, filename = 'document.pdf') {
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${endpoint}`;
  const token = getAuthToken();
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const res = await fetch(url, { method: 'GET', headers });
  const refreshedToken = res.headers?.get?.('X-Refreshed-Token');
  if (refreshedToken) {
    localStorage.setItem(TOKEN_KEY, refreshedToken);
    localStorage.setItem(LOGIN_AT_KEY, String(Date.now()));
  }
  if (!res.ok) {
    throw new Error(`Failed to download file (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
}

const enc = (val) => encodeURIComponent(String(val ?? '').trim());

// Authentication & Wallet
export const authApi = {
  getCurrentUser: (requestConfig = {}) => apiRequest('/api/auth/me/', 'GET', null, {}, requestConfig),
  getProfile: () => apiRequest('/api/auth/profile/'),
  updateProfile: (payload, requestConfig = {}) => apiRequest('/api/auth/profile/', 'PATCH', payload, {}, requestConfig),
  changePassword: (payload) => apiRequest('/api/auth/change-password/', 'POST', payload),
  getNotifications: () => apiRequest('/api/auth/notifications/'),
  getPaymentHistory: () => apiRequest('/api/auth/payments/'),
  login: (credentials) => apiRequest('/api/auth/login/', 'POST', credentials),
  logout: () => apiRequest('/api/auth/logout/', 'POST', {}),
  phoneLogin: (payload) => apiRequest('/api/auth/phone-login/', 'POST', payload),
  verifyAdmin2fa: (challenge_id, code) =>
    apiRequest('/api/auth/admin-2fa/verify/', 'POST', { challenge_id, code }),
  resendAdmin2fa: (challenge_id) =>
    apiRequest('/api/auth/admin-2fa/resend/', 'POST', { challenge_id }),
  forgotPassword: (identifier, portal_role = '') =>
    apiRequest('/api/auth/forgot-password/', 'POST', { identifier, portal_role }),
  resetPassword: (payload) => apiRequest('/api/auth/reset-password/', 'POST', payload),
  resetPasswordPhone: (payload) => apiRequest('/api/auth/reset-password-phone/', 'POST', payload),
  register: (payload) => apiRequest('/api/auth/register/', 'POST', payload),
  getWallet: () => apiRequest('/api/auth/wallet/'),
  generateWalletQr: (amount, payment_app = 'Google Pay') =>
    apiRequest('/api/auth/wallet/qr/', 'POST', { amount, payment_app }),
  topupWallet: (payload, description = 'Wallet Top-up') =>
    apiRequest(
      '/api/auth/wallet/',
      'POST',
      typeof payload === 'object' ? payload : { amount: payload, description }
    ),
  sendIrctcOtp: (irctc_user_id) => apiRequest('/api/auth/irctc/send-otp/', 'POST', { irctc_user_id }),
  verifyIrctcOtp: (payload) => apiRequest('/api/auth/irctc/verify-otp/', 'POST', payload),
  getMasterPassengers: () => apiRequest('/api/auth/master-passengers/'),
  saveMasterPassengers: (passengers) => apiRequest('/api/auth/master-passengers/', 'POST', { passengers }),
};

// Buses & Trips (RedBus-style)
export const tripsApi = {
  search: (params = {}) => {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));
    const query = new URLSearchParams(clean).toString();
    return apiRequest(`/api/trips/search/${query ? `?${query}` : ''}`);
  },
  getLocations: (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return apiRequest(`/api/trips/locations/${query ? `?${query}` : ''}`);
  },
  geocode: (lat, lng) => apiRequest(`/api/trips/geocode/?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`),
  forwardGeocode: (q) => apiRequest(`/api/trips/geocode/?q=${encodeURIComponent(q)}`),
  autoLocate: () => apiRequest('/api/trips/geocode/?auto=1'),
  getDetail: (tripId) => apiRequest(`/api/trips/${enc(tripId)}/`),
  holdSeats: (tripId, seatIds, sessionId) =>
    apiRequest(`/api/trips/${enc(tripId)}/hold/`, 'POST', { seat_ids: seatIds, session_id: sessionId }),
  releaseSeats: (tripId, seatIds, sessionId) =>
    apiRequest(`/api/trips/${enc(tripId)}/release/`, 'POST', { seat_ids: seatIds, session_id: sessionId }),
};

// Bus Bookings
export const bookingsApi = {
  create: (data) => apiRequest('/api/bookings/create/', 'POST', data),
  list: (status) => {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return apiRequest(`/api/bookings/${query}`);
  },
  getDetail: (reference) => apiRequest(`/api/bookings/${enc(reference)}/`),
  cancel: (reference, reason) => apiRequest(`/api/bookings/${enc(reference)}/cancel/`, 'POST', { reason }),
  reschedule: (reference, newTripId) =>
    apiRequest(`/api/bookings/${enc(reference)}/reschedule/`, 'POST', newTripId ? { new_trip_id: newTripId } : {}),
};

// Payments & Automated UTR Cross-Verification
export const paymentsApi = {
  getGatewayStatus: () => apiRequest('/api/payments/gateway-status/'),
  createOrder: (data) => apiRequest('/api/payments/create-order/', 'POST', data),
  verifyGateway: (data) => apiRequest('/api/payments/verify-gateway/', 'POST', data),
  verify: (data) => apiRequest('/api/payments/verify/', 'POST', data),
  crossVerifyUtr: (data) => apiRequest('/api/payments/cross-verify-utr/', 'POST', data),
  list: () => apiRequest('/api/payments/'),
};

// Tickets & Boarding
export const ticketsApi = {
  getDetail: (ticketNumber) => apiRequest(`/api/tickets/${enc(ticketNumber)}/`),
  getByToken: (qrToken) => apiRequest(`/api/tickets/token/${enc(qrToken)}/`),
  validate: (payload) => apiRequest('/api/tickets/validate/', 'POST', payload),
};

// Rides & Multi-Mode Travel (Ola / Uber / Rapido)
export const ridesApi = {
  estimate: (data) => apiRequest('/api/rides/estimate/', 'POST', data),
  getPromos: () => apiRequest('/api/rides/promos/'),
  validatePromo: (code, fare, travel_mode) =>
    apiRequest('/api/rides/promo/validate/', 'POST', { code, fare, travel_mode }),
  request: (data) => apiRequest('/api/rides/request/', 'POST', data),
  getDetail: (rideRef) => apiRequest(`/api/rides/${enc(rideRef)}/`),
  trackShared: (shareToken) => apiRequest(`/api/rides/track/${enc(shareToken)}/`),
  list: () => apiRequest('/api/rides/'),
  cancel: (rideRef, reason) => apiRequest(`/api/rides/${enc(rideRef)}/cancel/`, 'POST', { reason }),
  triggerSos: (rideRef, notes) => apiRequest(`/api/rides/${enc(rideRef)}/sos/`, 'POST', { notes }),
  rate: (rideRef, rating, feedback) => apiRequest(`/api/rides/${enc(rideRef)}/rate/`, 'POST', { rating, feedback }),
};

// Indian Rail & PNR (IRCTC-style)
export const railApi = {
  searchStations: (q = '') => apiRequest(`/api/rail/stations/?q=${encodeURIComponent(q)}`),
  getLiveStationBoard: (stationCode) => apiRequest(`/api/rail/stations/${enc(stationCode)}/live-board/`),
  autocompleteTrains: (q = '') => apiRequest(`/api/rail/trains/autocomplete/?q=${encodeURIComponent(q)}`),
  searchTrains: (params = {}) => {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));
    const query = new URLSearchParams(clean).toString();
    return apiRequest(`/api/rail/trains/search/${query ? `?${query}` : ''}`);
  },
  getSchedule: (trainNumber, params = {}) => {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v != null));
    const query = new URLSearchParams(clean).toString();
    return apiRequest(`/api/rail/trains/${enc(trainNumber)}/schedule/${query ? `?${query}` : ''}`);
  },
  getAvailability: (trainNumber, params = {}) => {
    const query = new URLSearchParams(params).toString();
    return apiRequest(`/api/rail/trains/${enc(trainNumber)}/availability/${query ? `?${query}` : ''}`);
  },
  getCoachChart: (trainNumber, params = {}) => {
    const query = new URLSearchParams(params).toString();
    return apiRequest(`/api/rail/trains/${enc(trainNumber)}/coach-chart/${query ? `?${query}` : ''}`);
  },
  getLiveStatus: (trainNumber) => apiRequest(`/api/rail/trains/${enc(trainNumber)}/live-status/`),
  getRefundCalculator: (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return apiRequest(`/api/rail/refund-calculator/${query ? `?${query}` : ''}`);
  },
  book: (payload) => apiRequest('/api/rail/book/', 'POST', payload),
  getPnrStatus: (pnr) => apiRequest(`/api/rail/pnr/${enc(pnr)}/`),
  listBookings: () => apiRequest('/api/rail/bookings/'),
  changeBoardingPoint: (pnr, boardingStationCode) =>
    apiRequest(`/api/rail/${enc(pnr)}/boarding-point/`, 'POST', { boarding_station_code: boardingStationCode }),
  optVikalp: (pnr, vikalpTrains = []) =>
    apiRequest(`/api/rail/${enc(pnr)}/vikalp/`, 'POST', { vikalp_trains: vikalpTrains }),
  partialCancel: (pnr, passengerIds = []) =>
    apiRequest(`/api/rail/${enc(pnr)}/partial-cancel/`, 'POST', { passenger_ids: passengerIds }),
  cancel: (pnr) => apiRequest(`/api/rail/${enc(pnr)}/cancel/`, 'POST', {}),
  fileTdr: (pnr, reason) => apiRequest(`/api/rail/${enc(pnr)}/tdr/`, 'POST', { reason }),
  getCatering: () => apiRequest('/api/rail/catering/'),
  orderCatering: (payload) => apiRequest('/api/rail/catering/', 'POST', payload),
  getRetiringRooms: () => apiRequest('/api/rail/retiring-room/'),
  bookRetiringRoom: (payload) => apiRequest('/api/rail/retiring-room/', 'POST', payload),
  getRailMadad: () => apiRequest('/api/rail/rail-madad/'),
  submitRailMadad: (payload) => apiRequest('/api/rail/rail-madad/', 'POST', payload),
};

// Driver Portal
export const driverApi = {
  toggleAvailability: (isAvailable) =>
    apiRequest('/api/driver/availability/', 'POST', { is_available: isAvailable }),
  getOffers: () => apiRequest('/api/driver/offers/'),
  acceptRide: (rideRef) => apiRequest(`/api/driver/${enc(rideRef)}/accept/`, 'POST', {}),
  updateStage: (rideRef, stage, otp = '') =>
    apiRequest(`/api/driver/${enc(rideRef)}/stage/`, 'POST', { stage, ...(otp ? { otp } : {}) }),
  updateLocation: (rideRef, lat, lng) =>
    apiRequest('/api/driver/location/', 'POST', { ride_reference: rideRef, latitude: lat, longitude: lng }),
};

// Admin & Operations (Protected Routes)
export const adminApi = {
  getStats: () => apiRequest('/api/admin/stats/'),
  getCases: () => apiRequest('/api/admin/cases/'),
  resolveCase: (caseNumber, notes) =>
    apiRequest(`/api/admin/cases/${enc(caseNumber)}/resolve/`, 'POST', { resolution_notes: notes }),
  getAuditLogs: () => apiRequest('/api/admin/audit-logs/'),
  getRides: () => apiRequest('/api/admin/rides/'),
  getRailBookings: () => apiRequest('/api/admin/rail/'),
  getDrivers: () => apiRequest('/api/admin/drivers/'),
  getUsers: () => apiRequest('/api/admin/users/'),
  updateUser: (userId, payload) => apiRequest(`/api/admin/users/${enc(userId)}/`, 'PATCH', payload),
  getUserBookings: (userId) => apiRequest(`/api/admin/users/${enc(userId)}/bookings/`),
  updateBookingStatus: (kind, ref, statusVal) =>
    apiRequest(`/api/admin/bookings/${enc(kind)}/${enc(ref)}/status/`, 'POST', { status: statusVal }),
  getRefunds: () => apiRequest('/api/admin/refunds/'),
  processRefund: (paymentId, payload) =>
    apiRequest(`/api/admin/payments/${enc(paymentId)}/refund/`, 'POST', payload),
  getRailInventory: (q = '') =>
    apiRequest(`/api/admin/rail/inventory/${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  getBusInventory: () => apiRequest('/api/admin/bus/inventory/'),
  getNotifications: () => apiRequest('/api/admin/notifications/'),
  getTransactions: () => apiRequest('/api/admin/transactions/'),
  getUpiSettlements: () => apiRequest('/api/admin/upi-settlements/'),
  recordUpiSettlement: (payload) => apiRequest('/api/admin/upi-settlements/', 'POST', payload),
};
