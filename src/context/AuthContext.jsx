import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { DEMO_MODE } from '../lib/config';
import { DEMO_SESSION_KEY, DEMO_ACCOUNTS } from '../lib/demoData';
import {
  DEMO_AUTH_EVENT,
  demoGetSession,
  demoSignIn,
  demoSignOut,
} from '../lib/demoBackend';
import { SUPABASE_CONFIGURED, supabase } from '../lib/supabase';

const AuthContext = createContext(null);

function mapSupabaseSession(session) {
  if (!session) return null;
  return {
    ...session,
    demo: false,
    user: {
      ...session.user,
      role:
        session.user?.app_metadata?.role ||
        session.user?.user_metadata?.role ||
        'staff',
    },
  };
}

function mapDemoSession(session) {
  if (!session) return null;
  return {
    ...session,
    user: { ...session.user, role: session.user?.user_metadata?.role || 'staff' },
  };
}

function authErrorMessage(error) {
  const message = String(error?.message || '');
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'Email or password is incorrect.';
  if (lower.includes('email not confirmed')) {
    return 'This email has not been confirmed yet. Ask your admin to confirm it.';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return 'Too many sign-in attempts. Wait a minute and try again.';
  }
  if (lower.includes('failed to fetch') || lower.includes('network')) {
    return "Can't reach the sign-in service. Check your connection and try again.";
  }
  return message || 'Sign in failed. Please try again.';
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() =>
    DEMO_MODE ? mapDemoSession(demoGetSession()) : null,
  );
  const [initializing, setInitializing] = useState(!DEMO_MODE);

  useEffect(() => {
    if (DEMO_MODE) {
      const sync = () => setSession(mapDemoSession(demoGetSession()));
      const onStorage = (event) => {
        if (event.key === DEMO_SESSION_KEY) sync();
      };
      window.addEventListener(DEMO_AUTH_EVENT, sync);
      window.addEventListener('storage', onStorage);
      return () => {
        window.removeEventListener(DEMO_AUTH_EVENT, sync);
        window.removeEventListener('storage', onStorage);
      };
    }

    if (!supabase) {
      setInitializing(false);
      return undefined;
    }

    let active = true;
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(mapSupabaseSession(data.session));
        setInitializing(false);
      })
      .catch(() => {
        if (active) setInitializing(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(mapSupabaseSession(nextSession));
      setInitializing(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email, password) => {
    if (DEMO_MODE) {
      const nextSession = demoSignIn(email, password);
      const mapped = mapDemoSession(nextSession);
      setSession(mapped);
      return mapped;
    }

    if (!SUPABASE_CONFIGURED || !supabase) {
      throw new Error(
        "Staff login isn't configured yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then reload.",
      );
    }

    let result;
    try {
      result = await supabase.auth.signInWithPassword({ email, password });
    } catch (error) {
      throw new Error(authErrorMessage(error));
    }
    if (result.error) throw new Error(authErrorMessage(result.error));

    const nextSession = mapSupabaseSession(result.data.session);
    setSession(nextSession);
    return nextSession;
  }, []);

  const signOut = useCallback(async () => {
    if (DEMO_MODE) {
      demoSignOut();
      setSession(null);
      return;
    }
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } finally {
        setSession(null);
      }
    } else {
      setSession(null);
    }
  }, []);

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      token: session?.access_token ?? null,
      role: session?.user?.role ?? null,
      isAuthenticated: Boolean(session),
      initializing,
      demoMode: DEMO_MODE,
      demoAccounts: DEMO_MODE ? DEMO_ACCOUNTS : [],
      signIn,
      signOut,
    }),
    [session, initializing, signIn, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.');
  return context;
}
