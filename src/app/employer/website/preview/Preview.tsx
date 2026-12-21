'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { useEmployerCompany } from '@/hooks/useEmployerCompany';
import { publicCompany } from '@/lib/seo/publicData';
import CompanyProfileClient from '@/app/company/[slug]/CompanyProfileClient';
import CompanyLandingWebsite from '@/components/company/CompanyLandingWebsite';

export default function Preview() {
  const { user } = useAuth();
  const { company, loading } = useEmployerCompany();
  const profile = useSearchParams().get('view') === 'profile';
  if (loading) return <p>Loading preview…</p>;
  if (!user?.uid || !company || (company.ownerId !== user.uid &&
      !(Array.isArray(company.employeeIds) && company.employeeIds.includes(user.uid)))) {
    return <p>This preview is available to the company owner and staff.</p>;
  }
  const preview = publicCompany({ ...company, slug: company.slug || company.id });
  return (
    <>
      <div className="flex flex-wrap justify-between gap-2 bg-amber-100 p-3 text-sm text-amber-950">
        <strong>Private preview · Links and enquiries are disabled</strong>
        <Link className="underline" href="/employer/website">Back to website manager</Link>
      </div>
      <div inert>
        {profile ? <CompanyProfileClient company={preview} jobs={[]} reviews={[]} /> :
          <CompanyLandingWebsite company={preview} isDraftPreview />}
      </div>
    </>
  );
}
