/**
 * AUTO-GENERATED — DO NOT EDIT.
 * This is the shared API contract for this app, regenerated from the plan on
 * every build. Both the frontend (@/contract) and the backend (./contract)
 * import these types so the request/response shapes can never drift.
 */


export interface User {
  /** Unique user identifier. */
  id: string;
  /** User's email address — used for OTP auth. */
  email: string;
  /** ISO timestamp of account creation. */
  createdAt: string;
}

export interface OtpCode {
  /** Unique record identifier. */
  id: string;
  /** Email the code was issued to. */
  email: string;
  /** The 6-digit one-time code. */
  code: string;
  /** ISO timestamp when the code expires (10 min window). */
  expiresAt: string;
  /** ISO timestamp when the code was created. */
  createdAt: string;
}

export interface Favorite {
  /** Unique favorite record identifier. */
  id: string;
  /** The owning user's id. */
  userId: string;
  /** YouTube video ID. */
  videoId: string;
  /** Video title at time of save. */
  title: string;
  /** Thumbnail URL. */
  thumbnail: string;
  /** Channel name. */
  channelTitle: string;
  /** View count string at time of save. */
  viewCount: string;
  /** Like count string at time of save. */
  likeCount: string;
  /** ISO publish date of the video. */
  publishedAt: string;
  /** The original search query that surfaced this video. */
  query: string;
  /** ISO timestamp when the user saved this. */
  savedAt: string;
}

export interface SearchResult {
  /** Unique cache record identifier. */
  id: string;
  /** Normalized search query. */
  query: string;
  /** JSON-serialized array of video result objects. */
  results: string;
  /** ISO timestamp when this result was cached. */
  cachedAt: string;
}

export interface ApiContract {
  "auth-request-code": { method: "POST"; path: "/api/auth/request-code"; request: { email: string }; response: { ok: boolean } };
  "auth-verify-code": { method: "POST"; path: "/api/auth/verify-code"; request: { email: string; code: string }; response: { token: string; user: User } };
  "auth-me": { method: "GET"; path: "/api/auth/me"; request: void; response: User };
  "search-videos": { method: "GET"; path: "/api/search"; request: void; response: { videoId: string; title: string; thumbnail: string; channelTitle: string; viewCount: string; likeCount: string; publishedAt: string }[] };
  "list-favorites": { method: "GET"; path: "/api/favorites"; request: void; response: Favorite[] };
  "create-favorite": { method: "POST"; path: "/api/favorites"; request: Omit<Favorite, 'id' | 'userId' | 'savedAt'>; response: Favorite };
  "delete-favorite": { method: "DELETE"; path: "/api/favorites/:id"; request: void; response: void };
}

export const API_ROUTES = {
  "auth-request-code": { method: "POST", path: "/api/auth/request-code" },
  "auth-verify-code": { method: "POST", path: "/api/auth/verify-code" },
  "auth-me": { method: "GET", path: "/api/auth/me" },
  "search-videos": { method: "GET", path: "/api/search" },
  "list-favorites": { method: "GET", path: "/api/favorites" },
  "create-favorite": { method: "POST", path: "/api/favorites" },
  "delete-favorite": { method: "DELETE", path: "/api/favorites/:id" },
} as const;
