/**
 * AUTO-GENERATED — DO NOT EDIT.
 * This is the shared API contract for this app, regenerated from the plan on
 * every build. Both the frontend (@/contract) and the backend (./contract)
 * import these types so the request/response shapes can never drift.
 */


// ── feature: auth — Sign in & accounts ──

export interface User {
  email: string;
  createdAt?: string;
}

export interface ApiContract {
  "login": { method: "POST"; path: "/api/auth/login"; request: void; response: { success: boolean } };
  "verify": { method: "POST"; path: "/api/auth/verify"; request: void; response: { token: string, user: any } };
}

export const API_ROUTES = {
  "login": { method: "POST", path: "/api/auth/login" },
  "verify": { method: "POST", path: "/api/auth/verify" },
} as const;
