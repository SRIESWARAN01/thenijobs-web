'use client';

import { Loader2 } from 'lucide-react';
import { useToast } from '@/contexts/ToastContext';
import { useEmployerCompany } from '@/hooks/useEmployerCompany';
import { saveCompanyProfile } from '@/lib/company/saveCompanyProfile';
import CompanyProfileEditor, { type CompanyProfileEditorSaveFields } from '@/components/company/editor/CompanyProfileEditor';

export default function CompanyProfilePage() {
  const toast = useToast();
  const { company: resolvedCompany, loading: companyLoading } = useEmployerCompany();

  if (companyLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 font-outfit">
        <Loader2 size={36} className="text-blue-600 animate-spin mb-4" />
        <p className="text-sm font-semibold text-gray-600">Loading company profile...</p>
      </div>
    );
  }

  const handleSave = async (docData: CompanyProfileEditorSaveFields) => {
    try {
      const saved = await saveCompanyProfile(docData, resolvedCompany?.id);
      toast.success(saved.status === 'verified' ? 'Company profile updated.' : 'Company profile saved and awaiting approval.');
    } catch (err: any) {
      console.error('Error saving company profile:', err);
      toast.error('Failed to save company profile: ' + (err.message || ''));
    }
  };

  return (
    <CompanyProfileEditor
      initialCompany={resolvedCompany || undefined}
      title="Company profile"
      description="Manage your company branding, products, services and branches."
      breadcrumbs={[{ label: 'Employer', href: '/employer/dashboard' }, { label: 'Company profile' }]}
      onSave={handleSave}
    />
  );
}
