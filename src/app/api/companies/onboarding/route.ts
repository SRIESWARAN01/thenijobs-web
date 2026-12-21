import { NextResponse } from 'next/server';
import type { DocumentReference } from 'firebase-admin/firestore';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { isDocumentId, verifySession } from '@/lib/api/session';
import { BUSINESS_OWNER_ROLES, isBillingAccountBlocked, isApprovedCompany } from '@/lib/business/companyAccess';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { isLandingSlug } from '@/lib/seo/publicListings';
import { invalidateListings } from '@/lib/seo/publicCache';

const publicTextFields = [
  'name', 'category', 'subcategory', 'companySize', 'employeeCount', 'foundedYear', 'establishedYear',
  'description', 'tagline', 'phone', 'alternatePhone', 'email', 'website', 'whatsapp', 'address',
  'district', 'state', 'country', 'facebook', 'instagram', 'linkedin', 'youtube', 'openFrom', 'openTo',
  'contactPerson', 'designation', 'logoUrl', 'bannerUrl', 'coverUrl', 'coverImageUrl', 'companyLogo',
  'googleMapsUrl', 'mapEmbedUrl', 'founderName', 'founderDesignation', 'founderPhotoUrl',
  'founderPhotoStoragePath', 'founderBio', 'founderLinkedInUrl', 'founderSince', 'founderExperience',
];
const publicListFields = ['services', 'products', 'gallery', 'galleryImages', 'portfolioProjects', 'branches'];
const slugPart = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function reply(status: number, error: string) {
  return NextResponse.json({ success: false, error }, { status });
}

export async function POST(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const { uid } = session;
  const { companyId, profile } = await safeReadRequestBody<{ companyId?: unknown; profile?: Record<string, unknown> }>(request, {});
  if ((companyId !== undefined && !isDocumentId(companyId)) || !profile) {
    return reply(400, 'A valid company profile is required.');
  }
  const fields = Object.fromEntries(publicTextFields.flatMap((key) => {
    const value = profile[key];
    return typeof value === 'string' ? [[key, value.trim().slice(0, key === 'description' ? 12_000 : 2_048)]] : [];
  }));
  if (!fields.name || fields.name.length > 150 || !fields.phone || !fields.district) {
    return reply(400, 'Enter a company name, phone number and district.');
  }
  const details = Object.fromEntries([...publicListFields, 'founder', 'enabledSections'].flatMap((key) => {
    const value = profile[key];
    return value && typeof value === 'object' && JSON.stringify(value).length <= 36_000 ? [[key, value]] : [];
  }));
  const proof = Object.fromEntries(['proofType', 'proofNumber', 'gstNumber', 'registrationNumber'].flatMap((key) => {
    const value = profile[key];
    return typeof value === 'string' && value.trim() ? [[key, value.trim().slice(0, 180)]] : [];
  }));

  try {
    const db = getAdminFirestore();
    const companies = db.collection('companies');
    const userRef = db.collection('users').doc(uid);
    const newCompany = companies.doc();
    const result = await db.runTransaction(async (transaction) => {
      const user = (await transaction.get(userRef)).data();
      if (!user || ![...BUSINESS_OWNER_ROLES, 'job_seeker'].includes(user.role) ||
          ['suspended', 'banned', 'disabled'].includes(user.status) ||
          (isBillingAccountBlocked(user) && user.approvalStatus !== 'rejected' && user.accountStatus !== 'rejected')) {
        return reply(403, 'This account cannot submit a business registration.');
      }

      let ref = isDocumentId(companyId) ? companies.doc(companyId) : undefined;
      let existing = ref ? await transaction.get(ref) : undefined;
      if (ref && (!existing?.exists || existing.data()?.ownerId !== uid)) {
        return reply(404, 'Owned company not found.');
      }
      if (!ref && isDocumentId(user.companyId)) {
        const linked = await transaction.get(companies.doc(user.companyId));
        if (linked.data()?.ownerId === uid) {
          ref = linked.ref;
          existing = linked;
        }
      }
      if (!ref) {
        const owned = await transaction.get(companies.where('ownerId', '==', uid).limit(2));
        if (owned.size > 1) return reply(409, 'Select your existing company before submitting a registration.');
        existing = owned.docs[0];
        ref = existing?.ref;
      }

      ref ??= newCompany;
      const company = existing?.data();
      if (company && ['suspended', 'banned', 'disabled'].includes(company.status)) return reply(403, 'This listing is restricted.');
      let slug = typeof company?.slug === 'string' && company.slug ? company.slug : '';
      let reservation: DocumentReference | undefined;
      if (!slug) {
        const base = (slugPart(fields.name) || 'company').slice(0, 100);
        const district = slugPart(fields.district).slice(0, 48);
        for (const candidate of [base, `${base}-${district || 'theni'}`, `${base}-${ref.id.toLowerCase()}`]) {
          if (!isLandingSlug(candidate)) continue;
          const slot = db.collection('companySlugs').doc(candidate);
          const [reserved, legacy] = await Promise.all([
            transaction.get(slot), transaction.get(companies.where('slug', '==', candidate).limit(2)),
          ]);
          if ((!reserved.exists || reserved.data()?.companyId === ref.id) &&
              legacy.docs.every((document) => document.id === ref?.id)) {
            slug = candidate;
            reservation = slot;
            break;
          }
        }
        if (!slug) return reply(409, 'Could not reserve a unique company URL.');
      }

      const now = new Date();
      const approved = Boolean(company && isApprovedCompany(company));
      const needsReview = !company || company.verificationStatus === 'rejected';
      transaction.set(ref, {
        ...fields, ...details, updatedAt: now,
        ...(!company?.slug && { slug, slugLower: slug.toLowerCase() }),
        ...(!company && { ownerId: uid, createdAt: now, viewCount: 0, jobCount: 0, rating: 0, reviewCount: 0 }),
        ...(needsReview && {
          verificationStatus: 'pending', approvalStatus: 'pending', isVerified: false, isActive: false,
        }),
      }, { merge: true });
      if (reservation) {
        transaction.set(reservation, { slug, companyId: ref.id, ownerId: uid, createdAt: now });
      }
      if (Object.keys(proof).length > 0) {
        transaction.set(db.collection('companyVerification').doc(ref.id), { ...proof, ownerId: uid, updatedAt: now }, { merge: true });
      }
      transaction.update(userRef, {
        companyId: ref.id, updatedAt: now,
        ...(!approved && {
          employerApplication: { companyId: ref.id, companyName: fields.name, status: 'pending', submittedAt: now },
        }),
      });
      if (needsReview) {
        transaction.create(db.collection('notifications').doc(), {
          userId: 'admin', type: 'system', title: 'Company awaiting review',
          message: `${fields.name} submitted its business registration.`,
          actionUrl: '/admin/businesses', read: false, createdAt: now,
        });
      }
      return NextResponse.json({ success: true, companyId: ref.id, slug, status: approved ? 'verified' : 'pending' });
    });
    if (result.ok) invalidateListings('companies');
    return result;
  } catch (error) {
    console.error('[Company Registration] Could not save company', error);
    return reply(503, 'Could not save the company profile. Please retry.');
  }
}
