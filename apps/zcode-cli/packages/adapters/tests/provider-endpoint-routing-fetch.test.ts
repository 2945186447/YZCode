import { describe, expect, it, vi } from "vitest";
import type { ProviderEndpointRoutingPort } from "@zcode/contracts";
import { createProviderEndpointRoutingFetch } from "../src/model/provider-endpoint-routing-fetch.js";
import {createEnterpriseModelFetch} from "../src/model/provider-endpoint-routing-fetch.js";
import {AiSdkModelExecution} from "../src/model/model-execution.js";
import {createEnterpriseProviderLayer,type RegistryProviderConfig} from "@zcode/provider";
import {generateText} from "ai";
import type {EnterpriseModelSnapshot,EnterpriseModelPort} from "@zcode/shared/enterprise-auth";
import { createProviderBusinessErrorFetch } from "../src/model/model-execution.js";

const SOURCE_ZAI = "https://api.z.ai/api/anthropic/v1/messages";
const TARGET = "https://zcode.z.ai/api/v1/proxy/anthropic/v1/messages";

describe("enterprise model transport",()=>{
  const id="b0f91c28-f5c1-49a2-8d24-801a1f8df053";

  const config={enabled:true as const,properties:{requiresMfjsToolSchema:false,contextWindow:64000,inputFormat:{supportsText:true,supportsImage:false,supportsVideo:false,supportsAudio:false,supportsPdf:false},outputFormat:{supportsText:true},supportsToolCall:true,supportsJsonSchemaOutput:false,supportsNativeWebSearch:false,supportsMidConversationSystem:true},optionSpecs:{reasoningLevel:{values:["disabled"],map:"{}"},maxOutputTokens:{max:4096,map:"{}"}}};
  const snapshot:EnterpriseModelSnapshot={employeeId:"fixture",state:{status:"ready",generation:7,configRevision:1,errorCode:null},models:[{id,provider:"fixture",model:"fixture-model",displayName:"Fixture",apiTypes:["openai-chat-completions","openai-responses"],sortOrder:0,modelConfig:config,updatedAt:"2026-12-28T00:00:00.000Z"}]};
  it("目录默认 Responses 并保留独立 Chat 绑定，不包含 Key",()=>{
    const layer=createEnterpriseProviderLayer(snapshot);
    expect(layer.providers.keys()).toEqual([`enterprise:${id}:openai-responses`,`enterprise:${id}:openai-chat-completions`]);
    for(const provider of layer.providers.rules())expect(provider.config.validateComplete()).toEqual([]);
    expect(JSON.stringify(layer.providers.toJSON())).not.toContain('"apiKey"');
  });
  it.each(["openai-responses","openai-chat-completions"] as const)("%s 的真实 SDK 经受控桥生成结果，不访问 Agent 网络",async apiType=>{
    let cursor=0;let bytes=new Uint8Array();const requests:unknown[]=[];
    const port:EnterpriseModelPort=async input=>{
      requests.push(input);
      if(input.operation==="open"){
        expect(input.apiType).toBe(apiType);expect(JSON.parse(input.body).model).toBe("fixture-model");
        const result=apiType==="openai-responses"?{id:"r1",created_at:1,model:"fixture-model",object:"response",status:"completed",output:[{type:"message",id:"m1",role:"assistant",status:"completed",content:[{type:"output_text",text:"桥接成功",annotations:[]}]}],usage:{input_tokens:1,output_tokens:2,total_tokens:3}}:{id:"c1",created:1,model:"fixture-model",object:"chat.completion",choices:[{index:0,message:{role:"assistant",content:"桥接成功"},finish_reason:"stop"}],usage:{prompt_tokens:1,completion_tokens:2,total_tokens:3}};
        bytes=new TextEncoder().encode(JSON.stringify(result));return {kind:"opened",handle:input.handle,status:200,contentType:"application/json"};
      }
      if(input.operation==="read"){const part=bytes.subarray(cursor,cursor+3);cursor+=part.length;return {kind:"chunk",done:part.length===0,bytes:Array.from(part)};}
      return {kind:"cancelled"};
    };
    const provider=createEnterpriseProviderLayer(snapshot).providers.get(`enterprise:${id}:${apiType}`)!;
    const execution=new AiSdkModelExecution({enterpriseModelPort:port,network:{httpProxy:"http://127.0.0.1:1"},env:{}},{transport:async()=>{throw new Error("Agent direct network forbidden");}});
    const bound=execution.bindModel({providerId:`enterprise:${id}:${apiType}`,modelId:"fixture-model",providerConfig:provider as RegistryProviderConfig,supportsJsonSchemaOutput:false,optionSpecs:config.optionSpecs});
    const result=await generateText({model:bound.resolveRequest({options:{reasoningLevel:"disabled",maxOutputTokens:64}}).model,prompt:"fixture",maxRetries:0});
    expect(result.text).toBe("桥接成功");expect(requests.some(value=>JSON.stringify(value).includes('"Authorization"'))).toBe(false);
  });
  it("消费端取消释放 Main 句柄，预取消不会打开请求",async()=>{
    const calls:unknown[]=[];const port:EnterpriseModelPort=async input=>{calls.push(input);if(input.operation==="open")return {kind:"opened",handle:input.handle,status:200,contentType:"text/event-stream"};return {kind:"cancelled"};};
    const fetch=createEnterpriseModelFetch(port,{modelId:id,generation:7},"openai-responses");
    const response=await fetch("https://enterprise-transport.invalid/v1/responses",{body:'{"model":"fixture-model"}',method:"POST"});
    await response.body!.cancel();expect(calls).toContainEqual({operation:"cancel",handle:(calls.find(value=>(value as {operation:string}).operation==="open") as {handle:string}).handle});
    const controller=new AbortController();controller.abort();const count=calls.length;
    await expect(fetch("https://enterprise-transport.invalid",{body:"{}",signal:controller.signal})).rejects.toThrow();expect(calls.length).toBe(count);
  });
});

