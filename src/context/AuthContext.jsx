import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { DEMO_MODE } from '../lib/config';
import { DEMO_SESSION_KEY, DEMO_ACCOUNTS } from '../lib/demoData';
import {
  DEMO_AUTH_EVENT,
  demoConfirmPending,
  demoGetSession,
  demoIssueCode,
  demoPeekCode,
  demoRequestPasswordReset,
  demoResendConfirmation,
  demoResetPassword,
  demoSignIn,
  demoSignOut,
  demoSignUp,
  demoUpdateProfile,
  demoVerifyCode,
} from '../lib/demoBackend';
import {
  SUPABASE_CONFIGURED,
  authRedirectUrl,
  consumeAuthRedirect,
  supabase,
} from '../lib/supabase';
import { EMAIL_OTP_LENGTH, authErrorMessage, otpErrorMessage } from '../lib/auth';

const AuthContext = createContext(null);

function roleFromMetadata(user) {
  return user?.app_metadata?.role || user?.user_metadata?.role || null;
}

function mapSupabaseSession(session, profile) {
  if (!session) return null;
  return {
    ...session,
    demo: false,
    profile: profile || null,
    user: {
      ...session.user,
      // The profiles row (trigger-created, admin-assigned) is the source of
      // truth. Never default to a privileged role.
      role: profile?.role || roleFromMetadata(session.user) || 'user',
      fullName:
        profile?.full_name ||
        session.user?.user_metadata?.full_name ||
        session.user?.user_metadata?.name ||
        '',
      phone: profile?.phone || session.user?.user_metadata?.phone || null,
    },
  };
}

function mapDemoSession(session) {
  if (!session) return null;
  return {
    ...session,
    profile: {
      user_id: session.user?.id,
      role: session.user?.app_metadata?.role || session.user?.user_metadata?.role || 'user',
      full_name: session.user?.user_metadata?.full_name || '',
      phone: session.user?.user_metadata?.phone || null,
    },
    user: {
      ...session.user,
      role: session.user?.app_metadata?.role || session.user?.user_metadata?.role || 'user',
      fullName: session.user?.user_metadata?.full_name || '',
      phone: session.user?.user_metadata?.phone || null,
    },
  };
}

