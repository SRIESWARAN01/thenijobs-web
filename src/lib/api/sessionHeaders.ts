import { auth } from '@/lib/firebase/config';

export async function sessionHeaders(): Promise<Record<string, string>> {
  if (!auth.currentUser) throw new Error('Please sign in again to continue.');
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${await auth.currentUser.getIdToken()}`,
  };
}
