// Error codes raised by this module (listed in docs/PROJECT_MAP.md).
export const PACKAGES_NOT_FOUND = 'PACKAGES_NOT_FOUND';
export const PACKAGES_TIER_IN_USE = 'PACKAGES_TIER_IN_USE';
export const PACKAGES_PACKAGE_IN_USE = 'PACKAGES_PACKAGE_IN_USE';
export const PACKAGES_CAPACITY_BELOW_BOOKED = 'PACKAGES_CAPACITY_BELOW_BOOKED';
export const PACKAGES_DATE_OUT_OF_WINDOW = 'PACKAGES_DATE_OUT_OF_WINDOW';
export const PACKAGES_RANGE_TOO_LONG = 'PACKAGES_RANGE_TOO_LONG';
/** The pricing rules in booking-core refuse a choice (unknown add-on, unknown zone…): their code, prefixed. */
export const pricingCode = (code: string) => `PACKAGES_${code.toUpperCase()}`;
