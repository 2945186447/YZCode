import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSessionId, type ModelRequest, type ModelResult } from "@zcode/contracts";
import type { AgentProfile } from "@zcode/shared";
import type { EnterpriseAgentProfile } from "@zcode/shared/enterprise-auth";
import type { AgentRuntimeConfig, AgentRuntimeDeps } from "../src/runtime/types.js";
import { createTestAgentRuntime } from "./test-agent-runtime.js";
import { createTestModelFactory, type TestModelExecutionObservation } from "./test-runtime-model.js";
import { createTestSessionEventStore } from "./test-event-store.js";
import { createRecordingSubagentSessionStore } from "./subagent-test-store.js";
import { createSnapshotMcpPort, mcpStatus, tool } from "./mcp-runtime-fixture.js";
import { toMcpToolName } from "../src/mcp/name.js";
import { normalizeAgentProfiles } from "../src/subagent/profile.js";

const modelId = "11111111-1111-4111-8111-111111111111";
const serviceId = "22222222-2222-4222-8222-222222222222";
const providerId = `enterprise:${modelId}:openai-responses`;
const completed = () => ({finishReason: "stop" as const, text: "done", usage: {}});
const policy = (): EnterpriseAgentProfile => ({
  id: "33333333-3333-4333-8333-333333333333", code: "FIXTURE", name: "企业测试智能体",
  runtimeName: "enterprise-fixture", description: "隔离验收", executionType: "desktop-profile",
  systemPrompt: "ENTERPRISE_PROMPT", modelPolicy: {mode: "inherit"}, toolPolicy: {mode: "none"},
  mcpPolicy: {mode: "none"}, permissionPolicy: "inherit", injectAgentsMd: false,
  maxTurns: null, background: false, color: "blue", version: 1, sortOrder: 0,
  enabled: true, updatedAt: "2026-12-29T00:00:00.000Z",
});
const owners: {runtime: ReturnType<typeof createTestAgentRuntime>; root: string}[] = [];
afterEach(async () => {
  for (const {runtime, root} of owners.splice(0)) {
    await runtime.close();
    await rm(root, {recursive: true, force: true});
  }
});
async function scenario(input: {
  policy?: EnterpriseAgentProfile;
  config?: Partial<AgentRuntimeConfig>;
  deps?: Partial<AgentRuntimeDeps>;
  selection?: AgentProfile["modelSelection"];
  onChild?: (request: ModelRequest, observation: TestModelExecutionObservation) => Promise<ModelResult>;
} = {}) {
  const current = input.policy ?? policy();
  const root = await mkdtemp(join(tmpdir(), "yzcode-enterprise-agent-"));
  const requests: {request: ModelRequest; observation: TestModelExecutionObservation}[] = [];
  const profile: AgentProfile = {name: current.runtimeName, source: "enterprise", enterprisePolicy: current,
    enterpriseEmployeeId: "fixture-employee", description: current.description, systemPrompt: current.systemPrompt,
    tools: ["*"], injectAgentsMd: false, ...(input.selection ? {modelSelection: input.selection} : {})};
  let parentCalls = 0;
  const runtime = createTestAgentRuntime(createSessionId(), {
    mode: "yolo", modelSelection: {providerId, modelId: "fixture-model", options: {reasoningLevel: "high"}},
    compact: {enabled: false}, titleGeneration: {enabled: false},
    ...input.config,
    subagents: {profiles: [profile], alwaysBackground: false, outputRootDir: root},
  }, {
    eventStore: createTestSessionEventStore(), sessionStore: createRecordingSubagentSessionStore(),
    validateEnterpriseAgent: async () => {}, ...input.deps,
    modelFactory: createTestModelFactory({async generateText(request, observation) {
      if (observation.invocationContext?.metadata?.querySource === "subagent") {
        requests.push({request,observation});
        return input.onChild ? input.onChild(request,observation) : completed();
      }
      if (++parentCalls === 1) return {finishReason: "tool-calls", text: "", usage: {}, toolCalls: [
        {id: "enterprise-spawn", name: "Agent", input: {description: "fixture", prompt: "fixture", subagent_type: current.runtimeName}},
      ]};
      return completed();
    }}),
  });
  owners.push({runtime,root});
  return {runtime,requests,profile, run: () => runtime.executeTurn("Run enterprise fixture")};
}

