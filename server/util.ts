/** Format Rupiah for server-side summaries, e.g. 42000 -> "Rp42.000". */
export function formatRupiah(value: number): string {
  return `Rp${Math.round(value).toLocaleString("id-ID")}`;
}
