import QRCode from "qrcode";

/** QR code for `text` as an inline SVG data URI. */
export async function qrDataUri(text: string): Promise<string> {
  const svg = await QRCode.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

/** The same UPI link as a QR, or null when the shop has no UPI ID. */
export async function upiQr(link: string | null): Promise<{ upiLink: string | null; upiQr: string | null }> {
  return { upiLink: link, upiQr: link ? await qrDataUri(link) : null };
}
