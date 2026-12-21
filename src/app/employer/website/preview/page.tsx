import { Suspense } from 'react';
import Preview from './Preview';

export const metadata = {
  title: 'Private company preview | THENIJOBS',
  robots: { index: false, follow: false }, alternates: { canonical: null },
};

export default function CompanyPreviewPage() {
  return <Suspense fallback={<p>Loading preview…</p>}><Preview /></Suspense>;
}
