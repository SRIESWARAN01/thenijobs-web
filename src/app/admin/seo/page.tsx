'use client';

import { useMemo, useState } from 'react';
import { Copy, ExternalLink, Globe, RefreshCw } from 'lucide-react';
import { Button, DataTable, PageHeader, PageShell, Pill, type Column } from '@/components/dashboard';
import { useToast } from '@/contexts/ToastContext';
import { useCollection } from '@/hooks/useFirestore';
import type { CompanyDocument, JobDocument } from '@/lib/seo/publicData';
import { auditListings, pageTypes, type ListingCheck, type PageType, type PortfolioListing } from '@/lib/seo/listingAudit';

const columns: Column<ListingCheck>[] = [
  {
    key: 'title', header: 'Page', card: 'title', sortValue: row => row.title,
    render: row => <div className="max-w-sm break-words">
      <p className="font-semibold text-slate-900">{row.title}</p>
      <p className="text-xs capitalize text-slate-600">{row.context}</p>
    </div>,
  },
  {
    key: 'url', header: 'Sitemap eligibility', sortValue: row => Number(!!row.url),
    render: row => <Pill tone={row.url ? 'success' : 'neutral'} dot>{row.url ? 'Eligible' : 'Excluded'}</Pill>,
  },
  { key: 'note', header: 'Local check', sortValue: row => row.note, render: row => row.note },
];

export default function AdminSeoManagementPage() {
  const toast = useToast();
  const [tab, setTab] = useState<PageType>('Companies');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const companies = useCollection<CompanyDocument>('companies');
  const jobs = useCollection<JobDocument>('jobs');
  const portfolios = useCollection<PortfolioListing>('portfolioSites');
  const sources = [companies, jobs, portfolios];
  const loading = sources.some(source => source.loading);
  const failed = sources.some(source => source.error);
  const rows = useMemo(() => auditListings(companies.data, jobs.data, portfolios.data),
    [companies.data, jobs.data, portfolios.data]);
  const visible = rows.filter(row => row.type === tab && (filter === 'all' || !!row.url === (filter === 'eligible')) &&
    [row.title, row.context, row.url, row.note].join(' ').toLowerCase().includes(query.trim().toLowerCase()));

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Canonical URL copied');
    } catch {
      toast.error('Could not copy the URL. Open the page to copy it from your browser.');
    }
  }

  return (
    <PageShell>
      <PageHeader
        title="Search visibility"
        description="Review sitemap eligibility and Google Jobs fields across all plans."
        breadcrumbs={[{ label: 'Admin', href: '/admin/dashboard' }, { label: 'SEO' }]}
        actions={<Button variant="secondary" onClick={() => sources.forEach(source => source.refresh())}>
          <RefreshCw size={15} /> Refresh
        </Button>}
      />
      <div className="rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm leading-6 text-blue-950">
        These checks use THENIJOBS records. Google determines which pages it indexes and how they rank.
        Use URL Inspection for a page and the Performance report for clicks, impressions and average position.
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-semibold">
          <a href="/sitemap.xml" target="_blank" rel="noopener noreferrer" className="underline">Open sitemap</a>
          <a href="https://search.google.com/search-console" target="_blank" rel="noopener noreferrer" className="underline">
            Google Search Console
          </a>
          <a href="https://search.google.com/test/rich-results" target="_blank" rel="noopener noreferrer" className="underline">
            Rich Results Test
          </a>
        </div>
      </div>
      {failed ? <p role="alert" className="text-sm text-rose-700">Some listings could not be loaded. Refresh to retry.</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {pageTypes.map(type => {
              const list = rows.filter(row => row.type === type);
              return <button key={type} type="button" aria-pressed={tab === type}
                onClick={() => { setTab(type); setQuery(''); setFilter('all'); }}
                className={`rounded-2xl border p-4 text-left ${tab === type ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-white'}`}>
                <span className="block text-sm font-semibold text-slate-700">{type}</span>
                <span className="mt-1 block text-xl font-bold tabular-nums text-slate-950">
                  {loading ? '…' : `${list.filter(row => row.url).length} / ${list.length}`}
                </span>
                <span className="text-xs text-slate-600">Eligible / reviewed</span>
              </button>;
            })}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input type="search" value={query} onChange={event => setQuery(event.target.value)}
              placeholder={`Search ${tab.toLowerCase()}, names or plans`} aria-label={`Search ${tab.toLowerCase()}`}
              className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm" />
            <select value={filter} onChange={event => setFilter(event.target.value)} aria-label="Sitemap eligibility"
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="all">All records</option><option value="eligible">Eligible</option><option value="excluded">Excluded</option>
            </select>
          </div>
          {tab === 'Marketplace' && <p className="text-xs text-slate-600">Includes public products and services from verified companies.</p>}
          <DataTable key={tab} label={`${tab} search visibility`} columns={columns} rows={visible} getRowId={row => row.id}
            loading={loading} emptyIcon={Globe} emptyTitle="No matching pages" emptyDescription="Check the search and eligibility filters."
            rowActions={row => row.url ? (
              <>
                <button type="button" onClick={() => copyUrl(row.url!)} title="Copy canonical URL" aria-label={`Copy URL for ${row.title}`}
                  className="rounded-lg p-2 text-slate-700 hover:bg-slate-100"><Copy size={16} /></button>
                <a href={row.url} target="_blank" rel="noopener noreferrer" title={row.url} aria-label={`Open ${row.title}`}
                  className="rounded-lg p-2 text-blue-700 hover:bg-blue-50"><ExternalLink size={16} /></a>
              </>
            ) : null}
          />
        </>
      )}
    </PageShell>
  );
}
