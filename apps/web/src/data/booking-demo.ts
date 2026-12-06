// Demo booking numbers, shared by the static HTML (server render) and the client script.
// Money is integer paise; event days are YYYY-MM-DD (IST) strings.
export const TOTAL_PAISE = 18_500_000; // ₹1,85,000
export const ADVANCE_PERCENT = 25;
export const ADVANCE_PAISE = Math.round((TOTAL_PAISE * ADVANCE_PERCENT) / 100);
export const EVENT_DAYS = ['2027-02-14', '2027-02-15'];
