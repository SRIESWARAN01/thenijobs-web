'use client';

import { createContext, useContext, useEffect, useState, useCallback, useMemo, type ReactNode } from 'react';
import {
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithPopup,
  signOut, GoogleAuthProvider, updateProfile, linkWithCredential, type User as FirebaseUser, type AuthCredential,
} from 'firebase/auth';
import { doc, getDocFromServer, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase/config';
import type { User, UserRole } from '@/lib/types';
import { safeApiFetch } from '@/lib/api/safeResponse';

type PublicRole = 'job_seeker' | 'business_owner';

export interface GoogleSignInResult {
  isNewUser: boolean;
  user: User | null;
  needRoleSelection?: boolean;
}

export interface AuthState {
  firebaseUser: FirebaseUser | null;
  user: User | null;
  loading: boolean;
  error: string | null;
}

export interface AuthActions {
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signInWithGoogle: (targetRole?: PublicRole) => Promise<GoogleSignInResult>;
  linkGoogleAccount: (email: string, password: string, pendingCredential?: AuthCredential | null) => Promise<void>;
  assignUserRole: (role: PublicRole) => Promise<User>;
  createAccount: (email: string, password: string, displayName: string, role: UserRole, phone?: string) => Promise<string>;
  refreshUserProfile: () => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

export interface AuthHelpers {
  isAdmin: boolean;
  isEmployer: boolean;
  isEmployee: boolean;
  isSeeker: boolean;
}

export type AuthContextValue = AuthState & AuthActions & AuthHelpers;

const AuthContext = createContext<AuthContextValue | undefined>(undefined);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

async function fetchUserProfile(uid: string): Promise<User | null> {
  const snap = await getDocFromServer(doc(db, 'users', uid));
  return snap.exists() ? { ...snap.data(), uid } as User : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);
  const handleError = useCallback((cause: unknown, fallback: string) => {
    setError(cause instanceof Error ? cause.message : fallback);
    throw cause;
  }, []);

  useEffect(() => {
    let mounted = true;
    try { localStorage.removeItem('tj_cached_user'); } catch {}
    const unsubscribe = onAuthStateChanged(auth, async (signedIn) => {
      if (!mounted) return;
      setFirebaseUser(signedIn);
      setUser((current) => current?.uid === signedIn?.uid ? current : null);
      try {
        const profile = signedIn && !signedIn.isAnonymous ? await fetchUserProfile(signedIn.uid) : null;
        if (mounted && auth.currentUser === signedIn) {
          setUser((current) => profile ?? (current?.uid === signedIn?.uid ? current : null));
        }
      } catch {
        if (mounted && auth.currentUser === signedIn) setError('Could not load your account. Check your connection and try again.');
      } finally {
        if (mounted && auth.currentUser === signedIn) setLoading(false);
      }
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const assignUserRole = useCallback(async (role: PublicRole) => {
    const signedIn = auth.currentUser;
    if (!signedIn) throw new Error('Please sign in to finish account setup.');

    setError(null);
    try {
      const result = await safeApiFetch<{ success: boolean }>('/api/auth/select-role', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await signedIn.getIdToken()}` },
        body: JSON.stringify({ role }),
      });
      if (!result.ok || !result.data?.success) throw new Error(result.error || 'Could not finish account setup.');
      const profile = await fetchUserProfile(signedIn.uid);
      if (auth.currentUser !== signedIn || !profile) throw new Error('Could not load the completed account.');
      setUser(profile);
      return profile;
    } catch (cause) {
      return handleError(cause, 'Could not finish account setup.');
    }
  }, [handleError]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setError(null);
    setLoading(true);
    try {
      const credential = await signInWithEmailAndPassword(auth, email, password);
      const profile = await fetchUserProfile(credential.user.uid);
      if (auth.currentUser === credential.user) setUser(profile);
    } catch (cause) {
      handleError(cause, 'Failed to sign in with email and password.');
    } finally {
      setLoading(false);
    }
  }, [handleError]);

  const signInWithGoogle = useCallback(async (targetRole?: PublicRole): Promise<GoogleSignInResult> => {
    setError(null);
    setLoading(true);
    try {
      const { user: signedIn } = await signInWithPopup(auth, googleProvider);
      const existing = await fetchUserProfile(signedIn.uid);
      if (existing) {
        await setDoc(doc(db, 'users', signedIn.uid), {
          authProvider: 'google.com', lastLoginAt: serverTimestamp(), updatedAt: serverTimestamp(),
          ...(!existing.photoURL && signedIn.photoURL && { photoURL: signedIn.photoURL }),
          ...(!existing.displayName && signedIn.displayName && { displayName: signedIn.displayName }),
        }, { merge: true });
        if (auth.currentUser === signedIn) setUser(existing);
        return { isNewUser: false, user: existing, needRoleSelection: false };
      }

      const cachedRole = sessionStorage.getItem('tj_reg_role');
      const role = targetRole ?? (cachedRole === 'job_seeker' || cachedRole === 'business_owner' ? cachedRole : null);
      if (!role) return { isNewUser: true, user: null, needRoleSelection: true };
      return { isNewUser: true, user: await assignUserRole(role), needRoleSelection: false };
    } catch (cause) {
      return handleError(cause, 'Could not sign in with Google.');
    } finally {
      setLoading(false);
    }
  }, [assignUserRole, handleError]);

  const linkGoogleAccount = useCallback(async (email: string, password: string, credential?: AuthCredential | null) => {
    setError(null);
    setLoading(true);
    try {
      const { user: signedIn } = await signInWithEmailAndPassword(auth, email, password);
      if (credential) await linkWithCredential(signedIn, credential);
      const profile = await fetchUserProfile(signedIn.uid);
      if (profile) {
        await setDoc(doc(db, 'users', signedIn.uid), {
          authProvider: 'google.com', lastLoginAt: serverTimestamp(), updatedAt: serverTimestamp(),
        }, { merge: true });
      }
      if (auth.currentUser === signedIn) setUser(profile);
    } catch (cause) {
      handleError(cause, 'Could not link the Google account.');
    } finally {
      setLoading(false);
    }
  }, [handleError]);

  const createAccount = useCallback(async (email: string, password: string, displayName: string, role: UserRole, phone?: string) => {
    setError(null);
    setLoading(true);
    try {
      const { user: signedIn } = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(signedIn, { displayName });
      await setDoc(doc(db, 'users', signedIn.uid), {
        email, displayName, role, isVerified: false, ...(phone && { phone }),
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      return signedIn.uid;
    } catch (cause) {
      return handleError(cause, 'Failed to create account.');
    } finally {
      setLoading(false);
    }
  }, [handleError]);

  const refreshUserProfile = useCallback(async () => {
    const signedIn = auth.currentUser;
    const profile = signedIn ? await fetchUserProfile(signedIn.uid) : null;
    if (auth.currentUser === signedIn) setUser(profile);
  }, []);

  const logout = useCallback(async () => {
    setError(null);
    try {
      await signOut(auth);
      setUser(null);
      setFirebaseUser(null);
    } catch (cause) {
      handleError(cause, 'Failed to sign out.');
    }
  }, [handleError]);

  const value = useMemo<AuthContextValue>(() => ({
    firebaseUser, user, loading, error, signInWithEmail, signInWithGoogle, assignUserRole,
    linkGoogleAccount, createAccount, refreshUserProfile, logout, clearError,
    isAdmin: user?.role === 'admin' || user?.role === 'super_admin',
    isEmployer: ['business_owner', 'employer', 'supplier', 'service_provider'].includes(user?.role ?? ''),
    isEmployee: user?.role === 'employee',
    isSeeker: user?.role === 'job_seeker',
  }), [
    firebaseUser, user, loading, error, signInWithEmail, signInWithGoogle, assignUserRole,
    linkGoogleAccount, createAccount, refreshUserProfile, logout, clearError,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
