import { connection } from 'next/server';
import { getCompaniesForBrowse } from '@/lib/firebase/firestoreServer';
import BusinessesBrowseContent from '@/components/businesses/BusinessesBrowseContent';

export default async function SeekerCompaniesPage() {
  await connection();
  return <BusinessesBrowseContent embedded businesses={await getCompaniesForBrowse()} />;
}
