export const ROLE_LABELS = {
  renter: 'Renter',
  owner: 'Equipment owner',
  admin: 'Administrator',
};

export function roleLabel(role) {
  return ROLE_LABELS[role] ?? role;
}
