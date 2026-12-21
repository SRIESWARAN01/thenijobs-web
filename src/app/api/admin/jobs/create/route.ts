import { NextRequest, NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { verifyAdminAuth } from '@/lib/api/adminAuth';
import { ELIGIBLE_BUSINESS_IDS, ELIGIBLE_BUSINESS_NAMES_WITH_TALUKS } from '@/lib/business/businessAuthService';
import { generateJobSlug } from '@/lib/seo/jobSlug';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { canPublishJob, reserveJobSlug } from '@/lib/firebase/jobPublication';
import { jobDeadline, renewedJobDeadlines } from '@/lib/seo/expiredJobUtils';
import { jobPublicationChanged } from '@/lib/seo/googleIndexingApi';

export async function POST(req: NextRequest) {
  try {
    const verified = await verifyAdminAuth(req);
    if (!verified.authorized) return verified.response;
    const decoded = verified.token;
    const db = getAdminFirestore();

    const body = await safeReadRequestBody<any>(req, {});
    const {
      companyId,
      title,
      category,
      openings,
      description,
      qualifications,
      experience,
      salaryMin,
      salaryMax,
      salaryType = 'monthly',
      location,
      district = 'Theni',
      jobType = 'full_time',
      workingHours,
      benefits = [],
      deadline,
      applicationMethod = 'whatsapp',
      contactPerson,
      phone,
      whatsapp,
      email,
      additionalInstructions,
      action = 'publish', // 'draft' | 'pending' | 'publish'
    } = body;

    // 1. Validation
    if (!companyId || typeof companyId !== 'string') {
      return NextResponse.json({ success: false, error: 'Please select a company.' }, { status: 400 });
    }

    const isEligibleBusiness = (ELIGIBLE_BUSINESS_IDS as readonly string[]).includes(companyId);
    if (!isEligibleBusiness) {
      return NextResponse.json({
        success: false,
        error: 'Job posting is currently restricted to the 8 registered partner businesses.',
      }, { status: 400 });
    }

    if (!['draft', 'pending', 'publish'].includes(action)) {
      return NextResponse.json({ success: false, error: 'Invalid publication action.' }, { status: 400 });
    }
    if (!title || typeof title !== 'string' || !title.trim() || title.trim().length > 150) {
      return NextResponse.json({ success: false, error: 'Job title is required.' }, { status: 400 });
    }

    if (!category || typeof category !== 'string' || !category.trim()) {
      return NextResponse.json({ success: false, error: 'Job category is required.' }, { status: 400 });
    }

    if (!description || typeof description !== 'string' || !description.trim()) {
      return NextResponse.json({ success: false, error: 'Job description is required.' }, { status: 400 });
    }

    // 2. Fetch company document
    const now = new Date();
    const end = deadline || renewedJobDeadlines(30, now).deadline;
    if (typeof end !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(end) ||
        (jobDeadline({ deadline: end })?.getTime() ?? 0) < now.getTime()) {
      return NextResponse.json({ success: false, error: 'Enter a valid deadline that has not passed.' }, { status: 400 });
    }

    const docRef = db.collection('jobs').doc();
    const jobId = docRef.id;
    const result = await db.runTransaction(async transaction => {
    const compData = (await transaction.get(db.collection('companies').doc(companyId))).data();
    if (!compData) return { error: 'Selected company does not exist.', code: 404 } as const;
    if (action === 'publish' && !canPublishJob(compData, now)) {
      return { error: 'This business is not eligible to publish jobs.', code: 409 } as const;
    }
    const companyName = compData.name || ELIGIBLE_BUSINESS_NAMES_WITH_TALUKS[companyId] || 'Partner Business';
    const companyLogoUrl = compData.logoUrl || compData.logo || '';
    const companySlug = compData.slug || '';

    // 3. Resolve status based on requested action
    let status: 'draft' | 'pending' | 'active' = 'active';
    let approvalStatus: 'draft' | 'pending' | 'approved' = 'approved';
    let isActive = true;

    if (action === 'draft') {
      status = 'draft';
      approvalStatus = 'draft';
      isActive = false;
    } else if (action === 'pending') {
      status = 'pending';
      approvalStatus = 'pending';
      isActive = false;
    } else {
      status = 'active';
      approvalStatus = 'approved';
      isActive = true;
    }

    // 4. Generate SEO Slug
    const cleanLocation = location || compData.taluk || compData.district || 'Theni';
    const slug = await reserveJobSlug(db, transaction, jobId, generateJobSlug(title.trim(), companyName, cleanLocation));

    // Format salary display
    const numMin = Number(salaryMin) || 0;
    const numMax = Number(salaryMax) || 0;
    let salaryDisplay = 'Negotiable';
    if (numMin > 0 && numMax > 0) {
      salaryDisplay = `₹${numMin.toLocaleString('en-IN')} – ₹${numMax.toLocaleString('en-IN')} / ${salaryType}`;
    } else if (numMin > 0) {
      salaryDisplay = `₹${numMin.toLocaleString('en-IN')}+ / ${salaryType}`;
    } else if (salaryType === 'negotiable') {
      salaryDisplay = 'Salary Negotiable';
    }

    const jobPayload: Record<string, any> = {
      // Company identifiers
      companyId,
      business_id: companyId,
      companyName,
      companySlug,
      companyLogoUrl,

      // Job particulars
      title: title.trim(),
      slug,
      category: category.trim(),
      openings: Number(openings) || 1,
      description: description.trim(),
      qualifications: Array.isArray(qualifications) ? qualifications : (qualifications ? [qualifications] : []),
      requirements: Array.isArray(qualifications) ? qualifications : (qualifications ? [qualifications] : []),
      skills: Array.isArray(qualifications) ? qualifications : [],
      experience: experience || 'Fresher (0 yrs)',
      education: Array.isArray(qualifications) ? qualifications.join(', ') : (qualifications || 'Any Degree'),

      // Compensation & Location
      salaryMin: numMin,
      salaryMax: numMax,
      salary: salaryDisplay,
      salaryType,
      location: cleanLocation,
      district: district || 'Theni',
      state: 'Tamil Nadu',
      jobType: jobType || 'full_time',
      workingHours: workingHours || 'Day Shift (9:00 AM – 6:00 PM)',
      benefits: Array.isArray(benefits) ? benefits : [],

      // Application info
      deadline: end,
      application_deadline: end,
      applicationMethod: applicationMethod || 'whatsapp',
      contactPerson: contactPerson || compData.contactPerson || companyName,
      phone: phone || compData.phone || '',
      whatsapp: whatsapp || compData.whatsapp || compData.phone || '',
      email: email || compData.email || '',
      additionalInstructions: additionalInstructions || '',

      // Moderation & Status
      status,
      approvalStatus,
      approval_status: approvalStatus,
      isActive,
      isFeatured: false,
      isPremium: false,
      isUrgent: false,
      viewCount: 0,
      applicationsCount: 0,

      // Workflow & Audit metadata
      postedBy: decoded.uid,
      created_by: decoded.uid,
      created_by_role: 'admin',
      created_by_admin_email: decoded.email || '',
      approvedBy: status === 'active' ? decoded.uid : null,
      approved_by: status === 'active' ? decoded.uid : null,
      approvedAt: status === 'active' ? now : null,
      approved_at: status === 'active' ? now : null,
      publishedAt: status === 'active' ? now : null,
      published_at: status === 'active' ? now : null,
      createdAt: now,
      created_at: now,
      updatedAt: now,
      updated_at: now,
    };

    transaction.create(docRef, jobPayload);

    // Send notification to company owner if exists
    const ownerId = compData.ownerId || compData.userId;
    if (ownerId) {
        transaction.create(db.collection('notifications').doc(), {
          userId: ownerId,
          type: 'job_alert',
          title: status === 'active' ? 'New Job Published by Admin! 🚀' : 'New Job Created by Admin',
          message: status === 'active'
            ? `Admin has published "${title}" for ${companyName}. Candidates can now view and apply directly.`
            : `Admin has created "${title}" (${status}) for ${companyName}.`,
          jobId,
          companyId,
          createdAt: now,
          read: false,
        });
    }
    return { slug, status, companyName } as const;
    });
    if (result.error) return NextResponse.json({ success: false, error: result.error }, { status: result.code });
    const { status, slug, companyName } = result;
    if (status === 'active') jobPublicationChanged([jobId], 'URL_UPDATED');

    return NextResponse.json({
      success: true,
      jobId,
      slug,
      status,
      publicUrl: status === 'active' ? `https://www.thenijobs.com/jobs/${slug}` : null,
      message: status === 'active'
        ? `Job "${title}" published successfully for ${companyName}!`
        : `Job "${title}" saved as ${status} for ${companyName}.`,
    });
  } catch {
    return NextResponse.json({ success: false, error: 'Could not create the job.' }, { status: 503 });
  }
}

export async function GET() {
  return NextResponse.json(
    { success: false, error: 'Method Not Allowed. Use POST.' },
    { status: 405, headers: { Allow: 'POST, OPTIONS' } }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: 'POST, GET, OPTIONS',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
