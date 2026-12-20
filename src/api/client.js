import axios from 'axios';

let inMemoryToken = null;
let unauthorizedHandler = null;

export function setAuthToken(token) {
  inMemoryToken = token || null;
}

export function getAuthToken() {
  return inMemoryToken;
}

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = handler;
}

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  if (inMemoryToken) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const reqUrl = String(error?.config?.url || '');
    const isAuthAttempt = reqUrl.includes('/auth/login') || reqUrl.includes('/auth/register');

    if (status === 401 && !isAuthAttempt && inMemoryToken && typeof unauthorizedHandler === 'function') {
      inMemoryToken = null;
      unauthorizedHandler('Your session has expired. Please sign in again.');
    }
    return Promise.reject(error);
  }
);

export function getApiErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  const apiErr = err?.response?.data?.error;
  if (apiErr?.details?.body) {
    const bodyErrors = apiErr.details.body;
    if (Array.isArray(bodyErrors) && bodyErrors.length > 0) {
      return bodyErrors[0];
    }
    if (typeof bodyErrors === 'object') {
      const firstKey = Object.keys(bodyErrors)[0];
      const firstVal = bodyErrors[firstKey];
      if (Array.isArray(firstVal) && firstVal[0]) {
        return firstVal[0];
      }
    }
  }
  if (apiErr?.message) return apiErr.message;
  if (err?.message === 'Network Error') return 'Unable to reach the HookRelay server.';
  return err?.message || fallback;
}
