import { safeApiFetch } from '@/lib/api/safeResponse';
import { sessionHeaders } from '@/lib/api/sessionHeaders';

export async function saveCompanyProfile(profile: object, companyId?: string) {
  const result = await safeApiFetch<{ success: boolean; companyId: string; slug: string; status: string }>('/api/companies/onboarding', {
    method: 'POST', headers: await sessionHeaders(), body: JSON.stringify({ profile, companyId }),
  });
  if (!result.ok || !result.data?.success) throw new Error(result.error || 'Could not save the company profile.');
  return result.data;
}
