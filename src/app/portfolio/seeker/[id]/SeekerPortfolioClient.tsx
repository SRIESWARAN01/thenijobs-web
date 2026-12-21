'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import {
  User, MapPin, Briefcase, GraduationCap, Award,
  Globe, Mail, Phone, ExternalLink, Loader2,
  CheckCircle, Star, Languages, Calendar, ChevronRight,
  Share2, Download, Sparkles, Code2, FolderGit2, CheckCircle2,
  Clock, Shield, FileText, Send, Lock, Video, Play,
  Bookmark, Heart, CheckSquare, Layers, FileCode, Sliders,
  ShieldCheck, Smartphone, AlertCircle, QrCode, FileCheck
} from 'lucide-react';
import SeekerIDCard from '@/components/id-card/SeekerIDCard';
import TemplateRenderer from '@/components/portfolio/TemplateRenderer';
import { buildSeekerPortfolioSite } from '@/lib/portfolio/seekerPortfolioAdapter';
import type { PortfolioSite } from '@/lib/types/portfolio';
import VerifiedBadge from '@/components/ui/VerifiedBadge';
import { getSeekerGrowthSlogan } from '@/lib/branding/slogans';
import { safeExternalUrl } from '@/lib/safeUrl';

interface SeekerData {
  name: string;
  email: string;
  phone: string;
  address: string;
  district: string;
  state: string;
  currentRole: string;
  isOpenToWork: boolean;
  /** Opt-in — defaults to false/absent. Only true means this seeker chose to make their
      portfolio publicly viewable at /portfolio/seeker/[id]; never set by a live-preview caller. */
  isPortfolioPublic?: boolean;
  workStatus?: 'open' | 'opportunities' | 'not_looking';
  joiningAvailability?: string;
  photoUrl: string;
  profilePhotoUrl: string;
  gender: string;
  dob: string;
  aboutMe?: string;
  careerObjective?: string;
  expectedSalary?: string;
  jobPreferences?: string[];
  preferredLocations?: string[];
  preferredMode?: string;
  preferredIndustry?: string;
  availability?: string;
  skills: (string | { name: string; level?: string; verified?: boolean; score?: number })[];
  languages: (string | { name: string; proficiency?: string; readWriteSpeak?: string })[];
  education: { id: string; institution: string; degree: string; field: string; year: string; percentage?: string }[];
  experience: { id: string; company: string; role: string; startDate: string; endDate: string; description: string; location?: string }[];
  projects?: { id: string; title: string; description: string; techStack?: string[]; liveUrl?: string; githubUrl?: string; imageUrl?: string; role?: string; duration?: string }[];
  certifications: { id: string; name: string; organization: string; date: string; link: string }[];
  achievements?: { id: string; title: string; organization?: string; date?: string; description?: string }[];
  workSamples?: { id: string; title: string; type: string; url: string; date?: string }[];
  videoIntroUrl?: string;
  privacySettings?: { hidePhone?: boolean; hideEmail?: boolean; hideAddress?: boolean; hideResume?: boolean; hideContact?: boolean };
  verificationBadges?: { mobileVerified?: boolean; emailVerified?: boolean; identityVerified?: boolean; educationVerified?: boolean; skillVerified?: boolean };
  resumeUrl?: string;
  resumeUpdatedDate?: string;
}

