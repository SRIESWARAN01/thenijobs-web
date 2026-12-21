import type { DocumentData } from 'firebase-admin/firestore';

export const BUSINESS_OWNER_ROLES = ['employer', 'business_owner', 'supplier', 'service_provider'];
const COMPANY_STAFF_ROLES = [...BUSINESS_OWNER_ROLES, 'employee'];
const BLOCKED_STATES = ['suspended', 'banned', 'disabled', 'rejected'];

export function isBillingAccountBlocked(record: DocumentData): boolean {
  // Expiry can suspend access but must not prevent the owner from renewing.
  const expired = ['trial_expired', 'subscription_expired'].includes(record.subscriptionStatus);
  return BLOCKED_STATES.includes(record.status) ||
    (BLOCKED_STATES.includes(record.accountStatus) && !(expired && record.accountStatus === 'suspended')) ||
    record.subscriptionStatus === 'suspended' ||
    record.verificationStatus === 'rejected' || record.approvalStatus === 'rejected';
}

export function isApprovedCompany(company: DocumentData): boolean {
  return company.verificationStatus === 'verified' ||
    (!company.verificationStatus && company.isVerified === true);
}

export function canManageCompanyJobs(
  uid: string,
  user: DocumentData | undefined,
  company: DocumentData,
): boolean {
  return Boolean(user && COMPANY_STAFF_ROLES.includes(user.role) && !isBillingAccountBlocked(user) &&
    !isBillingAccountBlocked(company) && isApprovedCompany(company) && (
      company.ownerId === uid ||
      (Array.isArray(company.employeeIds) && company.employeeIds.includes(uid))
    ));
}
