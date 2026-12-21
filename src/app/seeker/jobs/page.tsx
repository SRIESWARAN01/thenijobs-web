import { connection } from 'next/server';
import { getJobsForBrowse } from '@/lib/firebase/firestoreServer';
import JobsBrowseContent from '@/components/jobs/JobsBrowseContent';

export default async function SeekerJobsPage() {
  await connection();
  return <JobsBrowseContent embedded jobs={await getJobsForBrowse()} />;
}
