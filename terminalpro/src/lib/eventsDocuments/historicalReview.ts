import type { Choices } from "./selection";

export const historicalReview: Choices = {
  version: 1, symbol: "MSFT",
  calendar: { start_date: "2025-07-30", end_date: "2025-07-30" },
  filings: { start_date: "2025-07-28", end_date: "2025-08-04", page: 0, limit: 20 },
  transcript: { year: 2025, quarter: 4 },
  news: { start_date: "2025-07-28", end_date: "2025-08-04", page: 0, limit: 10 },
  charts: { eps: "bar", revenue: "bar" },
};
