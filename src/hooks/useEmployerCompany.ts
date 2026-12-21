'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { db } from '@/lib/firebase/config';
import {
  doc,
  onSnapshot,
  collection,
  query,
  where,
  getDocs,
} from 'firebase/firestore';
import type { VerificationStatus } from '@/lib/types';

export interface CompanyEntity {
  id: string;
  name?: string;
  slug?: string;
  category?: string;
  district?: string;
  phone?: string;
  email?: string;
  ownerId?: string;
  ownerEmail?: string;
  verificationStatus?: VerificationStatus;
  isActive?: boolean;
  isVerified?: boolean;
  [key: string]: any;
}

export function useEmployerCompany() {
  const { user } = useAuth();
  const [company, setCompany] = useState<CompanyEntity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const userCompanyId = (user as any)?.companyId as string | undefined;

  const resolveAndListen = useCallback(() => {
    if (!user?.uid) {
      setCompany(null);
      setLoading(false);
      return () => {};
    }

    setLoading(true);
    let unsubPrimary: (() => void) | null = null;
    let isCancelled = false;

    // Helper to listen to a verified canonical company doc
    const listenToDoc = (compId: string) => {
      if (unsubPrimary) unsubPrimary();
      return onSnapshot(
        doc(db, 'companies', compId),
        (snap) => {
          if (isCancelled) return;
          if (snap.exists()) {
            const compData = { ...snap.data(), id: snap.id } as CompanyEntity;
            setCompany(compData);
            setLoading(false);

          } else {
            // Document missing, run fallback query
            fallbackQuery();
          }
        },
        (err) => {
          if (isCancelled) return;
          console.warn('[useEmployerCompany] primary listener warning:', err.message);
          fallbackQuery();
        },
      );
    };

    const fallbackQuery = async () => {
      if (isCancelled) return;
      try {
        // Priority 2: Query by ownerId
        const qOwner = query(collection(db, 'companies'), where('ownerId', '==', user.uid));
        const snapOwner = await getDocs(qOwner);
        if (!snapOwner.empty && !isCancelled) {
          const foundDoc = snapOwner.docs[0];
          unsubPrimary = listenToDoc(foundDoc.id);
          return;
        }

        // A staff assignment comes from the company document.
        const qEmployee = query(
          collection(db, 'companies'),
          where('employeeIds', 'array-contains', user.uid),
        );
        const snapEmployee = await getDocs(qEmployee);
        if (!snapEmployee.empty && !isCancelled) {
          const foundDoc = snapEmployee.docs[0];
          unsubPrimary = listenToDoc(foundDoc.id);
          return;
        }

        if (!isCancelled) {
          setCompany(null);
          setLoading(false);
        }
      } catch (err: any) {
        if (!isCancelled) {
          console.error('[useEmployerCompany] fallback resolution error:', err);
          setError(err.message || 'Failed to resolve company');
          setLoading(false);
        }
      }
    };

    const directCompanyId = (user as any)?.companyId;
    if (directCompanyId) {
      unsubPrimary = listenToDoc(directCompanyId);
    } else {
      fallbackQuery();
    }

    return () => {
      isCancelled = true;
      if (unsubPrimary) unsubPrimary();
    };
  }, [user?.uid, userCompanyId]);

  useEffect(() => {
    const unsub = resolveAndListen();
    return () => {
      if (unsub) unsub();
    };
  }, [resolveAndListen]);

  return {
    company,
    companyId: company?.id || null,
    loading,
    error,
    refresh: resolveAndListen,
  };
}
