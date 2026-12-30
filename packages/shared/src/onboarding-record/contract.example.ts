import { onboardingRecordFileSchema } from "./contract.js";
export const upgradeEmptyRecord = () =>
  onboardingRecordFileSchema.parse({ version: 1, entries: [] });
