import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const fixture = args.includes('--test-fixture');
const flag = args.indexOf('--issuer-file');
let publicKey;
if (fixture) publicKey = 'a'.repeat(3904);
else {
  if (flag < 0 || !args[flag + 1]) throw Error('Pass --issuer-file <local JSON key file>. Only its publicKey enters the WASM.');
  publicKey = JSON.parse(await readFile(path.resolve(args[flag+1]), 'utf8')).publicKey;
}
if (!/^[0-9a-f]{3904}$/i.test(publicKey || '')) throw Error('Expected ML-DSA-65 public key.');
const generatedPath=path.join(root,'contracts/veilfall/generated.ts');
const previousGenerated=await readFile(generatedPath,'utf8').catch(()=>null);
await writeFile(generatedPath, `// Public testnet issuer; this file contains no secret.\nexport const ISSUER_KEY = ${JSON.stringify(publicKey.toLowerCase())};\nexport const NETWORK = 'rougechain-devnet-1';\n`);
await mkdir(path.join(root,'contracts/veilfall/build'),{recursive:true});
const out=path.join(root,`contracts/veilfall/build/${fixture?'test-fixture':'veilfall'}.wasm`);
const asc = spawnSync(process.execPath,[path.join(root,'node_modules/assemblyscript/bin/asc.js'), 'contracts/veilfall/index.ts', '--outFile', out, '--optimize', '--runtime', 'stub', '--initialMemory', '2', '--maximumMemory', '16', '--use', 'abort=contracts/veilfall/index/abort'],{cwd:root,stdio:'inherit'});
if(fixture&&previousGenerated!==null)await writeFile(generatedPath,previousGenerated);
if(asc.status!==0)process.exit(asc.status||1);
const wasm=await readFile(out),mod=await WebAssembly.compile(wasm);
const imports=WebAssembly.Module.imports(mod);
if(imports.some(i=>i.module!=='env'||!i.name.startsWith('host_')))throw Error('Unexpected WASM imports.');
const hash=createHash('sha256').update(wasm).digest('hex');
await writeFile(path.join(root,`contracts/veilfall/build/${fixture?'test-fixture-manifest':'manifest'}.json`),JSON.stringify({network:'rougechain-devnet-1',fixture,codeHash:hash,wasmBytes:wasm.length,issuerPublicKey:publicKey.toLowerCase(),imports},null,2)+'\n');
console.log(JSON.stringify({built:true,fixture,network:'rougechain-devnet-1',wasmBytes:wasm.length,codeHash:hash}));
