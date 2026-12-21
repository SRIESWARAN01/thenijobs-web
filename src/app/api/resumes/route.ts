import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAdminFirestore } from '@/lib/firebase/firebaseAdmin';
import { verifySession } from '@/lib/api/session';
import { isBillingAccountBlocked } from '@/lib/business/companyAccess';
import { resumeBucket, resumePath, resumeUrl, RESUME_LIMIT_BYTES } from '@/lib/firebase/resumeStorage';

export async function POST(request: Request) {
  const session = await verifySession(request);
  if (!session.authorized) return session.response;
  const uid = session.uid;
  const user = (await getAdminFirestore().collection('users').doc(uid).get()).data();
  if (!user || user.role !== 'job_seeker' || isBillingAccountBlocked(user)) {
    return NextResponse.json({ error: 'A job seeker account is required.' }, { status: 403 });
  }
  if (request.headers.get('content-type') !== 'application/pdf') {
    return NextResponse.json({ error: 'Upload a PDF document.' }, { status: 415 });
  }
  if (!request.body || Number(request.headers.get('content-length')) > RESUME_LIMIT_BYTES) {
    return NextResponse.json({ error: 'PDFs must be 4 MB or smaller.' }, { status: 413 });
  }

  const reader = request.body.getReader();
  let length = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.length;
      if (length > RESUME_LIMIT_BYTES) {
        await reader.cancel();
        return NextResponse.json({ error: 'PDFs must be 4 MB or smaller.' }, { status: 413 });
      }
      chunks.push(chunk.value);
    }
    const bytes = Buffer.concat(chunks, length);
    if (!/^%PDF-\d\.\d/.test(bytes.toString('ascii', 0, 8))) {
      return NextResponse.json({ error: 'The file is not a supported PDF.' }, { status: 415 });
    }
    const id = randomUUID();
    const path = resumePath(uid, id);
    const file = resumeBucket().file(path);
    const name = (request.headers.get('x-resume-name') || 'Resume.pdf').slice(0, 300);
    let decodedName = 'Resume.pdf';
    try { decodedName = decodeURIComponent(name).replace(/[/\\\u0000-\u001f\u007f]/g, '').slice(0, 180) || decodedName; } catch {}
    const db = getAdminFirestore();
    const profile = db.collection('seekerProfiles').doc(uid);
    await file.save(bytes, { resumable: false, metadata: { contentType: 'application/pdf', cacheControl: 'private, no-store' } });
    try {
      await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(profile);
        const current = snapshot.data();
        const resumes = Array.isArray(current?.resumes) ? current.resumes : [];
        if (resumes.length >= 20) throw new Error('Resume limit reached.');
        transaction.set(profile, {
          ...(snapshot.exists ? {} : { isPortfolioPublic: false }),
          resumes: [...resumes, {
            id, name: decodedName, storagePath: path, url: resumeUrl(uid, id), format: 'PDF',
            size: `${Math.ceil(length / 1024)} KB`, isDefault: resumes.length === 0,
            uploadDate: new Date().toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }),
          }],
          updatedAt: new Date(),
        }, { merge: true });
      });
    } catch (error) {
      await file.delete({ ignoreNotFound: true }).catch(() => console.warn('[Resume] Orphaned upload requires cleanup.'));
      if (error instanceof Error && error.message === 'Resume limit reached.') {
        return NextResponse.json({ error: 'You can store up to 20 resumes.' }, { status: 409 });
      }
      throw error;
    }
    return NextResponse.json({ success: true, id }, { status: 201 });
  } catch (error) {
    console.error('[Resume] Upload failed', error);
    return NextResponse.json({ error: 'Could not upload this resume. Please retry.' }, { status: 503 });
  } finally {
    reader.releaseLock();
  }
}
