export const onboardingRecordModule = {
  id: "onboarding-record",
  requires: [],
  provides: ["onboarding-record"],
  publicEntrypoints: ["contract.ts", "../onboardingRecord.ts"],
} as const;
