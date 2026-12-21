export function formatMoney(cents: number | null, currency: string) { return cents == null ? "Precio pendiente" : `$${(cents / 100).toFixed(2)} ${currency}`; }