function requireSupabase() {
  if (!SUPABASE_CONFIGURED || !supabase) {
    throw new Error(
      "Email sign-in isn't set up yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then reload.",
    );
  }
  return supabase;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() =>
    DEMO_MODE ? mapDemoSession(demoGetSession()) : null,
  );
  const [initializing, setInitializing] = useState(!DEMO_MODE);
  const [isRecovery, setIsRecovery] = useState(false);
  const profileRequestRef = useRef(0);

  const fetchProfile = useCallback(async (userId) => {
    if (!supabase || !userId) return null;
    try {
      const { data } = await supabase
        .from('profiles')
        .select('user_id, role, full_name, phone, hospital_id')
        .eq('user_id', userId)
        .maybeSingle();
      return data || null;
    } catch {
      return null;
    }
  }, []);

  const applySupabaseSession = useCallback(
    async (nextSession) => {
      const requestId = ++profileRequestRef.current;
      if (!nextSession) {
        setSession(null);
        setInitializing(false);
        return;
      }
      const profile = await fetchProfile(nextSession.user?.id);
      if (profileRequestRef.current !== requestId) return; // superseded
      setSession(mapSupabaseSession(nextSession, profile));
      setInitializing(false);
    },
    [fetchProfile],
  );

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
        if (active) applySupabaseSession(data.session);
      })
      .catch(() => {
        if (active) setInitializing(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') setIsRecovery(true);
      if (event === 'SIGNED_OUT') setIsRecovery(false);
      applySupabaseSession(nextSession);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [applySupabaseSession]);

  const signUp = useCallback(async ({ fullName, email, password }) => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(fullName || '').trim();
    if (DEMO_MODE) return demoSignUp({ fullName: cleanName, email: cleanEmail, password });

    const client = requireSupabase();
    let result;
    try {
      result = await client.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: { full_name: cleanName },
          emailRedirectTo: authRedirectUrl('/auth/callback'),
        },
      });
    } catch (error) {
      throw new Error(authErrorMessage(error, 'Sign-up failed. Please try again.'));
    }
    if (result.error) throw new Error(authErrorMessage(result.error, 'Sign-up failed. Please try again.'));
    // With email confirmation on, session is null and the user must confirm first.
    if (result.data.session) {
      await applySupabaseSession(result.data.session);
      return { needsConfirmation: false };
    }
    return { needsConfirmation: true };
  }, [applySupabaseSession]);

  const resendConfirmation = useCallback(async (email) => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (DEMO_MODE) return demoResendConfirmation(cleanEmail);
    const client = requireSupabase();
    const { error } = await client.auth.resend({
      type: 'signup',
      email: cleanEmail,
      options: { emailRedirectTo: authRedirectUrl('/auth/callback') },
    });
    if (error) throw new Error(authErrorMessage(error, "We couldn't resend the email. Please try again."));
    return true;
  }, []);

  /**
   * Send a 6-digit email code for code-based sign-in. shouldCreateUser: false
   * means unknown emails receive no code; the caller always shows the same
   * generic message so existence is never revealed.
   */
  const sendEmailCode = useCallback(async (email) => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (DEMO_MODE) return { demoCode: demoIssueCode(cleanEmail) };
    const client = requireSupabase();
    try {
      await client.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: authRedirectUrl('/auth/callback'),
        },
      });
    } catch {
      // Ignore upstream errors so this endpoint cannot enumerate accounts.
    }
    return true;
  }, []);

  /**
   * Verify an email code for login ('email'), sign-up confirmation ('email')
   * or password recovery ('recovery'). Same plain error in every failure case.
   */
  const verifyEmailCode = useCallback(async (email, code, type = 'email') => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').replace(/\D/g, '');
    if (cleanCode.length !== EMAIL_OTP_LENGTH) {
      throw new Error(`Enter the ${EMAIL_OTP_LENGTH}-digit code from your email.`);
    }
    if (DEMO_MODE) {
      const next = demoVerifyCode(cleanEmail, cleanCode, type);
      if (type === 'recovery') return { recovery: true };
      const mapped = mapDemoSession(next);
      setSession(mapped);
      return mapped;
    }
    const client = requireSupabase();
    let result;
    try {
      result = await client.auth.verifyOtp({
        email: cleanEmail,
        token: cleanCode,
        type,
      });
    } catch (error) {
      throw new Error(otpErrorMessage(error));
    }
    if (result.error) throw new Error(otpErrorMessage(result.error));
    if (type === 'recovery') {
      setIsRecovery(true);
      await applySupabaseSession(result.data.session);
      return { recovery: true };
    }
    const profile = await fetchProfile(result.data.session?.user?.id);
    const mapped = mapSupabaseSession(result.data.session, profile);
    setIsRecovery(false);
    setSession(mapped);
    return mapped;
  }, [applySupabaseSession, fetchProfile]);

  /** Sample mode only: simulate clicking the confirmation link. */
  const confirmPendingDemo = useCallback(async (email) => {
    if (!DEMO_MODE) return null;
    const next = demoConfirmPending(email);
    const mapped = mapDemoSession(next);
    setSession(mapped);
    return mapped;
  }, []);

  const signIn = useCallback(async (email, password) => {
    if (DEMO_MODE) {
      const mapped = mapDemoSession(demoSignIn(email, password));
      setSession(mapped);
      return mapped;
    }
    const client = requireSupabase();
    let result;
    try {
      result = await client.auth.signInWithPassword({
        email: String(email || '').trim().toLowerCase(),
        password,
      });
    } catch (error) {
      throw new Error(authErrorMessage(error));
    }
    if (result.error) throw new Error(authErrorMessage(result.error));
    // Load profile (role) before callers navigate.
    const profile = await fetchProfile(result.data.session?.user?.id);
    const mapped = mapSupabaseSession(result.data.session, profile);
    setSession(mapped);
    return mapped;
  }, [fetchProfile]);

  const signOut = useCallback(async () => {
    setIsRecovery(false);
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

  /**
   * Always resolves the same way so the forgot-password page cannot reveal
   * whether an email is registered.
   */
  const requestPasswordReset = useCallback(async (email) => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (DEMO_MODE) return demoRequestPasswordReset(cleanEmail);
    const client = requireSupabase();
    try {
      await client.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: authRedirectUrl('/auth/callback?next=/reset-password'),
      });
    } catch {
      // Generic handling below: never leak existence or upstream errors here.
    }
    return true;
  }, []);

  const resetPassword = useCallback(async (newPassword) => {
    if (DEMO_MODE) {
      let email = '';
      try {
        email = window.sessionStorage.getItem('soteriaer_demo_reset_email') || '';
      } catch {
        email = '';
      }
      // Fall back to the most recently requested reset email.
      if (!email) {
        try {
          const parsed = JSON.parse(localStorage.getItem('soteriaer_demo_reset_v1') || '{}');
          email = Object.entries(parsed).find(([, v]) => v?.requested)?.[0] || '';
        } catch {
          email = '';
        }
      }
      if (!email) throw new Error('This reset link is invalid or has expired. Request a new one.');
      return demoResetPassword(email, newPassword);
    }
    const client = requireSupabase();
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) throw new Error(authErrorMessage(error, 'Your password could not be changed. Please try again.'));
    setIsRecovery(false);
    return true;
  }, []);

  const updateProfile = useCallback(async ({ fullName, phone }) => {
    const cleanName = String(fullName || '').trim();
    const cleanPhone = phone ? String(phone).trim() : null;
    if (DEMO_MODE) {
      const mapped = mapDemoSession(demoUpdateProfile({ fullName: cleanName, phone: cleanPhone }));
      setSession(mapped);
      return mapped.profile;
    }
    const client = requireSupabase();
    const userId = session?.user?.id;
    if (!userId) throw new Error('Your session has expired. Please sign in again.');
    // RLS + column grants allow only full_name/phone on the caller's own row.
    const { data, error } = await client
      .from('profiles')
      .update({ full_name: cleanName || null, phone: cleanPhone })
      .eq('user_id', userId)
      .select('user_id, role, full_name, phone, hospital_id')
      .maybeSingle();
    if (error) throw new Error(authErrorMessage(error, "Your profile couldn't be saved. Please try again."));
    if (data) setSession((prev) => (prev ? mapSupabaseSession(prev, data) : prev));
    return data;
  }, [session]);

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      profile: session?.profile ?? null,
      token: session?.access_token ?? null,
      role: session?.user?.role ?? null,
      isAuthenticated: Boolean(session),
      isRecovery,
      initializing,
      demoMode: DEMO_MODE,
      demoAccounts: DEMO_MODE ? DEMO_ACCOUNTS : [],
      signUp,
      resendConfirmation,
      confirmPendingDemo,
      sendEmailCode,
      verifyEmailCode,
      peekDemoCode: (email) => (DEMO_MODE ? demoPeekCode(email) : null),
      signIn,
      signOut,
      requestPasswordReset,
      resetPassword,
      updateProfile,
      consumeAuthRedirect: () => consumeAuthRedirect(),
    }),
    [session, initializing, isRecovery, signUp, resendConfirmation, confirmPendingDemo, sendEmailCode, verifyEmailCode, signIn, signOut, requestPasswordReset, resetPassword, updateProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.');
  return context;
}
