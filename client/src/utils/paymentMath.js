// '1500.5' -> 150050 (integer paisa), so client-side comparisons avoid floating point.
export function toPaisaClient(amount) {
  const [rupees, fraction = ''] = String(amount).trim().split('.');
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
}
