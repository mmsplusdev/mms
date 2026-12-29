import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { UserProfile, WalletSummary } from '../types/mms.ts';
import { api, type PublicSettings, type ResolvedReferralInfo, type SessionPayload } from './api.ts';

type AuthMode = 'login' | 'register';
type SignupRole = 'reader' | 'publisher' | 'creator';
export type CreatorRole = 'creator' | 'publisher';
/** Why the sign-in modal opened: 'create' means the visitor asked to start creating. */
type AuthIntent = 'read' | 'create';

interface SessionContextValue {
  user: UserProfile | null;
  wallet: WalletSummary | null;
  settings: PublicSettings | null;
  /** True until the first /auth/me answer arrives. */
  loading: boolean;
  pendingInvite: ResolvedReferralInfo | null;
  applySession: (payload: SessionPayload) => void;
  setWallet: (wallet: WalletSummary) => void;
  setUser: (user: UserProfile) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  // Modals shared by every page.
  auth: { open: boolean; mode: AuthMode; role: SignupRole; intent: AuthIntent };
  openAuth: (mode?: AuthMode, role?: SignupRole) => void;
  closeAuth: () => void;
  /**
   * Every "Start creating" button calls this. Visitors get the sign-up form set to
   * creator, readers are offered a one-step switch, and creators go to their studio.
   */
  startCreating: (role?: CreatorRole) => void;
  /** The role the switch dialog is offering, or null when it is closed. */
  switchTo: CreatorRole | null;
  openSwitch: (role?: CreatorRole) => void;
  closeSwitch: () => void;
  buyCreditsOpen: boolean;
  openBuyCredits: () => void;
  closeBuyCredits: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [user, setUserState] = useState<UserProfile | null>(null);
  const [wallet, setWalletState] = useState<WalletSummary | null>(null);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingInvite, setPendingInvite] = useState<ResolvedReferralInfo | null>(null);
  const [auth, setAuth] = useState<{ open: boolean; mode: AuthMode; role: SignupRole; intent: AuthIntent }>({
    open: false,
    mode: 'login',
    role: 'reader',
    intent: 'read',
  });
  const [buyCreditsOpen, setBuyCreditsOpen] = useState(false);
  const [switchTo, setSwitchTo] = useState<CreatorRole | null>(null);
  const navigate = useNavigate();

  const applySession = useCallback((payload: SessionPayload) => {
    setUserState(payload.user);
    setWalletState(payload.wallet);
    if (payload.user) setPendingInvite(null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      applySession(await api.me());
    } catch {
      applySession({ user: null, wallet: null });
    }
  }, [applySession]);

  useEffect(() => {
    Promise.all([refresh(), api.publicSettings().then(setSettings).catch(() => undefined)]).finally(() => setLoading(false));
  }, [refresh]);

  // ?ref=CODE on any page: remember the invite for sign-up.
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('ref')?.trim();
    if (!code) return;
    window.sessionStorage.setItem('mms_ref', code);
    api.resolveReferral(code).then(setPendingInvite).catch(() => undefined);
  }, []);

  const signOut = useCallback(async () => {
    await api.logout().catch(() => undefined);
    applySession({ user: null, wallet: null });
  }, [applySession]);

  const value = useMemo<SessionContextValue>(
    () => ({
      user,
      wallet,
      settings,
      loading,
      pendingInvite,
      applySession,
      setWallet: setWalletState,
      setUser: setUserState,
      refresh,
      signOut,
      auth,
      openAuth: (mode = 'login', role = 'reader') => setAuth({ open: true, mode, role, intent: role === 'reader' ? 'read' : 'create' }),
      closeAuth: () => setAuth((a) => ({ ...a, open: false })),
      startCreating: (role = 'creator') => {
        if (!user) setAuth({ open: true, mode: 'register', role, intent: 'create' });
        else if (isPublisherRole(user.role)) navigate('/studio');
        else setSwitchTo(role);
      },
      switchTo,
      openSwitch: (role = 'creator') => setSwitchTo(role),
      closeSwitch: () => setSwitchTo(null),
      buyCreditsOpen,
      openBuyCredits: () => (user ? setBuyCreditsOpen(true) : setAuth({ open: true, mode: 'login', role: 'reader', intent: 'read' })),
      closeBuyCredits: () => setBuyCreditsOpen(false),
    }),
    [user, wallet, settings, loading, pendingInvite, applySession, refresh, signOut, auth, buyCreditsOpen, switchTo, navigate]
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}

export const isPublisherRole = (role: string | undefined) => role === 'creator' || role === 'publisher' || role === 'admin';
