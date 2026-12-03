import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pubkeyToAddress } from '@rougechain/sdk';
const root=path.resolve(import.meta.dirname,'..'),args=process.argv.slice(2),fixture=args.includes('--test-fixture');
const issuerIndex=args.indexOf('--issuer-file');
if(!fixture&&(issuerIndex<0||!args[issuerIndex+1]))throw Error('Pass --issuer-file <ignored testnet key file>.');
const issuer=fixture?{publicKey:'a'.repeat(3904)}:JSON.parse(await readFile(path.resolve(args[issuerIndex+1]),'utf8'));
const relic=JSON.parse(await readFile(path.join(root,'contracts/veilfall/deployment.json'),'utf8'));
if(relic.network!=='rougechain-devnet-1')throw Error('Only testnet relics may be configured.');
const previousDeployment=JSON.parse(await readFile(path.join(root,'contracts/marketplace/deployment.json'),'utf8').catch(()=> '{}'));
const treasury=fixture?'rouge1'+'q'.repeat(58):previousDeployment.deployerPublicKey===issuer.publicKey&&previousDeployment.collection===relic.collection?previousDeployment.treasury:await pubkeyToAddress(issuer.publicKey);
const generated=path.join(root,'contracts/marketplace/generated.ts'),previous=await readFile(generated,'utf8').catch(()=>null);
await mkdir(path.join(root,'contracts/marketplace/build'),{recursive:true});
await writeFile(generated,`// Public immutable marketplace configuration; no private key.\nexport const NETWORK='rougechain-devnet-1';\nexport const COLLECTION=${JSON.stringify(relic.collection)};\nexport const TREASURY=${JSON.stringify(treasury)};\n`);
const out=path.join(root,`contracts/marketplace/build/${fixture?'test-fixture':'marketplace'}.wasm`);
try{
 const compiled=spawnSync(process.execPath,[path.join(root,'node_modules/assemblyscript/bin/asc.js'),'contracts/marketplace/index.ts','--outFile',out,'--optimize','--runtime','stub','--initialMemory','2','--maximumMemory','16','--use','abort=contracts/marketplace/index/abort'],{cwd:root,stdio:'inherit'});
 if(compiled.status!==0)process.exitCode=compiled.status||1;
 else{const wasm=await readFile(out),imports=WebAssembly.Module.imports(await WebAssembly.compile(wasm));if(imports.some(i=>i.module!=='env'||!i.name.startsWith('host_')))throw Error('Unexpected WASM imports.');
 const manifest={network:'rougechain-devnet-1',fixture,collection:relic.collection,treasury,feeBps:0,minPrice:1000,maxPrice:1000000000000,codeHash:createHash('sha256').update(wasm).digest('hex'),wasmBytes:wasm.length,imports};
 await writeFile(path.join(root,`contracts/marketplace/build/${fixture?'test-fixture-manifest':'manifest'}.json`),JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({built:true,fixture,codeHash:manifest.codeHash,wasmBytes:wasm.length}));}
}finally{if(fixture&&previous!==null)await writeFile(generated,previous);}
