'use client';

import { createContext, useContext, useState, useEffect, ReactNode } from 'react';

interface AuthContextType {
  isAuthenticated: boolean;
  /** Signed token from /api/login, sent as a Bearer token to server routes. */
  token: string | null;
  /** Returns true on success, false on bad password, throws on network/server error. */
  login: (password: string) => Promise<boolean>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

// Session duration in milliseconds (24 hours)
const SESSION_DURATION = 24 * 60 * 60 * 1000;
const SESSION_KEY = 'pharmacy_session';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    // Check if user has valid session
    const session = localStorage.getItem(SESSION_KEY);
    if (session) {
      try {
        const { expiry, token: storedToken } = JSON.parse(session);
        // A session without a token predates the /api/db gateway: the
        // database would refuse it, so ask for the password again.
        if (typeof expiry === 'number' && Date.now() < expiry && typeof storedToken === 'string') {
          setIsAuthenticated(true);
          setToken(storedToken);
        } else {
          localStorage.removeItem(SESSION_KEY);
        }
      } catch {
        localStorage.removeItem(SESSION_KEY);
      }
    }
    setIsLoading(false);
  }, []);

  /**
   * Calls the server route /api/login. The actual password lives in the
   * APP_PASSWORD env var on the server — it is NOT shipped in the JS
   * bundle.
   */
  const login = async (password: string): Promise<boolean> => {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (res.status === 401) return false;
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json?.error || 'Login failed');
    }
    const json = await res.json().catch(() => ({}));
    const newToken: string | null = typeof json?.token === 'string' ? json.token : null;
    const session = { expiry: Date.now() + SESSION_DURATION, token: newToken };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    setToken(newToken);
    setIsAuthenticated(true);
    return true;
  };

  const logout = () => {
    localStorage.removeItem(SESSION_KEY);
    setToken(null);
    setIsAuthenticated(false);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-emerald-50 via-white to-teal-50">
        <div className="spinner"></div>
      </div>
    );
  }

  return (
    <AuthContext.Provider value={{ isAuthenticated, token, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return context;
}