describe("enterprise subagent execution", () => {
  it("none keeps only the coordinator channel; inherit stays on the enterprise parent model", async () => {
    const fixture = await scenario(); await fixture.run();
    expect(fixture.requests).toHaveLength(1);
    expect(fixture.requests[0]!.request.tools?.map(item=>item.name)).toEqual(["RespondToCoordinator"]);
    expect(fixture.requests[0]!.observation.model.providerId).toBe(providerId);
    expect(JSON.stringify(fixture.requests[0]!.request.messages)).toContain("ENTERPRISE_PROMPT");
  });
  it("allowlist intersects parent tools and denied names take precedence", async () => {
    const current = {...policy(), toolPolicy: {mode: "allowlist" as const, allowedBuiltInTools: ["Read","Grep","Bash"], deniedBuiltInTools: ["Grep"]}};
    const fixture=await scenario({policy:current,config:{toolAllowlist:["Agent","Read","Grep"]}});
    await fixture.run();
    expect(fixture.requests[0]!.request.tools?.map(item=>item.name).sort()).toEqual(["Read","RespondToCoordinator"]);
  });
  it("fixed model, reasoning and output limit survive execution", async () => {
    const current = {...policy(), modelPolicy: {mode:"fixed" as const, modelCatalogId:modelId, apiType:"openai-responses" as const, options:{reasoningLevel:"low",maxOutputTokens:2048}}};
    const fixture=await scenario({policy:current,selection:{providerId,modelId:"fixed-model",options:{reasoningLevel:"low"}}});
    await fixture.run();
    expect(fixture.requests[0]!.observation.model).toMatchObject({providerId,modelId:"fixed-model",options:{reasoningLevel:"low",maxOutputTokens:2048}});
  });
  it("rejects resolver fallback and non-enterprise inheritance before a child model call", async () => {
    const current={...policy(),modelPolicy:{mode:"fixed" as const,modelCatalogId:modelId,apiType:"openai-responses" as const,options:{}}};
    const fixture=await scenario({policy:current,selection:{providerId,modelId:"fixed-model"},deps:{resolveEffectiveModelSelection:()=>({effectiveSelection:{providerId:"local",modelId:"fallback"}})}});
    await fixture.run();expect(fixture.requests).toHaveLength(0);
    const inherited=await scenario({config:{modelSelection:{providerId:"local",modelId:"fallback"}}});
    await inherited.run();expect(inherited.requests).toHaveLength(0);
  });
  it("limits MCP by UUID and original tool name, including execution attempts", async () => {
    const server=`enterprise:${serviceId}:fixture`;
    const read=tool(server,"read"),write=tool(server,"write");
    const other=tool("unrelated","read");
    const callTool=vi.fn(async()=>({content:[]}));
    const port=createSnapshotMcpPort({[server]:{status:mcpStatus("connected"),tools:[read,write],toolsVersion:"1"},unrelated:{status:mcpStatus("connected"),tools:[other],toolsVersion:"1"}},{callTool});
    const current={...policy(),mcpPolicy:{mode:"references" as const,references:[{mcpServiceId:serviceId,toolAccess:{mode:"allowlist" as const,toolNames:["read"]}}]}};
    let count=0;
    const fixture=await scenario({policy:current,config:{mcp:{enabled:true}},deps:{mcpPort:port},onChild:async()=> ++count===1?{finishReason:"tool-calls",text:"",usage:{},toolCalls:[{id:"try-denied",name:toMcpToolName(write),input:{}}]}:completed()});
    await fixture.run();
    const names=fixture.requests[0]!.request.tools?.map(item=>item.name) ?? [];
    expect(names).toContain(toMcpToolName(read));expect(names).not.toContain(toMcpToolName(write));expect(names).not.toContain(toMcpToolName(other));
    expect(callTool).not.toHaveBeenCalled();
  });
  it("revocation blocks the next tool and preserves the parent execution gate", async () => {
    let allowed=true;
    const execute=vi.fn(async()=>{throw new Error("must not execute");});
    const parentGate=vi.fn(async()=>{});
    const current={...policy(),toolPolicy:{mode:"allowlist" as const,allowedBuiltInTools:["Bash"],deniedBuiltInTools:[]}};
    const fixture=await scenario({policy:current,deps:{executionPort:{run:execute},assertExecutionAllowed:parentGate,validateEnterpriseAgent:async()=>{if(!allowed)throw new Error("revoked");}},onChild:async()=>{allowed=false;return {finishReason:"tool-calls",text:"",usage:{},toolCalls:[{id:"revoked-call",name:"Bash",input:{command:"echo fixture"}}]};}});
    await fixture.run();expect(execute).not.toHaveBeenCalled();expect(parentGate).toHaveBeenCalled();
  });
  it("does not replace local or built-in agents on a case-insensitive name collision", () => {
    const enterprise={name:"EXPLORE",description:"fixture",source:"enterprise" as const,systemPrompt:"fixture",enterprisePolicy:policy()};
    expect(normalizeAgentProfiles([enterprise]).some(item=>item.source==="enterprise")).toBe(false);
  });
});
