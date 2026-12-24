export interface Invoice {
  invoice_id: number | null;
  service_name: string | null;
  amount: number | null;
  paid_at: string | null;
}

const rubles = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB" });

export function money(kopecks: number) {
  return rubles.format(kopecks / 100);
}