export default function SeekerPortfolioClient({ seekerId: seekerIdProp, initialData }: { seekerId?: string; initialData?: SeekerData }) {
  // CRITICAL: read the real id from the URL, not the server prop. vercel.json rewrites any
  // seeker id unknown at the last build (page.tsx's generateStaticParams only pre-builds ids
  // returned by getAllPublicSeekerPortfolioIdsServer() at build time) to the `_fallback` shell,
  // so the prop can be `_fallback` while the browser's own URL carries the real id -- mirrors
  // CompanyProfilePageClient.tsx's exact pattern. Without this, a seeker who makes their
  // portfolio public after the last build gets served "not found" until the next rebuild.
  // Skipped when this component is an embedded live-preview (initialData present, from
  // /seeker/profile's "Live Preview" modal) -- there the URL is the profile editor's own page,
  // not a portfolio URL, and would resolve to the wrong id.
  const pathname = usePathname();
  const urlId = pathname?.split('/').filter(Boolean).pop() || '';
  const seekerId = (!initialData && urlId && urlId !== '_fallback') ? urlId : seekerIdProp;

  const [seeker, setSeeker] = useState<SeekerData | null>(initialData || null);
  const [userName, setUserName] = useState(initialData?.name || '');
  const [loading, setLoading] = useState(!initialData);
  const [notFound, setNotFound] = useState(false);
  const [showFullAbout, setShowFullAbout] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [activeView, setActiveView] = useState<'portfolio' | 'idcard'>('portfolio');
  const [showVideoModal, setShowVideoModal] = useState(false);
  const [hrShortlisted, setHrShortlisted] = useState(false);
  const [hrNote, setHrNote] = useState('');
  const [portfolioSite, setPortfolioSite] = useState<PortfolioSite | null>(null);

  useEffect(() => {
    if (initialData) {
      setSeeker(initialData);
      setUserName(initialData.name || '');
      const synthesized = buildSeekerPortfolioSite({
        userId: seekerId || 'preview-seeker',
        name: initialData.name,
        headline: initialData.currentRole,
        currentRole: initialData.currentRole,
        bio: initialData.aboutMe || initialData.careerObjective,
        email: initialData.email,
        phone: initialData.phone,
        address: initialData.address,
        district: initialData.district,
        state: initialData.state,
        photoUrl: initialData.photoUrl || initialData.profilePhotoUrl,
        resumeUrl: initialData.resumeUrl,
        isOpenToWork: initialData.isOpenToWork,
        isPortfolioPublic: initialData.isPortfolioPublic ?? true,
        skills: initialData.skills,
        languages: initialData.languages,
        education: initialData.education,
        experience: initialData.experience,
        projects: initialData.projects,
        certifications: initialData.certifications,
        achievements: initialData.achievements,
        portfolioLinks: (initialData.workSamples || []).map(w => w.url),
        privacySettings: initialData.privacySettings,
      });
      setPortfolioSite(synthesized);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    async function fetchData() {
      if (!seekerId) return;
      try {
        setLoading(true);
        setNotFound(false);
        const response = await fetch(`/api/profile/public/${encodeURIComponent(seekerId)}`, {
          cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) {
          setNotFound(true);
          setLoading(false);
          return;
        }

        const profileData = await response.json() as SeekerData;
        if (controller.signal.aborted) return;

        // Privacy gate — only the seeker's own opt-in makes this page public. A visitor
        // (no initialData, i.e. not the owner's own live-preview) sees the same "not
        // found" state for a private profile as for a nonexistent one, so a private
        // portfolio's existence isn't distinguishable from the outside.
        if (!profileData.isPortfolioPublic) {
          setNotFound(true);
          setLoading(false);
          return;
        }

        setSeeker(profileData);
        // RULES-1: users/{uid} is readable only by its owner and admins; the public name comes
        // from the seeker profile (written by the seeker on their profile page).
        setUserName((profileData as any).name || (profileData as any).displayName || '');

        const synthesized = buildSeekerPortfolioSite({
            userId: seekerId,
            name: profileData.name || (profileData as any).displayName || '',
            headline: profileData.currentRole,
            currentRole: profileData.currentRole,
            bio: profileData.aboutMe || profileData.careerObjective,
            email: profileData.email,
            phone: profileData.phone,
            address: profileData.address,
            district: profileData.district,
            state: profileData.state,
            photoUrl: profileData.photoUrl || profileData.profilePhotoUrl,
            resumeUrl: profileData.resumeUrl,
            isOpenToWork: profileData.isOpenToWork,
            isPortfolioPublic: true,
            skills: profileData.skills,
            languages: profileData.languages,
            education: profileData.education,
            experience: profileData.experience,
            projects: profileData.projects,
            certifications: profileData.certifications,
            achievements: profileData.achievements,
            portfolioLinks: (profileData.workSamples || []).map(w => w.url),
            privacySettings: profileData.privacySettings,
        });
        setPortfolioSite(synthesized);
      } catch (err) {
        if (!controller.signal.aborted) setNotFound(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    void fetchData();
    return () => controller.abort();
  }, [seekerId, initialData]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC]">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="animate-spin text-blue-600" size={32} />
          <p className="text-sm text-gray-500 font-medium">Loading candidate digital portfolio...</p>
        </div>
      </div>
    );
  }

  if (notFound || !seeker) {
    return (
      <main className="min-h-screen flex items-center justify-center px-6 text-center bg-[#F8FAFC]">
        <div className="max-w-md">
          <div className="w-16 h-16 rounded-2xl bg-gray-100 flex items-center justify-center mx-auto mb-4 text-gray-400">
            <User size={28} />
          </div>
          <h1 className="text-xl font-bold text-gray-900 font-sans">Profile Not Found</h1>
          <p className="mt-2 text-sm text-gray-500">
            This candidate portfolio is not available or hasn&apos;t been published yet.
          </p>
          <Link href="/" className="mt-5 inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 transition-all shadow-sm">
            Return to THENIJOBS
          </Link>
        </div>
      </main>
    );
  }

  const name = seeker.name || userName || 'Job Seeker';
  const photoUrl = seeker.profilePhotoUrl || seeker.photoUrl || '';
  const initials = name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
  const rawSkills = seeker.skills || [];
  const rawLanguages = seeker.languages || [];
  const education = seeker.education || [];
  const experience = seeker.experience || [];
  const projects = seeker.projects || [];
  const certifications = seeker.certifications || [];
  const achievements = seeker.achievements || [];
  const workSamples = seeker.workSamples || [];
  const district = seeker.district || 'Theni';
  const state = seeker.state || 'Tamil Nadu';
  const currentRole = seeker.currentRole || (experience[0]?.role) || 'Professional Candidate';
  const workStatus = seeker.workStatus || (seeker.isOpenToWork !== false ? 'open' : 'opportunities');
  const tnjId = `TNJ-S-${(seekerId || 'UNKNOWN').slice(0, 6).toUpperCase()}`;

  const isFresher = experience.length === 0;
  const summaryText = seeker.aboutMe || seeker.careerObjective || (isFresher
    ? `Motivated and enthusiastic candidate seeking career opportunities in ${district}, Tamil Nadu. Equipped with modern skills and ready to contribute to business growth.`
    : `Experienced ${currentRole} with proven expertise in building solutions and driving outcomes in ${district}, Tamil Nadu.`);

  // Calculate Profile Strength (0-100%)
  const strengthItems = [
    { label: 'Profile Photo', done: !!photoUrl, weight: 15 },
    { label: 'About / Objective', done: !!(seeker.aboutMe || seeker.careerObjective), weight: 15 },
    { label: 'Skills Added', done: rawSkills.length > 0, weight: 20 },
    { label: 'Experience / Projects', done: experience.length > 0 || projects.length > 0, weight: 20 },
    { label: 'Education', done: education.length > 0, weight: 15 },
    { label: 'Resume Uploaded', done: !!seeker.resumeUrl, weight: 15 },
  ];
  const profileStrength = strengthItems.reduce((acc, curr) => acc + (curr.done ? curr.weight : 0), 0);

  const handleShare = () => {
    if (navigator.share) {
      navigator.share({ title: `${name} - Candidate Portfolio`, url: window.location.href });
    } else {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-gray-900 font-sans pb-24">

      {/* Top Fixed View Selector (Portfolio vs Digital ID Card) */}
      <div className="bg-white border-b border-gray-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-2xl mx-auto px-4 py-2 flex items-center justify-between">
          <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-2xl">
            <button
              onClick={() => setActiveView('portfolio')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                activeView === 'portfolio' ? 'bg-white text-blue-700 shadow-xs' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Candidate Portfolio
            </button>
            <button
              onClick={() => setActiveView('idcard')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1 ${
                activeView === 'idcard' ? 'bg-white text-blue-700 shadow-xs' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <QrCode size={13} /> Digital ID Card
            </button>
          </div>

          <button
            onClick={handleShare}
            className="p-2 rounded-xl text-gray-600 hover:bg-gray-100 transition-colors"
            title="Share Profile"
          >
            <Share2 size={16} />
          </button>
        </div>
      </div>

      {activeView === 'idcard' ? (
        <div className="max-w-md mx-auto px-4 py-8">
          <SeekerIDCard
            seeker={{
              uid: seekerId || 'demo',
              name,
              // PRIV-1: this ID card renders on the public portfolio page — no working opt-in
              // exists yet for a visitor-facing contact share, so phone/email/address are never
              // passed here regardless of what the profile document holds.
              profilePhotoUrl: photoUrl,
              district,
              state,
              skills: rawSkills.map(s => (typeof s === 'string' ? s : s.name)),
              currentRole,
              experience: experience.map(e => ({ company: e.company, role: e.role })),
              education: education.map(e => ({ degree: e.degree, institution: e.institution })),
            }}
          />
        </div>
      ) : (
        portfolioSite ? (
          <TemplateRenderer site={portfolioSite} isPreview={false} />
        ) : (
          <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3">
            <Loader2 className="animate-spin text-blue-600" size={32} />
            <p className="text-sm text-gray-500 font-medium">Loading candidate portfolio...</p>
          </div>
        )
      )}
            {/* Video Intro Modal */}
      {showVideoModal && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4" onClick={() => setShowVideoModal(false)}>
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 text-center" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                <Video size={16} className="text-blue-600" /> {name}&apos;s Video Introduction
              </h3>
              <button onClick={() => setShowVideoModal(false)} className="text-gray-400 hover:text-gray-600 text-lg font-bold">×</button>
            </div>
            <div className="aspect-video bg-gray-900 rounded-2xl flex items-center justify-center text-white relative overflow-hidden">
              <Video size={48} className="opacity-40" />
              <p className="absolute bottom-4 text-xs text-gray-300">Video Intro Stream Ready</p>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
