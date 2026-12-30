import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  SUPABASE_CONFIGURED,
  authRedirectUrl,
  consumeAuthRedirect,
  supabase,
} from '../lib/supabase';
import { EMAIL_OTP_LENGTH, authErrorMessage, otpErrorMessage } from '../lib/auth';
import { recordConsent } from '../lib/platformApi';

const AuthContext = createContext(null);

function roleFromMetadata(user) {
  return user?.app_metadata?.role || user?.user_metadata?.role || null;
}

function mapSupabaseSession(session, profile) {
  if (!session) return null;
  return {
    ...session,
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
      isDemo: Boolean(session?.profile?.is_demo || session?.user?.isDemo),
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
  const [session, setSession] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [isRecovery, setIsRecovery] = useState(false);
  const profileRequestRef = useRef(0);

  const fetchProfile = useCallback(async (userId) => {
    if (!supabase || !userId) return null;
    try {
      const { data } = await supabase
        .from('profiles')
        .select('*')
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

  const signUp = useCallback(async ({ fullName, email, password, accountType = 'patient', inviteToken = '', consentVersion = '2026-12-29' }) => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanName = String(fullName || '').trim();
    const client = requireSupabase();
    let result;
    try {
      result = await client.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          data: {
            full_name: cleanName,
            account_type: accountType || 'patient',
            invite_token: inviteToken || '',
            consent_version: consentVersion || '2026-12-29',
          },
          emailRedirectTo: authRedirectUrl('/auth/callback'),
        },
      });
    } catch (error) {
      throw new Error(authErrorMessage(error, 'Sign-up failed. Please try again.'));
    }
    if (result.error) throw new Error(authErrorMessage(result.error, 'Sign-up failed. Please try again.'));
    // With email confirmation on, session is null and the user must confirm first.
    if (result.data.session) {
      const createdProfile = await fetchProfile(result.data.session.user?.id);
      await applySupabaseSession(result.data.session);
      try {
        await recordConsent(result.data.session.access_token, consentVersion || '2026-12-29');
      } catch {
        // Consent metadata is also stored on the auth user by the sign-up trigger.
      }
      return {
        needsConfirmation: false,
        session: result.data.session,
        role: createdProfile?.role || accountType,
      };
    }
    return { needsConfirmation: true };
  }, [applySupabaseSession, fetchProfile]);

  const resendConfirmation = useCallback(async (email) => {
    const cleanEmail = String(email || '').trim().toLowerCase();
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
    const consentVersion = result.data.session?.user?.user_metadata?.consent_version;
    if (consentVersion) {
      try {
        await recordConsent(result.data.session.access_token, consentVersion);
      } catch {
        // Non-blocking: the sign-up trigger also stores consent metadata.
      }
    }
    setIsRecovery(false);
    setSession(mapped);
    return mapped;
  }, [applySupabaseSession, fetchProfile]);

  const signIn = useCallback(async (email, password) => {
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
    const client = requireSupabase();
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) throw new Error(authErrorMessage(error, 'Your password could not be changed. Please try again.'));
    setIsRecovery(false);
    return true;
  }, []);

  const updateProfile = useCallback(async ({ fullName, phone }) => {
    const cleanName = String(fullName || '').trim();
    const cleanPhone = phone ? String(phone).trim() : null;
    const client = requireSupabase();
    const userId = session?.user?.id;
    if (!userId) throw new Error('Your session has expired. Please sign in again.');
    // RLS + column grants allow only full_name/phone on the caller's own row.
    const { data, error } = await client
      .from('profiles')
      .update({ full_name: cleanName || null, phone: cleanPhone })
      .eq('user_id', userId)
      .select('*')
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
      isDemo: Boolean(session?.profile?.is_demo || session?.user?.isDemo),
      isAuthenticated: Boolean(session),
      isRecovery,
      initializing,
      signUp,
      resendConfirmation,
      sendEmailCode,
      verifyEmailCode,
      signIn,
      signOut,
      requestPasswordReset,
      resetPassword,
      updateProfile,
      consumeAuthRedirect: () => consumeAuthRedirect(),
    }),
    [session, initializing, isRecovery, signUp, resendConfirmation, sendEmailCode, verifyEmailCode, signIn, signOut, requestPasswordReset, resetPassword, updateProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.');
  return context;
}
