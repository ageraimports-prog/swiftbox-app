/** Process identity is captured before a fixture can spoof production flags.
 * The test runner's preload also installs a non-configurable process marker.
 * This is a safety restriction only: there is no environment override. */
const marker=Symbol.for('swiftbox.test-process');
const scriptAtLoad=typeof process!=='undefined'?String(process.argv[1]??''):'';
const testAtLoad=/(?:^|[\\/])(?:test[^\\/]*|verify[^\\/]*|run-tests)\.(?:[cm]?[jt]sx?)$/i.test(scriptAtLoad)
 ||typeof process!=='undefined'&&(process.env.NODE_ENV==='test'||!!process.env.NODE_TEST_CONTEXT);
export function isTestProcess():boolean{
 const marked=(globalThis as unknown as Record<PropertyKey,unknown>)[marker];
 return testAtLoad||!!(marked&&typeof marked==='object'&&'active' in marked&&marked.active===true);
}
/** Even NODE_ENV=production + VERCEL=1 cannot send test SQL to live. */
export function assertTestBridgeUrl(url:string|undefined):void{
 if(!isTestProcess())return;
 let target:URL;try{target=new URL(String(url));}catch{throw new Error('Tests require a development or injected fixture bridge URL.');}
 const host=target.hostname.toLowerCase();
 if(['localhost','127.0.0.1','::1','[::1]'].includes(host)||host.endsWith('.invalid')||target.pathname.split('/').includes('api-bridge-dev'))return;
 throw new Error('Tests and verification scripts cannot access a production bridge, even with production flags. Use the development database and isolated fixtures.');
}
