import type { DocumentData } from 'firebase-admin/firestore';
import { toDate } from '@/lib/firestoreTime';
import { safeExternalUrl } from '@/lib/safeUrl';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { isBillingAccountBlocked } from '@/lib/business/companyAccess';
import { isDocumentId } from '@/lib/api/session';

export function isPrivateSeekerProfile(profile: DocumentData) {
  return profile.privacySettings?.profileVisibility === 'private' || profile.profileVisibility === 'private';
}

export function isPublicSeekerProfile(profile: DocumentData, now = new Date()) {
  const paidUntil = toDate(profile.publicProfilePaidUntil);
  return profile.isPortfolioPublic === true && !isPrivateSeekerProfile(profile) && paidUntil !== null && paidUntil > now;
}

export async function getEligiblePublicSeekerProfile(id: string) {
  if (!isDocumentId(id)) return null;
  const db = getAdminFirestore();
  const [profileSnap, userSnap] = await db.getAll(db.collection('seekerProfiles').doc(id), db.collection('users').doc(id));
  const profile = profileSnap.data();
  const user = userSnap.data();
  return profile && user && !isBillingAccountBlocked(user) && isPublicSeekerProfile(profile) ? profile : null;
}

function entries(value: unknown, keys: string[]) {
  return Array.isArray(value) ? value.slice(0, 100).flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    return [Object.fromEntries(keys.filter((key) => typeof item[key] === 'string').map((key) => [
      key, /url$|^link$/i.test(key) ? safeExternalUrl(item[key]) || '' : item[key],
    ]))];
  }) : [];
}

export function projectPublicSeekerProfile(raw: DocumentData, includeContact: boolean) {
  const privacy = raw.privacySettings || {};
  const exposePhone = includeContact && privacy.hideContact !== true && privacy.hidePhone === false;
  const exposeEmail = includeContact && privacy.hideContact !== true && privacy.hideEmail === false;
  const stringList = (value: unknown): string[] => Array.isArray(value)
    ? value.slice(0, 100).map((entry) => typeof entry === 'string' ? entry : entry?.name).filter((entry) => typeof entry === 'string')
    : [];
  return {
    name: String(raw.name || raw.displayName || 'Job Seeker'),
    currentRole: String(raw.currentRole || ''),
    district: String(raw.district || ''),
    state: String(raw.state || ''),
    isPortfolioPublic: raw.isPortfolioPublic === true,
    isOpenToWork: raw.isOpenToWork === true,
    photoUrl: safeExternalUrl(raw.photoUrl || raw.profilePhotoUrl) || '',
    profilePhotoUrl: safeExternalUrl(raw.profilePhotoUrl || raw.photoUrl) || '',
    aboutMe: String(raw.aboutMe || ''),
    careerObjective: String(raw.careerObjective || ''),
    email: exposeEmail && typeof raw.email === 'string' ? raw.email : '',
    phone: exposePhone && typeof raw.phone === 'string' ? raw.phone : '',
    address: '',
    dob: '',
    gender: '',
    skills: stringList(raw.skills),
    languages: stringList(raw.languages),
    education: entries(raw.education, ['id', 'degree', 'institution', 'field', 'year', 'percentage']),
    experience: entries(raw.experience, ['id', 'company', 'role', 'startDate', 'endDate', 'description', 'location']),
    projects: entries(raw.projects, ['id', 'title', 'description', 'role', 'liveUrl', 'githubUrl', 'imageUrl', 'duration']),
    certifications: entries(raw.certifications, ['id', 'name', 'organization', 'date', 'link']),
    achievements: entries(raw.achievements, ['id', 'title', 'organization', 'date', 'description']),
    workSamples: entries(raw.workSamples, ['id', 'title', 'type', 'url', 'date']),
    privacySettings: { hidePhone: !exposePhone, hideEmail: !exposeEmail, hideAddress: true, hideResume: true },
  };
}
