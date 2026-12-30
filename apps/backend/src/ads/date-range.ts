/** Việt Nam không đổi giờ mùa nên cộng cố định UTC+7. */
const VN_OFFSET = '+07:00';
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Ngày (YYYY-MM-DD) theo giờ Việt Nam của một thời điểm. */
export function vnDay(date: Date): string {
  return new Date(date.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** `from`/`to` dạng ngày được hiểu là trọn ngày theo giờ Việt Nam, gồm cả ngày `to`. */
export function parseDateRange(from?: string, to?: string) {
  if (!from || !to) return undefined;
  return {
    from: new Date(DATE_ONLY.test(from) ? `${from}T00:00:00.000${VN_OFFSET}` : from),
    to: new Date(DATE_ONLY.test(to) ? `${to}T23:59:59.999${VN_OFFSET}` : to),
  };
}