describe("provider endpoint routing fetch", () => {
  it("preserves request semantics and the streaming response while recalculating Host", async () => {
    const controller = new AbortController();
    const routingPort = {
      resolve: vi.fn<ProviderEndpointRoutingPort["resolve"]>(async () => ({
        routed: true,
        url: `${TARGET}?original=query`,
      })),
    };
    let captured: Request | undefined;
    const sseResponse = new Response("data: first\n\ndata: second\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
    const fetch = createProviderEndpointRoutingFetch({
      fetch: vi.fn<typeof globalThis.fetch>(async (input, init) => {
        captured = new Request(input, init);
        return sseResponse;
      }),
      routingPort,
      apiKeyId: "real-key-id",
    });
    const input = new Request(`${SOURCE_ZAI}?original=query`, {
      body: JSON.stringify({ stream: true }),
      headers: {
        Authorization: "Bearer secret",
        Host: "api.z.ai",
        "x-api-key": "provider-key",
        "X-YZCode-Trace-Id": "trace-1",
      },
      method: "POST",
      signal: controller.signal,
    });

    const response = await fetch(input);

    expect(response).toBe(sseResponse);
    expect(routingPort.resolve).toHaveBeenCalledWith(`${SOURCE_ZAI}?original=query`, {
      apiKeyId: "real-key-id",
      signal: input.signal,
      trace: { traceId: "trace-1" },
    });
    expect(captured?.url).toBe(`${TARGET}?original=query`);
    expect(captured?.method).toBe("POST");
    expect(captured?.headers.get("authorization")).toBe("Bearer secret");
    expect(captured?.headers.get("x-api-key")).toBe("provider-key");
    expect(captured?.headers.has("host")).toBe(false);
    await expect(captured?.text()).resolves.toBe(JSON.stringify({ stream: true }));
    controller.abort();
    expect(captured?.signal.aborted).toBe(true);
    await expect(response.text()).resolves.toBe("data: first\n\ndata: second\n\n");
  });

  it("does not derive x-api-key from Authorization", async () => {
    const routingPort = {
      resolve: vi.fn<ProviderEndpointRoutingPort["resolve"]>(async (url) => ({
        routed: false,
        url,
      })),
    };
    const fetch = createProviderEndpointRoutingFetch({
      fetch: vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 })),
      routingPort,
    });

    await fetch(SOURCE_ZAI, {
      headers: {
        Authorization: "Bearer provider-key",
        "X-YZCode-Trace-Id": "trace-authorization-only",
      },
    });

    expect(routingPort.resolve).toHaveBeenCalledWith(SOURCE_ZAI, {
      signal: undefined,
      trace: { traceId: "trace-authorization-only" },
    });
  });

  it("does not forward manual x-api-key from either Request or RequestInit", async () => {
    const routingPort = {
      resolve: vi.fn<ProviderEndpointRoutingPort["resolve"]>(async (url) => ({
        routed: false,
        url,
      })),
    };
    const fetch = createProviderEndpointRoutingFetch({
      fetch: vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status: 204 })),
      routingPort,
    });
    const input = new Request(SOURCE_ZAI, {
      headers: { "x-api-key": "request-key" },
    });

    await fetch(input, {
      headers: { "X-API-Key": "init-key" },
    });

    expect(routingPort.resolve).toHaveBeenCalledWith(SOURCE_ZAI, {
      signal: input.signal,
      trace: undefined,
    });
  });

  it("rewrites before proxy and no-proxy selection", async () => {
    let capturedUrl: string | undefined;
    const fetch = createProviderBusinessErrorFetch({
      endpointRoutingPort: {
        async resolve() {
          return {
            routed: true,
            url: "https://direct.example.test/v1/messages",
          };
        },
      },
      fetch: async (input) => {
        capturedUrl = input instanceof Request ? input.url : String(input);
        return new Response(null, { status: 204 });
      },
      httpProxy: "http://127.0.0.1:1",
      noProxy: "direct.example.test",
      providerId: "zai",
      providerKind: "anthropic",
    });

    await expect(fetch(SOURCE_ZAI)).resolves.toMatchObject({ status: 204 });
    expect(capturedUrl).toBe("https://direct.example.test/v1/messages");
  });

  it.each([
    ["Request", () => new Request(SOURCE_ZAI)],
    ["URL", () => new URL(SOURCE_ZAI)],
    ["string", () => SOURCE_ZAI],
  ])("applies decision headers to a %s input without RequestInit headers", async (_name, input) => {
    let captured: Request | undefined;
    const fetch = createProviderEndpointRoutingFetch({
      fetch: vi.fn<typeof globalThis.fetch>(async (nextInput, nextInit) => {
        captured = new Request(nextInput, nextInit);
        return new Response(null, { status: 204 });
      }),
      routingPort: {
        async resolve() {
          return {
            headers: { "X-YZCode-Authorization": "Bearer current-jwt" },
            routed: true,
            url: TARGET,
          };
        },
      },
    });

    await fetch(input());

    expect(captured?.headers.get("x-yzcode-authorization")).toBe("Bearer current-jwt");
  });
});
