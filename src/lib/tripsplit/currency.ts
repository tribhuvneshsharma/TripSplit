export interface CurrencyMeta {
  code: string;
  symbol: string;
  name: string;
  decimals: number;
  locale: string;
  /** Approximate static reference rate to 1 USD (used only as editable suggestion for FX helper) */
  approxPerUsd: number;
}

export const SUPPORTED_CURRENCIES: Record<string, CurrencyMeta> = {
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', decimals: 2, locale: 'en-IN', approxPerUsd: 84.5 },
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', decimals: 2, locale: 'en-US', approxPerUsd: 1 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', decimals: 2, locale: 'en-IE', approxPerUsd: 0.92 },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', decimals: 2, locale: 'en-GB', approxPerUsd: 0.79 },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen', decimals: 0, locale: 'ja-JP', approxPerUsd: 151 },
  SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', decimals: 2, locale: 'en-SG', approxPerUsd: 1.34 },
  AED: { code: 'AED', symbol: 'AED ', name: 'UAE Dirham', decimals: 2, locale: 'en-AE', approxPerUsd: 3.67 },
  THB: { code: 'THB', symbol: '฿', name: 'Thai Baht', decimals: 2, locale: 'th-TH', approxPerUsd: 34.2 },
};

export function getCurrencyMeta(code: string): CurrencyMeta {
  const upper = (code || 'INR').toUpperCase();
  return (
    SUPPORTED_CURRENCIES[upper] ?? {
      code: upper,
      symbol: `${upper} `,
      name: upper,
      decimals: 2,
      locale: 'en-US',
      approxPerUsd: 1,
    }
  );
}

/**
 * Parses a decimal string like "1234.50" into exact integer minor units (e.g. 123450)
 * without floating-point rounding bugs.
 */
export function parseMajorToMinor(raw: string | number, currency: string): number {
  const meta = getCurrencyMeta(currency);
  const str = typeof raw === 'number' ? raw.toString() : String(raw).trim().replace(/,/g, '');
  if (!str || !/^-?\d+(\.\d+)?$/.test(str)) {
    throw new Error(`Invalid monetary amount: "${raw}"`);
  }
  const negative = str.startsWith('-');
  const unsigned = negative ? str.slice(1) : str;
  const [wholePart, fracPart = ''] = unsigned.split('.');

  if (meta.decimals === 0) {
    if (fracPart && Number(fracPart) !== 0) {
      throw new Error(`${meta.code} does not support fractional minor units`);
    }
    const minor = Number(wholePart);
    if (!Number.isSafeInteger(minor)) throw new Error('Amount exceeds safe integer range');
    return negative ? -minor : minor;
  }

  if (fracPart.length > meta.decimals) {
    throw new Error(`Too many decimal places for ${meta.code} (max ${meta.decimals})`);
  }

  const paddedFrac = fracPart.padEnd(meta.decimals, '0');
  const scale = 10 ** meta.decimals;
  const minor = Number(wholePart) * scale + Number(paddedFrac);
  if (!Number.isSafeInteger(minor)) {
    throw new Error('Amount exceeds safe integer range');
  }
  return negative ? -minor : minor;
}

export function minorToMajorNumber(minor: number, currency: string): number {
  const meta = getCurrencyMeta(currency);
  return minor / 10 ** meta.decimals;
}

export function minorToInputString(minor: number, currency: string): string {
  const meta = getCurrencyMeta(currency);
  const scale = 10 ** meta.decimals;
  if (meta.decimals === 0) return String(minor);
  const abs = Math.abs(minor);
  const whole = Math.floor(abs / scale);
  const frac = String(abs % scale).padStart(meta.decimals, '0');
  const prefix = minor < 0 ? '-' : '';
  return frac === '00' ? `${prefix}${whole}` : `${prefix}${whole}.${frac}`;
}

export function formatMinor(
  minor: number,
  currency: string,
  options?: { signed?: boolean; compactZero?: boolean }
): string {
  const meta = getCurrencyMeta(currency);
  const major = minor / 10 ** meta.decimals;
  const absFormatted = new Intl.NumberFormat(meta.locale, {
    style: 'currency',
    currency: meta.code,
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  }).format(Math.abs(major));

  if (minor === 0) {
    return options?.compactZero ? `${meta.symbol}0` : absFormatted;
  }
  if (minor < 0) {
    return `-${absFormatted}`;
  }
  return options?.signed ? `+${absFormatted}` : absFormatted;
}

export function suggestFxRate(fromCurrency: string, toCurrency: string): number {
  const from = getCurrencyMeta(fromCurrency);
  const to = getCurrencyMeta(toCurrency);
  if (from.code === to.code) return 1;
  return Number((to.approxPerUsd / from.approxPerUsd).toFixed(4));
}

/**
 * Deterministically converts an integer minor amount in `fromCurrency`
 * to integer minor units in `toCurrency` using an explicit `fxRate`.
 */
export function convertMinorDeterministic(
  amountMinor: number,
  fromCurrency: string,
  toCurrency: string,
  fxRate: number
): number {
  if (fromCurrency.toUpperCase() === toCurrency.toUpperCase()) return amountMinor;
  if (!Number.isFinite(fxRate) || fxRate <= 0) {
    throw new Error('FX rate must be positive');
  }
  const fromDecimals = getCurrencyMeta(fromCurrency).decimals;
  const toDecimals = getCurrencyMeta(toCurrency).decimals;
  const majorFrom = amountMinor / 10 ** fromDecimals;
  const minorTo = Math.round(majorFrom * fxRate * 10 ** toDecimals);
  if (minorTo <= 0) {
    throw new Error('Converted amount must be positive');
  }
  return minorTo;
}
