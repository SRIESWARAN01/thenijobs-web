'use client';

import { useEffect, useState } from 'react';
import { Building2, CreditCard, ShieldAlert, Users2 } from 'lucide-react';
import { PageHeader, Stat, StatGrid } from '@/components/dashboard';
import { useAuth } from '@/hooks/useAuth';
import { safeApiFetch } from '@/lib/api/safeResponse';

interface RetentionSummary {
  users: number;
  companies: number;
  subscriptions: number;
  rejectedUsers: number;
  rejectedCompanies: number;
}

export default function AdminDataRetentionPage() {
  const { firebaseUser } = useAuth();
  const [summary, setSummary] = useState<RetentionSummary>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const signedInUser = firebaseUser;
    if (!signedInUser) return;
    const controller = new AbortController();

    const load = async () => {
      try {
        const token = await signedInUser.getIdToken();
        const result = await safeApiFetch<{ summary?: RetentionSummary }>('/api/admin/database-cleanup', {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (!result.ok || !result.data?.summary) throw new Error(result.error || 'Unable to load retention counts.');
        setSummary(result.data.summary);
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(error instanceof Error ? error.message : 'Unable to load retention counts.');
        }
      }
    };

    void load();
    return () => controller.abort();
  }, [firebaseUser, attempt]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
      <PageHeader
        title="Database Retention"
        description="Review aggregate database counts. Rejected registrations remain available for administrative review."
        breadcrumbs={[{ label: 'Admin', href: '/admin/dashboard' }, { label: 'Database Retention' }]}
      />
      {error ? (
        <div role="alert" className="space-y-2 rounded-xl border p-4">
          <p>{error}</p>
          <button type="button" className="font-semibold text-blue-700" onClick={() => {
            setError('');
            setAttempt((current) => current + 1);
          }}>Retry</button>
        </div>
      ) : summary ? (
        <StatGrid columns={5}>
          <Stat label="Users" value={summary.users} icon={Users2} />
          <Stat label="Companies" value={summary.companies} icon={Building2} />
          <Stat label="Subscriptions" value={summary.subscriptions} icon={CreditCard} />
          <Stat label="Rejected user accounts" value={summary.rejectedUsers} icon={ShieldAlert} />
          <Stat label="Rejected companies" value={summary.rejectedCompanies} icon={ShieldAlert} />
        </StatGrid>
      ) : <p role="status">Loading retention counts…</p>}
    </div>
  );
}
