const KEY = "perplore_admin_token";
let adminToken = "";

export function getAdminToken(): string {
  if (adminToken) return adminToken;
  try {
    adminToken = sessionStorage.getItem(KEY) || "";
  } catch {}
  return adminToken;
}

export function setAdminToken(token: string) {
  adminToken = token;
  try {
    if (token) sessionStorage.setItem(KEY, token);
    else sessionStorage.removeItem(KEY);
  } catch {}
}

export function adminFetch(url: string, init: RequestInit = {}) {
  const token = getAdminToken();
  if (!token) return Promise.reject(new Error("Read-only demo: admin access is required."));
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(url, { ...init, headers });
}
