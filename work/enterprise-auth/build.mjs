import esbuild from 'esbuild';
await esbuild.build({entryPoints:['work/enterprise-auth/electron-main.mjs'],bundle:true,platform:'node',format:'esm',outfile:'dist-release/enterprise-auth/main.mjs',external:['electron','@napi-rs/keyring'],define:{__ZCODE_ENTERPRISE_API_BASE_URL__:JSON.stringify('http://127.0.0.1:18787')}});
await esbuild.build({entryPoints:['work/enterprise-auth/electron-preload.mjs'],bundle:true,platform:'node',format:'cjs',outfile:'dist-release/enterprise-auth/preload.cjs',external:['electron']});
