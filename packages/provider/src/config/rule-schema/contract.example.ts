import { personalProviderConfigRulesSchema } from "./contract.js";
export const emptyRules = () => personalProviderConfigRulesSchema.parse({ providerRules: [] });
