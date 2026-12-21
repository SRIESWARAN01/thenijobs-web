import { getStorage } from 'firebase-admin/storage';
import { getAdminApp } from '@/lib/firebase/firebaseAdmin';

export const RESUME_LIMIT_BYTES = 4 * 1024 * 1024;
export const resumePath = (uid: string, id: string) => `privateResumes/${uid}/${id}.pdf`;
export const resumeUrl = (uid: string, id: string) => `/api/resumes/${encodeURIComponent(uid)}/${id}`;

export function resumeBucket() {
  const app = getAdminApp();
  const project = app.options.projectId;
  const bucket = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
  if (!bucket || (bucket !== `${project}.appspot.com` && bucket !== `${project}.firebasestorage.app`)) {
    throw new Error('Firebase Storage bucket and project do not match.');
  }
  return getStorage(app).bucket(bucket);
}
