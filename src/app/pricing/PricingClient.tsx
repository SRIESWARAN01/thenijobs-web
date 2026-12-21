'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Check, X, Zap, ArrowRight, ChevronDown, ChevronUp,
  Shield, Star, Crown, Building2, Lock, PhoneCall, BadgeCheck, CreditCard, Sparkles, CheckCircle2, Loader2
} from 'lucide-react';
import Header from '@/components/navigation/Header';
import BottomNav from '@/components/navigation/BottomNav';
import { FREE_TRIAL_DURATION_DAYS, FREE_TRIAL_NAME, type FeatureMatrixRow } from '@/lib/constants';
import type { SubscriptionPlan } from '@/lib/types';
import { useAuth } from '@/hooks/useAuth';
import { useReferral } from '@/hooks/useReferral';
import { useCollection } from '@/hooks/useFirestore';
import { where } from 'firebase/firestore';
import PaymentCheckoutModal, { PlanDetails } from '@/components/payment/PaymentCheckoutModal';
import { sessionHeaders } from '@/lib/api/sessionHeaders';
import { safeParseResponse } from '@/lib/api/safeResponse';

const PLAN_ICONS: Record<string, typeof Shield> = {
  Shield,
  Star,
  Crown,
  Building2,
};

// Strips the leading emoji glyph off constants.ts badge strings (e.g. "🥈 Silver Verified")
const stripBadgeEmoji = (badge?: string) => badge?.replace(/^\S+\s*/, '').trim() ?? '';

const WHY_US = [
  {
    icon: Shield,
    title: 'Verified & Trusted',
    desc: 'Paid plan members receive official verification badge eligibility once business credentials are confirmed by admin review.',
  },
  {
    icon: CreditCard,
    title: 'Simple Annual Billing',
    desc: 'One annual payment with manual renewal. No hidden fees, surprise charges, or forced recurring credit card debits.',
  },
  {
    icon: Zap,
    title: 'Payment verification',
    desc: 'We confirm payment with Razorpay. Your business also needs approval before you can publish jobs.',
  },
];

const TRUST_CHIPS = [
  { icon: Lock, label: 'Secure Payments' },
  { icon: Zap, label: 'Annual Plans' },
  { icon: PhoneCall, label: 'Local Theni Support' },
  { icon: BadgeCheck, label: 'Upgrade Anytime' },
];

const FAQS = [
  {
    q: 'Can a business on any plan appear in Google Search?',
    a: 'Yes. Every plan, including a free trial, allows verified public company profiles and approved, open jobs to appear in our sitemap. Google decides which pages it indexes and where they rank. Private listings and pages that opt out are excluded.',
  },
  {
    q: 'Can I upgrade or downgrade anytime?',
    a: 'Manage upgrades and renewals from your Employer Billing dashboard. Annual plans renew manually. If you choose a lower tier at renewal, its limits apply to new listings.',
  },
  {
    q: 'What payment options are available?',
    a: 'Razorpay shows the available payment methods, such as UPI, cards and net banking, at checkout. We verify your payment before activating paid benefits.',
  },
];

