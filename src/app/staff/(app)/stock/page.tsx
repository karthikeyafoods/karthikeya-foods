import type { Metadata } from "next";
import { StockAndTransfers } from "@/components/staff/Stores";

export const metadata: Metadata = { title: "Stock by location and transfers" };

export default function StaffStockPage() {
  return <StockAndTransfers />;
}
