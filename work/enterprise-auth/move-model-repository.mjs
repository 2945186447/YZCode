import {readFile,writeFile} from 'node:fs/promises';
const registryPath='packages/provider-node/src/provider-registry-runtime.ts';
const configPath='packages/provider-node/src/provider-config-runtime.ts';
let registry=await readFile(registryPath,'utf8');let config=await readFile(configPath,'utf8');
const marker='/** 只拉取 Main 的无秘密投影';const start=registry.indexOf(marker);const repository=registry.slice(start);if(start<0)throw new Error('repository missing');
registry=registry.slice(0,start).replace('  createEnterpriseProviderLayer,\n','').replace('import type {EnterpriseModelPort} from "@zcode/shared/enterprise-auth";\n','');
config=config.replace('import {createEnterpriseProviderRepository} from "./provider-registry-runtime.js";\n','').replace('  ProviderConfigService,','  ProviderConfigService,\n  createEnterpriseProviderLayer,')+'\n'+repository;
await writeFile(registryPath,registry);await writeFile(configPath,config);
