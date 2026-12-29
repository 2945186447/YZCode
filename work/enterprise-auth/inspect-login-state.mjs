const targets=await(await fetch('http://127.0.0.1:9229/json/list')).json();
const target=targets.find(t=>t.type==='page'&&t.url.startsWith('http://localhost:5174/'));
if(!target)throw new Error('Desktop renderer not found');
const socket=new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
try{
 const result=new Promise(resolve=>socket.onmessage=e=>{const message=JSON.parse(e.data);if(message.id===1)resolve(message)});
 socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'window.zcode.enterpriseAuth.getState().then(s=>({status:s.status,error:s.error,hasBootstrap:Boolean(s.bootstrap),revision:s.revision,agentCount:s.bootstrap?.mcpAgents.length??null}))',awaitPromise:true,returnByValue:true}}));
 const message=await result;process.stdout.write(JSON.stringify(message.result?.result?.value??{evaluationFailed:true})+'\n');
}finally{socket.close()}
