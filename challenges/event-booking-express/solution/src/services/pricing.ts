const GROUP_SIZE = 4;
const GROUP_DISCOUNT_PERCENT = 10;

/** Price of a booking. A group discount is taken off the whole booking and rounded half up to a cent. */
export function totalCents(priceCents: number, seats: number): number {
  const subtotal = priceCents * seats;
  if (seats < GROUP_SIZE) return subtotal;

  const discount = Math.round((subtotal * GROUP_DISCOUNT_PERCENT) / 100);
  return subtotal - discount;
}
