const periods = {
  hour: 'HOUR', hourly: 'HOUR', day: 'DAY', daily: 'DAY',
  week: 'WEEK', weekly: 'WEEK', month: 'MONTH', monthly: 'MONTH',
  year: 'YEAR', yearly: 'YEAR', annual: 'YEAR', annually: 'YEAR',
} as const;

export function salaryPeriod(value?: string) {
  const key = value?.trim().toLowerCase().replace(/^per[ _-]?/, '') || '';
  return Object.hasOwn(periods, key) ? periods[key as keyof typeof periods] : undefined;
}

type SalaryRange = { value?: number; minValue?: number; maxValue?: number };

export function salaryAmount(min: number, max: number): SalaryRange | undefined {
  const lower = Number.isFinite(min) && min > 0 ? min : undefined;
  const upper = Number.isFinite(max) && max > 0 ? max : undefined;
  if (lower && upper && lower > upper) return undefined;
  if (lower && lower === upper) return { value: lower };
  if (!lower && !upper) return undefined;
  return { ...(lower && { minValue: lower }), ...(upper && { maxValue: upper }) };
}

export function formatSalaryDisplay(min = 0, max = 0, salaryType?: string): string {
  const amount = salaryAmount(min, max);
  if (!amount) return 'Salary Negotiable';
  const unit = salaryPeriod(salaryType);
  const suffix = unit ? ` per ${unit.toLowerCase()}` : '';
  const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  if (amount.value) return `${rupees(amount.value)}${suffix}`;
  if (amount.minValue && amount.maxValue) return `${rupees(amount.minValue)} – ${rupees(amount.maxValue)}${suffix}`;
  return amount.minValue ? `From ${rupees(amount.minValue)}${suffix}` : `Up to ${rupees(amount.maxValue!)}${suffix}`;
}
