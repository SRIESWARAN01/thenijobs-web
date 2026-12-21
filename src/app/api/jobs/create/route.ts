import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { isDocumentId, verifySession } from '@/lib/api/session';
import { canManageCompanyJobs } from '@/lib/business/companyAccess';
import { computeSubscriptionState } from '@/lib/subscriptionService';
import { getActiveJobPostingLimit, isUnlimited } from '@/lib/plans';
import { generateJobSlug } from '@/lib/seo/jobSlug';
import { safeReadRequestBody } from '@/lib/api/safeResponse';
import { jobDeadline, renewedJobDeadlines } from '@/lib/seo/expiredJobUtils';
import { reserveJobSlug } from '@/lib/firebase/jobPublication';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store, max-age=0',
};

/**
 * Validates whether an incoming string is a valid ISO date format (YYYY-MM-DD).
 */
function isValidDateString(dateStr: unknown): boolean {
  if (typeof dateStr !== 'string') return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr) && jobDeadline({ deadline: dateStr }) !== null;
}

export async function POST(request: NextRequest) {
  const correlationId =
    request.headers.get('x-correlation-id') ||
    `job_req_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 8)}`;

  const responseHeaders = {
    ...JSON_HEADERS,
    'x-correlation-id': correlationId,
  };

  try {
    const session = await verifySession(request);
    if (!session.authorized) return session.response;
    const authenticatedUid = session.uid;

    // 2. Safe Body Parsing (prevents SyntaxError crashes on empty/malformed streams)
    const body = await safeReadRequestBody<any>(request, {});

    const {
      title,
      description = '',
      jobType = 'full_time',
      location = 'Theni',
      district = 'Theni',
      openings = 1,
      experience = 'Fresher',
      education = 'Any Degree',
      skills = [],
      salaryMin,
      salaryMax,
      salaryType = 'monthly',
      isNegotiable = false,
      benefits = [],
      isWalkIn = false,
      walkInDate,
      walkInTime,
      walkInVenue,
      walkInContactPhone,
      companyId,
      deadline,
      applicationDeadline,
      idempotencyKey: bodyIdempotencyKey,
    } = body || {};

    const providedKey: unknown = request.headers.get('x-idempotency-key') || bodyIdempotencyKey;
    const idempotencyKey = typeof providedKey === 'string' && /^[a-z0-9_-]{1,180}$/i.test(providedKey) ? providedKey : null;

    // 3. Request Field Validation
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 150) {
      return NextResponse.json(
        { success: false, error: 'Enter a job title of up to 150 characters.', correlationId },
        { status: 400, headers: responseHeaders }
      );
    }

    if (!isDocumentId(companyId)) {
      return NextResponse.json(
        { success: false, error: 'Company ID is required.', correlationId },
        { status: 400, headers: responseHeaders }
      );
    }

    // 5. Firebase Admin Firestore Access
    let db;
    try {
      db = getAdminFirestore();
    } catch (dbInitErr: any) {
      console.error(`[API Create Job ${correlationId}] Firebase Admin init error:`, dbInitErr?.message);
      return NextResponse.json(
        {
          success: false,
          error: 'Backend database service is temporarily unavailable. Please retry in a moment.',
          correlationId,
        },
        { status: 503, headers: responseHeaders }
      );
    }

    const jobs = db.collection('jobs');
    const jobRef = idempotencyKey
      ? jobs.doc(createHash('sha256').update(JSON.stringify([authenticatedUid, companyId, idempotencyKey])).digest('hex'))
      : jobs.doc();
    return await db.runTransaction(async (transaction) => {
    const [companyDoc, userDoc] = await Promise.all([
      transaction.get(db.collection('companies').doc(companyId)),
      transaction.get(db.collection('users').doc(authenticatedUid)),
    ]);
    if (!companyDoc.exists) {
      return NextResponse.json(
        { success: false, error: 'Company record not found.', correlationId },
        { status: 404, headers: responseHeaders }
      );
    }

    const companyData = companyDoc.data()!;

    // 7. Verify Company Ownership or Authorization Server-Side
    if (!canManageCompanyJobs(authenticatedUid, userDoc.data(), companyData)) {
      return NextResponse.json(
        { success: false, error: 'Job posting requires membership in an approved company in good standing.', locked: true, correlationId },
        { status: 403, headers: responseHeaders }
      );
    }

    const existing = idempotencyKey ? await transaction.get(jobRef) : null;
    if (existing?.exists) {
      return NextResponse.json({
        success: true, jobId: jobRef.id, slug: existing.data()?.slug, isDuplicate: true, correlationId,
      }, { headers: responseHeaders });
    }

    // Enforce the same subscription gate as the employer portal.
    const subState = computeSubscriptionState(companyData as any);
    if (!subState.isAccessAllowed) {
      return NextResponse.json(
        {
          success: false,
          error: 'Your subscription is not active. Please upgrade or renew your plan to post jobs.',
          subscriptionState: subState,
          correlationId,
        },
        { status: 403, headers: responseHeaders }
      );
    }

    // 10. Enforce Authoritative Active Job Posting Limit
    const activeJobsLimit = getActiveJobPostingLimit(subState.plan);
    const activeJobsQuery = isUnlimited(activeJobsLimit) ? null : await transaction.get(jobs
      .where('companyId', '==', companyId)
      .where('isActive', '==', true)
      .limit(Math.max(1, activeJobsLimit)));

    const currentActiveJobs = activeJobsQuery?.size ?? 0;
    if (activeJobsQuery && currentActiveJobs >= activeJobsLimit) {
      return NextResponse.json(
        {
          success: false,
          error: `Active job posting limit reached (${currentActiveJobs}/${activeJobsLimit} jobs). Upgrade your plan to post more openings.`,
          currentCount: currentActiveJobs,
          limit: activeJobsLimit,
          plan: subState.plan,
          correlationId,
        },
        { status: 403, headers: responseHeaders }
      );
    }

    // 11. Idempotency & Accidental Duplicate Prevention
    if (idempotencyKey) {
      const existingKeyQuery = await transaction.get(jobs
        .where('companyId', '==', companyId)
        .where('postedBy', '==', authenticatedUid)
        .where('idempotencyKey', '==', idempotencyKey)
        .limit(1));

      if (!existingKeyQuery.empty) {
        const existingDoc = existingKeyQuery.docs[0];
        const existingData = existingDoc.data();
        return NextResponse.json(
          {
            success: true,
            jobId: existingDoc.id,
            slug: existingData.slug,
            message: 'Job listing already received. Awaiting admin review.',
            isDuplicate: true,
            correlationId,
          },
          { status: 200, headers: responseHeaders }
        );
      }
    }

    // Check for identical pending job submitted within the last 60 seconds (double-click safeguard)
    const recentDuplicateQuery = await transaction.get(jobs
      .where('companyId', '==', companyId)
      .where('title', '==', title.trim())
      .where('status', '==', 'pending')
      .limit(1));

    if (!recentDuplicateQuery.empty) {
      const recentDoc = recentDuplicateQuery.docs[0];
      const recentData = recentDoc.data();
      const createdAtMs = recentData.createdAt?.toMillis
        ? recentData.createdAt.toMillis()
        : new Date(recentData.createdAt || 0).getTime();

      if (Date.now() - createdAtMs < 60_000) {
        return NextResponse.json(
          {
            success: true,
            jobId: recentDoc.id,
            slug: recentData.slug,
            message: 'Job listing recently submitted and queued for review.',
            isDuplicate: true,
            correlationId,
          },
          { status: 200, headers: responseHeaders }
        );
      }
    }

    // 12. Construct Salary Display & Formatted Payload
    let minSal: number | null = null;
    let maxSal: number | null = null;

    if (salaryMin !== undefined && salaryMin !== null && salaryMin !== '') {
      const parsed = parseInt(String(salaryMin), 10);
      if (!isNaN(parsed) && parsed >= 0) minSal = parsed;
    }

    if (salaryMax !== undefined && salaryMax !== null && salaryMax !== '') {
      const parsed = parseInt(String(salaryMax), 10);
      if (!isNaN(parsed) && parsed >= 0) maxSal = parsed;
    }

    // If both specified and min > max, swap them gracefully
    if (minSal !== null && maxSal !== null && minSal > maxSal) {
      const temp = minSal;
      minSal = maxSal;
      maxSal = temp;
    }

    const normalizedSalaryType = (salaryType || 'monthly').toString().toLowerCase();

    let salaryDisplay = 'Not Disclosed';
    if (minSal && maxSal) {
      salaryDisplay = `₹${minSal.toLocaleString('en-IN')} - ₹${maxSal.toLocaleString('en-IN')} / ${normalizedSalaryType}`;
    } else if (minSal) {
      salaryDisplay = `From ₹${minSal.toLocaleString('en-IN')} / ${normalizedSalaryType}`;
    } else if (maxSal) {
      salaryDisplay = `Up to ₹${maxSal.toLocaleString('en-IN')} / ${normalizedSalaryType}`;
    }

    const baseSlug = generateJobSlug(
      title.trim(),
      companyData.name || 'Company',
      String(district || location || 'Theni').trim()
    );
    const now = new Date();
    const defaultDeadline = renewedJobDeadlines(30, now).deadline;
    const candidateDeadline = deadline || applicationDeadline;
    if (candidateDeadline && (!isValidDateString(candidateDeadline) ||
        jobDeadline({ deadline: candidateDeadline })!.getTime() < now.getTime())) {
      return NextResponse.json(
        { success: false, error: 'Enter a valid application deadline that has not passed.', correlationId },
        { status: 400, headers: responseHeaders },
      );
    }
    const resolvedDeadline = candidateDeadline || defaultDeadline;
    const jobSlug = await reserveJobSlug(db, transaction, jobRef.id, baseSlug);

    const parsedOpenings = Math.max(1, parseInt(String(openings), 10) || 1);

    const jobPayload = {
      title: title.trim(),
      slug: jobSlug,
      description: typeof description === 'string' ? description.trim() : '',
      jobType: typeof jobType === 'string' ? jobType : 'full_time',
      location: (location && String(location).trim()) || district || 'Theni',
      district: (district && String(district).trim()) || 'Theni',
      openings: parsedOpenings,
      experience: experience || 'Fresher',
      education: education || 'Any Degree',
      skills: Array.isArray(skills) ? skills.map(s => String(s).trim()).filter(Boolean) : [],
      salaryMin: minSal,
      salaryMax: maxSal,
      salary: salaryDisplay,
      salaryType: normalizedSalaryType,
      isNegotiable: Boolean(isNegotiable),
      benefits: Array.isArray(benefits) ? benefits.map(b => String(b).trim()).filter(Boolean) : [],
      isPremium: false,
      isUrgent: false,
      isWalkIn: Boolean(isWalkIn),
      walkInDate: walkInDate || '',
      walkInTime: walkInTime || '',
      walkInVenue: walkInVenue || location || 'Company Office',
      walkInContactPhone: walkInContactPhone || companyData.phone || '',
      companyId,
      business_id: companyId,
      companyName: companyData.name || 'Company',
      companyLogoUrl: companyData.logoUrl || companyData.logo || '',
      companyDistrict: companyData.district || district || 'Theni',
      deadline: resolvedDeadline,
      application_deadline: resolvedDeadline,
      postedBy: authenticatedUid,
      created_by: authenticatedUid,
      created_by_role: 'employer',
      status: 'pending',
      approvalStatus: 'pending',
      approval_status: 'pending',
      isActive: false, // Inactive until approved by admin
      viewCount: 0,
      applicationsCount: 0,
      idempotencyKey: idempotencyKey || null,
      createdAt: now,
      created_at: now,
      updatedAt: now,
      updated_at: now,
    };

    transaction.create(jobRef, jobPayload);
    transaction.create(db.collection('notifications').doc(`job_review_${jobRef.id}`), {
      userId: 'admin', type: 'system', title: 'New job pending review',
      message: `${jobPayload.title} was submitted for review.`, actionUrl: '/admin/jobs', read: false, createdAt: now,
    });

    return NextResponse.json(
      {
        success: true,
        jobId: jobRef.id,
        slug: jobSlug,
        message: 'Job submitted successfully and queued for admin review.',
        correlationId,
      },
      { status: 200, headers: responseHeaders }
    );
    });
  } catch (error: any) {
    console.error(`[API Create Job ${correlationId}] Uncaught error:`, error?.message || error);
    return NextResponse.json(
      {
        success: false,
        error: 'An unexpected error occurred while creating the job posting.',
        correlationId,
      },
      { status: 500, headers: responseHeaders }
    );
  }
}

export async function GET() {
  return NextResponse.json(
    {
      success: false,
      error: 'Method Not Allowed. Please send a POST request with job details to create a listing.',
    },
    {
      status: 405,
      headers: {
        ...JSON_HEADERS,
        Allow: 'POST, OPTIONS',
      },
    }
  );
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      Allow: 'POST, GET, OPTIONS',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-correlation-id, x-idempotency-key',
      'Access-Control-Max-Age': '86400',
    },
  });
}