export default function PricingClient({ plans, featureMatrix }: {
  plans: SubscriptionPlan[]; featureMatrix: FeatureMatrixRow[];
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const { referralCode } = useReferral();
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PlanDetails | null>(null);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);

  // Fetch employer's company details to link subscription directly to company
  const { data: companies } = useCollection<any>('companies', [
    where('ownerId', '==', user?.uid || '')
  ], { skip: !user?.uid });

  const company = companies?.[0];
  const [trialLoading, setTrialLoading] = useState(false);

  const isTrialActive = user?.subscriptionStatus === 'trial' || (user as any)?.accountStatus === 'trial_active';
  const hasUsedTrial = (user as any)?.hasUsedFreeTrial;

  const handleRequestTrial = async () => {
    if (!user) {
      router.push('/register?role=business_owner&trial=true');
      return;
    }

    if (isTrialActive) {
      router.push('/employer/dashboard');
      return;
    }

    if (hasUsedTrial) {
      const el = document.getElementById('pricing-cards');
      if (el) el.scrollIntoView({ behavior: 'smooth' });
      return;
    }

    setTrialLoading(true);
    try {
      const res = await fetch('/api/subscription/request-trial', {
        method: 'POST',
        headers: await sessionHeaders(),
        body: JSON.stringify({
          companyId: company?.id,
        }),
      });
      const parsed = await safeParseResponse<{ success?: boolean; error?: string }>(res);
      if (!parsed.ok || (parsed.data && parsed.data.success === false)) {
        alert(parsed.error || parsed.data?.error || 'Failed to request free trial.');
        return;
      }
      router.push('/employer/dashboard');
    } catch (err: any) {
      alert(err.message || 'Error submitting trial request.');
    } finally {
      setTrialLoading(false);
    }
  };

  // Auto-launch checkout if plan was preserved during login redirect
  useEffect(() => {
    const planParam = searchParams.get('plan');
    if (planParam && user) {
      const target = plans.find(p => p.slug === planParam.toLowerCase() && p.price > 0);
      if (target) {
        setSelectedPlan({
          name: target.name,
          slug: target.slug,
          price: target.price,
          dailyEquivalent: target.dailyEquivalent,
          monthlyEquivalent: target.monthlyEquivalent,
          features: target.features,
          badge: target.badge,
        });
        setIsCheckoutOpen(true);
      }
    }
  }, [searchParams, user, plans]);

  const handleSelectPlan = (plan: SubscriptionPlan) => {
    if (!user) {
      // Preserve selected plan during login redirect
      const targetUrl = `/pricing?plan=${encodeURIComponent(plan.slug)}`;
      router.push(`/login?redirect=${encodeURIComponent(targetUrl)}`);
      return;
    }

    setSelectedPlan({
      name: plan.name,
      slug: plan.slug,
      price: plan.price,
      dailyEquivalent: plan.dailyEquivalent,
      monthlyEquivalent: plan.monthlyEquivalent,
      features: plan.features,
      badge: plan.badge,
    });
    setIsCheckoutOpen(true);
  };

  const firstPlan = plans.reduce<SubscriptionPlan | undefined>(
    (lowest, plan) => !lowest || plan.price < lowest.price ? plan : lowest, undefined,
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-gray-900 font-sans pb-24 lg:pb-16" style={{ fontFamily: "'Inter', sans-serif" }}>
      <Header />

      {/* Hero Section */}
      <section className="relative isolate overflow-hidden pt-[clamp(1.5rem,4.5dvh,3rem)] pb-[clamp(3rem,8dvh,5rem)] px-4">
        <div className="absolute inset-0 -z-10" style={{ background: 'linear-gradient(160deg, #2563EB 0%, #1D4ED8 55%, #4338CA 100%)' }} aria-hidden />
        <div className="absolute inset-0 -z-10 opacity-40" style={{
          backgroundImage: 'radial-gradient(circle at 15% 20%, rgba(255,255,255,0.12) 0%, transparent 45%), radial-gradient(circle at 85% 80%, rgba(16,185,129,0.18) 0%, transparent 50%)'
        }} aria-hidden />

        <div className="max-w-3xl mx-auto text-center">
          <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 text-white text-xs font-bold border border-white/20 backdrop-blur-sm">
            <Zap size={13} className="text-amber-300" fill="currentColor" fillOpacity={0.3} strokeWidth={2.25} />
            Affordable Annual Plans for Local Businesses
          </span>
          <h1 className="mt-4 text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white" style={{ fontFamily: "'Poppins', sans-serif" }}>
            Employer plans and pricing
          </h1>
          <p className="mt-3 text-blue-100 text-sm sm:text-base max-w-xl mx-auto leading-relaxed">
            Grow your company with local job postings, digital ID cards, verified portfolios, and recruitment tools in Theni &amp; Tamil Nadu.
          </p>

          {/* Trust chips */}
          <div className="mt-6 flex items-center gap-2 overflow-x-auto no-scrollbar justify-start sm:justify-center -mx-4 px-4 sm:mx-0 sm:px-0">
            {TRUST_CHIPS.map(({ icon: Icon, label }) => (
              <span key={label} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 border border-white/15 text-white text-xs font-semibold whitespace-nowrap">
                <Icon size={13} strokeWidth={2.25} />
                {label}
              </span>
            ))}
          </div>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 -mt-8 sm:-mt-10 relative z-10">
        {referralCode && (
          <div className="max-w-xl mx-auto mb-6 p-3 rounded-2xl bg-white/90 backdrop-blur-md border border-emerald-300 shadow-md text-emerald-900 text-xs font-semibold flex items-center justify-between gap-3 animate-fade-in">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Partner Onboarding Referral Active: <strong className="font-mono text-emerald-950 font-bold">{referralCode}</strong></span>
            </div>
            <span className="bg-emerald-100 text-emerald-800 text-[10px] uppercase font-extrabold px-2 py-0.5 rounded-full">
              Partner Benefits Applied
            </span>
          </div>
        )}

        {/* Registration Welcome Banner */}
        {searchParams.get('registered') === 'true' && (
          <div className="max-w-4xl mx-auto mb-6 p-4 rounded-2xl bg-blue-600 text-white shadow-lg flex items-center justify-between gap-4 animate-in fade-in">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <CheckCircle2 size={22} className="text-white" />
              </div>
              <div>
                <h4 className="font-bold text-sm">Welcome to THENIJOBS! Account Created</h4>
                <p className="text-xs text-blue-100 mt-0.5">Choose an annual plan or request our {FREE_TRIAL_DURATION_DAYS}-day free trial.</p>
              </div>
            </div>
          </div>
        )}

        <div id="free-trial" className="max-w-4xl mx-auto mb-8 bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/10 border-2 border-amber-400/40 rounded-3xl p-5 sm:p-6 shadow-sm flex flex-col md:flex-row items-center justify-between gap-5">
          <div className="flex items-start gap-4 text-left">
            <div className="w-12 h-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-md">
              <Sparkles size={24} />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-extrabold uppercase tracking-wider mb-1">
                {FREE_TRIAL_NAME}
              </div>
              <h2 className="text-base sm:text-lg font-bold text-gray-900">
                Try THENIJOBS free for {FREE_TRIAL_DURATION_DAYS} days
              </h2>
              <p className="text-xs text-gray-600 mt-1 max-w-xl leading-relaxed">
                Create your company profile and try employer tools without upfront payment. Your business must be approved before posting jobs.
              </p>
              <div className="flex flex-wrap items-center gap-3 mt-2 text-[11px] text-gray-500 font-medium">
                <Link className="font-semibold text-blue-800 underline" href="/businesses">See verified businesses</Link>
                <Link className="font-semibold text-blue-800 underline" href="/jobs">Browse open jobs</Link>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleRequestTrial}
            disabled={trialLoading}
            className="w-full md:w-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-amber-600 text-white font-bold text-xs sm:text-sm hover:from-amber-600 hover:to-amber-700 transition-all shadow-md shadow-amber-500/20 whitespace-nowrap flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {trialLoading ? (
              <Loader2 size={16} className="animate-spin" />
            ) : isTrialActive ? (
              <CheckCircle2 size={16} />
            ) : (
              <Zap size={16} />
            )}
            <span>
              {isTrialActive
                ? 'Trial Active (Go to Dashboard)'
                : hasUsedTrial
                ? 'Trial Completed (Select Plan Below)'
                : `Request ${FREE_TRIAL_NAME}`}
            </span>
          </button>
        </div>

        {/* Active plans from the same catalog used for checkout */}
        <div id="pricing-cards" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {!plans.length && <p className="col-span-full text-center text-slate-700">Annual plans are currently unavailable.</p>}
          {plans.map((plan) => {
            const isRecommended = plan.recommended;
            const isEnterprise = plan.slug === 'enterprise';
            const BadgeIcon = PLAN_ICONS[plan.icon] ?? Shield;
            const badgeText = stripBadgeEmoji(plan.badge);

            return (
              <div
                key={plan.slug}
                id={`plan-${plan.slug}`}
                className={`bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-6 border transition-all flex flex-col justify-between relative ${
                  isRecommended
                    ? 'border-blue-600 ring-2 ring-blue-600/25 shadow-lg lg:-translate-y-2'
                    : isEnterprise
                    ? 'border-purple-300 shadow-md hover:shadow-lg hover:border-purple-400'
                    : 'border-gray-200 shadow-sm hover:shadow-md hover:border-gray-300'
                }`}
              >
                {/* Header Tag / Badge */}
                {isRecommended ? (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] font-extrabold shadow-sm bg-blue-600 text-white uppercase tracking-wider">
                      <Star size={11} fill="currentColor" />
                      RECOMMENDED
                    </span>
                  </div>
                ) : isEnterprise ? (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] font-extrabold shadow-sm bg-gradient-to-r from-purple-700 to-indigo-700 text-white uppercase tracking-wider">
                      <Building2 size={11} />
                      ENTERPRISE
                    </span>
                  </div>
                ) : badgeText ? (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[10px] font-extrabold shadow-sm bg-slate-800 text-white">
                      <BadgeIcon size={11} fill="currentColor" fillOpacity={0.3} strokeWidth={2.25} />
                      {badgeText}
                    </span>
                  </div>
                ) : null}

                <div className="space-y-3">
                  <div className="text-center pt-1">
                    <h2 className="text-lg font-bold text-gray-900" style={{ fontFamily: "'Poppins', sans-serif" }}>
                      {plan.name}
                    </h2>
                    <p className="text-[11px] text-gray-500 mt-0.5 min-h-[32px]">{plan.bestFor}</p>
                  </div>

                  {/* Price breakdown */}
                  <div className={`text-center py-3 rounded-2xl border ${
                    isRecommended
                      ? 'bg-blue-50/70 border-blue-100'
                      : isEnterprise
                      ? 'bg-purple-50/60 border-purple-100'
                      : 'bg-gray-50 border-gray-100'
                  }`}>
                    <div className="text-2xl sm:text-3xl font-extrabold text-gray-900">
                      ₹{plan.price.toLocaleString('en-IN')}
                      <span className="text-xs text-gray-400 font-normal"> /year</span>
                    </div>

                    <div className="text-[11px] font-semibold text-emerald-600 mt-0.5">
                      ~₹{plan.dailyEquivalent}/day <span className="text-gray-400 font-normal">(₹{plan.monthlyEquivalent}/mo)</span>
                    </div>
                    <div className="text-[10px] text-gray-400 mt-0.5">Billed annually</div>
                  </div>

                  {/* Verification Badge Preview */}
                  <div className="text-center py-1.5 px-2 bg-slate-50 rounded-xl border border-slate-100 text-[11px] font-semibold text-slate-700 flex items-center justify-center gap-1">
                    <span>Badge:</span>
                    <strong className="text-slate-900">{plan.badge}</strong>
                  </div>

                  {/* Features list */}
                  <ul className="space-y-2 text-xs text-gray-600 pt-2">
                    {plan.features.map((feature, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <Check size={14} className="text-emerald-600 shrink-0 mt-0.5" strokeWidth={2.5} />
                        <span className="leading-tight">{feature}</span>
                      </li>
                    ))}
                  </ul>

                  {plan.notIncluded && plan.notIncluded.length > 0 && (
                    <div className="pt-2 border-t border-gray-100/80">
                      <p className="text-[11px] text-gray-400 font-medium flex items-center gap-1">
                        <X size={11} className="shrink-0 text-gray-300" strokeWidth={2.5} />
                        +{plan.notIncluded.length} more features on higher tiers
                      </p>
                    </div>
                  )}
                </div>

                <div className="pt-5 mt-4 border-t border-gray-100">
                  <button
                    type="button"
                    onClick={() => handleSelectPlan(plan)}
                    className={`w-full inline-flex items-center justify-center gap-1.5 py-3 rounded-xl text-xs font-bold text-center transition-all cursor-pointer ${
                      isRecommended
                        ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-md hover:shadow-blue-500/25'
                        : isEnterprise
                        ? 'bg-gradient-to-r from-purple-700 to-indigo-700 text-white hover:opacity-95 shadow-md'
                        : 'bg-gray-100 text-gray-800 hover:bg-gray-200'
                    }`}
                  >
                    {`Select ${plan.name}`}
                    <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Feature Comparison Matrix Table */}
        {plans.length > 0 && (
        <div id="comparison-matrix" className="mt-14 bg-white rounded-2xl sm:rounded-3xl border border-gray-200 p-4 sm:p-6 shadow-sm">
          <div className="text-center max-w-2xl mx-auto mb-6">
            <h2 className="text-xl font-bold text-gray-900" style={{ fontFamily: "'Poppins', sans-serif" }}>
              Compare employer plans
            </h2>
            <p className="text-xs text-gray-500 mt-1">
              Compare posting limits and features for each annual plan.
            </p>
          </div>

          <div className="overflow-x-auto no-scrollbar -mx-4 px-4 sm:mx-0 sm:px-0">
            <table className="w-full text-xs text-left border-separate border-spacing-0 min-w-[620px]">
              <thead>
                <tr className="bg-gray-50 text-gray-700">
                  <th className="sticky left-0 z-10 bg-gray-50 p-3 font-bold border-b border-gray-200 w-1/3">
                    Feature &amp; Quota
                  </th>
                  {plans.map(plan => (
                    <th key={plan.slug} className="p-3 font-bold text-center border-b border-gray-200">
                      <a href={`#plan-${plan.slug}`} className="text-blue-800 hover:underline">{plan.name}</a><br />
                      <span className="font-normal text-gray-600">₹{plan.price.toLocaleString('en-IN')}/yr</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {featureMatrix.map(row => (
                  <tr key={row.id} className="even:bg-slate-50/30 hover:bg-gray-50/60">
                    <td className="sticky left-0 z-10 bg-white p-3 font-semibold text-gray-900 border-b border-gray-100 shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]">
                      {row.feature}
                    </td>
                    {plans.map(plan => {
                      const cell = plan.slug === 'free' ? undefined : row[plan.slug];
                      return (
                        <td key={plan.slug} className={`p-3 text-center border-b border-gray-100 ${plan.recommended ? 'bg-blue-50/50 font-bold text-blue-700' : 'font-medium text-gray-800'}`}>
                          {!cell || cell.accessType === 'Not available' ? 'Not included' : cell.value}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="sticky left-0 z-10 bg-white p-3 border-t border-gray-100" />
                  {plans.map((plan) => (
                    <td key={plan.slug} className="p-3 text-center border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() => handleSelectPlan(plan)}
                        className={`w-full py-2 px-2.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                          plan.recommended
                            ? 'bg-blue-600 text-white hover:bg-blue-700'
                            : 'bg-gray-100 text-gray-800 hover:bg-gray-200'
                        }`}
                      >
                        Choose {plan.name}
                      </button>
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
        )}

        {/* Why us — Trust / Verification Guarantee */}
        <div className="mt-12 grid grid-cols-1 sm:grid-cols-3 gap-4">
          {WHY_US.map(({ icon: Icon, title, desc }) => (
            <div key={title} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
              <div className="w-10 h-10 rounded-xl bg-blue-50 flex items-center justify-center mb-3">
                <Icon size={19} className="text-blue-600" strokeWidth={2.25} />
              </div>
              <h3 className="text-sm font-bold text-gray-900 mb-1" style={{ fontFamily: "'Poppins', sans-serif" }}>
                {title}
              </h3>
              <p className="text-xs text-gray-600 leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>

        {/* FAQs Section */}
        <div className="mt-14 max-w-2xl mx-auto">
          <h2 className="text-xl font-bold text-gray-900 text-center mb-6" style={{ fontFamily: "'Poppins', sans-serif" }}>
            Frequently Asked Questions
          </h2>
          <div className="space-y-3">
            {FAQS.map((faq, i) => (
              <div
                key={i}
                className={`bg-white rounded-2xl border overflow-hidden transition-all ${
                  openFaq === i ? 'border-blue-200 shadow-sm' : 'border-gray-200 shadow-xs'
                }`}
              >
                <button
                  type="button"
                  aria-expanded={openFaq === i}
                  aria-controls={`pricing-answer-${i}`}
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  className="w-full flex items-center justify-between gap-3 p-4 text-left font-bold text-xs sm:text-sm text-gray-900 cursor-pointer"
                >
                  <span>{faq.q}</span>
                  {openFaq === i ? (
                    <ChevronUp size={16} className="text-blue-600 shrink-0" />
                  ) : (
                    <ChevronDown size={16} className="text-gray-400 shrink-0" />
                  )}
                </button>
                <div id={`pricing-answer-${i}`} hidden={openFaq !== i} className="px-4 pb-4 text-xs text-gray-600 leading-relaxed border-t border-gray-100 pt-2">
                  {faq.a}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Closing CTA Section */}
        {firstPlan && (
        <div
          className="mt-14 rounded-2xl sm:rounded-3xl p-6 sm:p-8 text-center text-white relative overflow-hidden shadow-lg"
          style={{ background: 'linear-gradient(135deg, #2563EB, #1D4ED8)' }}
        >
          <h2 className="text-lg sm:text-xl font-extrabold text-white" style={{ fontFamily: "'Poppins', sans-serif" }}>
            Start with {firstPlan.name} and upgrade when you&apos;re ready.
          </h2>
          <p className="text-blue-100 text-xs sm:text-sm mt-1.5 max-w-md mx-auto">
            Annual plans start at ₹{firstPlan.price.toLocaleString('en-IN')}. Business verification requires approval.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => handleSelectPlan(firstPlan)}
              className="inline-flex items-center gap-1.5 px-6 py-3 rounded-xl text-xs sm:text-sm font-bold text-blue-700 bg-white hover:bg-blue-50 transition-all shadow-md cursor-pointer"
            >
              Get Started <ArrowRight size={14} />
            </button>
            <a
              href="#comparison-matrix"
              className="inline-flex items-center gap-1.5 px-5 py-3 rounded-xl text-xs sm:text-sm font-bold text-white bg-white/10 border border-white/25 hover:bg-white/20 transition-all"
            >
              Compare Plans
            </a>
          </div>
        </div>
        )}
      </div>

      {/* Checkout Modal */}
      {selectedPlan && (
        <PaymentCheckoutModal
          isOpen={isCheckoutOpen}
          onClose={() => setIsCheckoutOpen(false)}
          plan={selectedPlan}
          companyId={company?.id}
          companyName={company?.name}
          companyAddress={company?.address}
          companyPhone={company?.phone}
          companyGst={company?.gstNumber}
          company={company}
          onSuccess={() => {
            router.push('/employer/billing');
          }}
        />
      )}

      <BottomNav />
    </div>
  );
}
