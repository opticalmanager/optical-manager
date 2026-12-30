/**
 * Keeps a phone field to a 10-digit Indian mobile number while typing.
 * A pasted "+91 98..." or "098..." loses its prefix instead of its last digits.
 */
export function toIndianMobile(value: string): string {
  let digits = value.replace(/\D/g, "");
  if (digits.length > 10 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length > 10 && digits.startsWith("0")) digits = digits.slice(1);
  return digits.slice(0, 10);
}
