import type { ProviderEndpointRoutingPort, TraceContext } from "@zcode/contracts";
import type {EnterpriseModelPort,EnterpriseModelApiType,EnterpriseModelOperation} from "@zcode/shared/enterprise-auth";

const TRACE_HEADER = "x-yzcode-trace-id";

export type ProviderEndpointRoutingFetch = typeof globalThis.fetch;

export function createProviderEndpointRoutingFetch(options: {
  fetch: ProviderEndpointRoutingFetch;
  routingPort: ProviderEndpointRoutingPort;
  apiKeyId?: string;
}): ProviderEndpointRoutingFetch {
  return async (input, init) => {
    const requestUrl = readRequestUrl(input);
    if (!requestUrl) {
      return await options.fetch(input, init);
    }

    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    // 配置接口只接受账号 owner 返回的 ID，禁止从模型 PAT 或手工 Key 推导。
    const apiKeyId = options.apiKeyId;
    const decision = await options.routingPort.resolve(requestUrl, {
      ...(apiKeyId ? { apiKeyId } : {}),
      signal: signal ?? undefined,
      trace: readTraceContext(input, init),
    });
    if (!decision.routed) {
      return await options.fetch(input, init);
    }

    const rewrittenInput = rewriteInput(input, decision.url);
    return await options.fetch(rewrittenInput, routedRequestInit(input, init, decision.headers));
  };
}

function routedRequestInit(
  input: Parameters<ProviderEndpointRoutingFetch>[0],
  init: Parameters<ProviderEndpointRoutingFetch>[1],
  decisionHeaders: Readonly<Record<string, string>> | undefined,
): Parameters<ProviderEndpointRoutingFetch>[1] {
  const inputHeaders = input instanceof Request ? input.headers : undefined;
  if (!init?.headers && !inputHeaders && !decisionHeaders) {
    return init;
  }
  const headers = new Headers(init?.headers ?? inputHeaders);
  headers.delete("host");
  for (const [name, value] of Object.entries(decisionHeaders ?? {})) {
    headers.set(name, value);
  }
  return { ...init, headers };
}

function readRequestUrl(input: Parameters<ProviderEndpointRoutingFetch>[0]): string | undefined {
  try {
    if (input instanceof Request) {
      return input.url;
    }
    if (input instanceof URL) {
      return input.href;
    }
    return new URL(String(input)).href;
  } catch {
    return undefined;
  }
}

function rewriteInput(
  input: Parameters<ProviderEndpointRoutingFetch>[0],
  targetUrl: string,
): Parameters<ProviderEndpointRoutingFetch>[0] {
  if (input instanceof Request) {
    return new Request(targetUrl, input);
  }
  if (input instanceof URL) {
    return new URL(targetUrl);
  }
  return targetUrl;
}

function readTraceContext(
  input: Parameters<ProviderEndpointRoutingFetch>[0],
  init: Parameters<ProviderEndpointRoutingFetch>[1],
): TraceContext | undefined {
  const traceId = readRequestHeaders(input, init).get(TRACE_HEADER)?.trim();
  return traceId ? { traceId: traceId as TraceContext["traceId"] } : undefined;
}

function readRequestHeaders(
  input: Parameters<ProviderEndpointRoutingFetch>[0],
  init: Parameters<ProviderEndpointRoutingFetch>[1],
): Headers {
  return new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
}
/** 该 fetch 不访问网络；通过 Host/Main 的句柄逐块拉取，Main 唯一注入真实凭据。 */
export function createEnterpriseModelFetch(port:EnterpriseModelPort,binding:{modelId:string;generation:number},apiType:EnterpriseModelApiType,openOperation?:(handle:string,input:RequestInfo|URL,init?:RequestInit)=>Promise<EnterpriseModelOperation>):ProviderEndpointRoutingFetch {
  return async(input,init)=>{
    const signal=init?.signal??(input instanceof Request?input.signal:undefined);
    signal?.throwIfAborted();
    const body=typeof init?.body==="string"?init.body:input instanceof Request?await input.clone().text():undefined;
    if(body===undefined&&!openOperation)throw new Error("Enterprise model requests require JSON body");
    const handle=globalThis.crypto.randomUUID();
    const cancel=()=>{void port({operation:"cancel",handle}).catch(()=>{});};
    signal?.addEventListener("abort",cancel,{once:true});
    let result:Awaited<ReturnType<EnterpriseModelPort>>;
    try{result=await port(openOperation?await openOperation(handle,input,init):{operation:"open",handle,modelId:binding.modelId,generation:binding.generation,apiType,body:body!});}
    catch{signal?.removeEventListener("abort",cancel);cancel();throw new Error("Enterprise model transport unavailable");}
    if(result.kind!=="opened"){signal?.removeEventListener("abort",cancel);cancel();throw new Error("Enterprise model transport unavailable");}
    if(signal?.aborted){cancel();signal.throwIfAborted();}
    const cleanup=()=>signal?.removeEventListener("abort",cancel);
    const bodyStream=new ReadableStream<Uint8Array>({
      async pull(controller){
        try{
          signal?.throwIfAborted();
          const reply=await port({operation:"read",handle:result.handle});
          signal?.throwIfAborted();
          if(reply.kind!=="chunk")throw new Error("Enterprise model stream unavailable");
          if(reply.done){cleanup();controller.close();}else controller.enqueue(Uint8Array.from(reply.bytes));
        }catch{cleanup();cancel();controller.error(new Error("Enterprise model stream interrupted"));}
      },
      cancel(){cleanup();cancel();},
    },{highWaterMark:0});
    if([204,205,304].includes(result.status)){cleanup();cancel();return new Response(null,{status:result.status,headers:result.headers});}
    return new Response(bodyStream,{status:result.status,headers:{"content-type":result.contentType,...result.headers}});
  };
}
export function createEnterpriseMcpFetch(port:EnterpriseModelPort,mcpId:string):ProviderEndpointRoutingFetch{
  return createEnterpriseModelFetch(port,{modelId:mcpId,generation:0},"openai-responses",async(handle,input,init)=>{
    const snapshot=await port({operation:"snapshot"});if(snapshot.kind!=="snapshot"||!snapshot.snapshot)throw new Error("Enterprise session unavailable");
    const method=(init?.method??(input instanceof Request?input.method:"GET")).toUpperCase();
    if(method!=="GET"&&method!=="POST"&&method!=="DELETE")throw new Error("Unsupported MCP method");
    return {operation:"mcp-open",handle,mcpId,generation:snapshot.snapshot.state.generation,method,body:typeof init?.body==="string"?init.body:input instanceof Request&&method==="POST"?await input.clone().text():undefined,headers:Object.fromEntries(new Headers(init?.headers??(input instanceof Request?input.headers:undefined)))};
  });
}
