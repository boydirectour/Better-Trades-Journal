import type { LearningCenterData } from "./TradingGrowthViews";

export const defaultLearningCenter: LearningCenterData = {
  goals: [],
  rules: {
    before: [
      "I can clearly explain the setup I am waiting for.",
      "My entry, invalidation, and position risk are planned.",
      "I am calm enough to follow my plan.",
    ],
    during: [
      "I will not widen a planned stop because I feel uncomfortable.",
      "I will not add to a position outside my written plan.",
      "If my emotions rise, I will pause before acting.",
    ],
    after: [
      "I will record the outcome and whether I followed my plan.",
      "I will capture one useful lesson without judging myself.",
      "I will stop when my personal daily limits are reached.",
    ],
  },
  risk: {
    dailyLossLimitPercent: 1.5,
    maxTradesPerDay: 3,
    reminder: "",
  },
  books: [],
  ideas: [],
  mistakes: [],
};
