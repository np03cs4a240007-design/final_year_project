// Exact money arithmetic. Amounts arrive from MySQL DECIMAL(10,2) as strings like
// "450.00"; they are converted to integer paisa (1/100 rupee) so no floating-point
// rounding can creep into totals, then back to "123.45" strings.

export function toPaisa(amount) {
  const [rupees, fraction = ''] = String(amount).split('.');
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
}

export function fromPaisa(paisa) {
  return `${Math.floor(paisa / 100)}.${String(paisa % 100).padStart(2, '0')}`;
}

// The price for a rental of `days` days, computed entirely on the server.
export function rentalQuote({ rentalRate, depositAmount, pricingUnit }, days) {
  const rentalPaisa = toPaisa(rentalRate) * days;
  const depositPaisa = toPaisa(depositAmount);
  return {
    pricingUnit,
    rentalRate,
    rentalDays: days,
    rentalAmount: fromPaisa(rentalPaisa),
    depositAmount: fromPaisa(depositPaisa),
    totalDue: fromPaisa(rentalPaisa + depositPaisa),
  };
}
