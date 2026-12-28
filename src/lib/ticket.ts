/** Keep the queue ticket on the phone that joined, so its owner can open it again. */
const key = (qr: string) => `glowdesk-ticket-${qr}`;
const digits = (phone: string) => phone.replace(/\D/g, "").slice(-10);

export function saveTicket(qr: string, phone: string, token: string): void {
  try {
    localStorage.setItem(key(qr), JSON.stringify({ phone: digits(phone), token }));
  } catch {
    // Storage can be off (private mode). Then the client asks at reception.
  }
}

/** The ticket this phone kept for the same salon and number, or null. */
export function savedTicket(qr: string, phone: string): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key(qr)) ?? "null") as { phone?: string; token?: string } | null;
    return saved?.token && saved.phone === digits(phone) ? saved.token : null;
  } catch {
    return null;
  }
}
