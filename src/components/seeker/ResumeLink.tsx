'use client';

import { useState, type ReactNode } from 'react';
import { sessionHeaders } from '@/lib/api/sessionHeaders';
import { safeExternalUrl } from '@/lib/safeUrl';
import { useToast } from '@/contexts/ToastContext';

export function ResumeLink({ url, applicationId, className, title, children }: {
  url?: string;
  applicationId?: string;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  if (!url || url === '#') return null;
  if (!/^\/api\/resumes\/[^/?#]+\/[a-f0-9-]{36}$/.test(url)) {
    const externalUrl = safeExternalUrl(url);
    return externalUrl ? <a href={externalUrl} className={className} title={title} target="_blank" rel="noopener noreferrer">{children}</a> : null;
  }

  return (
    <button type="button" disabled={loading} className={className} title={title} aria-label={title}
      onClick={async () => {
        setLoading(true);
        try {
          const query = applicationId ? `?applicationId=${encodeURIComponent(applicationId)}` : '';
          const response = await fetch(`${url}${query}`, { headers: await sessionHeaders(), cache: 'no-store' });
          if (!response.ok) throw new Error('The resume is no longer available or you do not have access.');
          const blobUrl = URL.createObjectURL(await response.blob());
          const link = document.createElement('a');
          link.href = blobUrl;
          link.download = 'Resume.pdf';
          document.body.appendChild(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
        } catch (error) {
          toast.error(error instanceof Error ? error.message : 'Could not download the resume.');
        } finally {
          setLoading(false);
        }
      }}
    >{children}</button>
  );
}
