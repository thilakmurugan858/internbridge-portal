export type PlanKey = 'FREE' | 'BRONZE' | 'SILVER' | 'GOLD';

export interface SubscriptionPlanConfig {
  key: PlanKey;
  name: string;
  priceInr: number;
  pricePaise: number;
  applicationLimit: number | null; // null = unlimited
  durationMonths: number;
  tierRank: number;
  description: string;
  benefits: string[];
}

export const SUBSCRIPTION_PLANS: Record<PlanKey, SubscriptionPlanConfig> = {
  FREE: {
    key: 'FREE',
    name: 'Free',
    priceInr: 0,
    pricePaise: 0,
    applicationLimit: 1,
    durationMonths: 1,
    tierRank: 0,
    description: 'Basic access for getting started with your internship search.',
    benefits: ['1 internship application per month', 'Standard profile visibility'],
  },
  BRONZE: {
    key: 'BRONZE',
    name: 'Bronze',
    priceInr: 100,
    pricePaise: 10000,
    applicationLimit: 3,
    durationMonths: 1,
    tierRank: 1,
    description: 'Ideal for active applicants targeting top roles.',
    benefits: ['Up to 3 internship applications per month', 'Downloadable PDF invoice & email receipt'],
  },
  SILVER: {
    key: 'SILVER',
    name: 'Silver',
    priceInr: 300,
    pricePaise: 30000,
    applicationLimit: 5,
    durationMonths: 1,
    tierRank: 2,
    description: 'Best for students applying across multiple domains.',
    benefits: ['Up to 5 internship applications per month', 'Downloadable PDF invoice & email receipt'],
  },
  GOLD: {
    key: 'GOLD',
    name: 'Gold',
    priceInr: 1000,
    pricePaise: 100000,
    applicationLimit: null,
    durationMonths: 1,
    tierRank: 3,
    description: 'Unrestricted access for power applicants.',
    benefits: ['Unlimited internship applications per month', 'Downloadable PDF invoice & email receipt'],
  },
};

export const PAYMENT_WINDOW_BLOCKED_MESSAGE =
  'Payments are available only between 5:00 AM and 11:45 AM IST. Please try again during the permitted time.';

/**
 * Checks whether the given Date (defaults to now) falls within
 * 05:00:00 IST to 11:45:00 IST (inclusive) in Asia/Kolkata timezone.
 */
export function isWithinPaymentWindowIST(now: Date = new Date()): {
  allowed: boolean;
  currentTimeIST: string;
  message: string;
} {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const parts = formatter.formatToParts(now);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';

  const hour = parseInt(getPart('hour'), 10) % 24;
  const minute = parseInt(getPart('minute'), 10);
  const second = parseInt(getPart('second'), 10);

  const totalSeconds = hour * 3600 + minute * 60 + second;
  const startSeconds = 5 * 3600; // 05:00:00 IST
  const endSeconds = 11 * 3600 + 45 * 60; // 11:45:00 IST

  const allowed = totalSeconds >= startSeconds && totalSeconds <= endSeconds;
  const currentTimeIST = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')} IST`;

  return {
    allowed,
    currentTimeIST,
    message: allowed ? 'Within permitted payment window.' : PAYMENT_WINDOW_BLOCKED_MESSAGE,
  };
}

/**
 * Adds one calendar month in UTC, clamping end-of-month dates
 * (e.g., Jan 31 -> Feb 28/29).
 */
export function addCalendarMonthUTC(startDate: Date): Date {
  const d = new Date(startDate.getTime());
  const originalDay = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 1);
  if (d.getUTCDate() !== originalDay) {
    // Overflowed into next month; clamp to last day of target month
    d.setUTCDate(0);
  }
  return d;
}
