import test from "node:test";
import assert from "node:assert/strict";
import { issuePair, pairStatus, pairUrl, readPairUrl, redeemPair, takePairLink } from "../src/pairing.ts";

const ticket = "ab".repeat(32);
const origin = "https://nickel1217.github.io";
const family = "test-family";
const signal = new AbortController().signal;

test("QR contains only a local app URL with a one-use fragment and is scrubbed on arrival", t=>{
  const location = {origin,pathname:"/homework-web/",hash:"#pair="+ticket,search:""};
  let clean;
  t.after(()=>delete globalThis.window);
  globalThis.window={location,history:{replaceState:(_s,_t,url)=>clean=url}};
  location.href = pairUrl(ticket);
  assert.equal(location.href,origin+"/homework-web/#pair="+ticket);
  for (const url of [location.href+"0",location.href.replace(origin,"https://other.invalid"),
    location.href.replace("#","?"),location.href.replace("web/","web/other/"),"not a QR"]) {
    assert.equal(readPairUrl(url),"");
  }
  assert.equal(takePairLink(),ticket);
  assert.equal(clean,"/homework-web/");
});

test("pairing keeps one-use and persistent credentials separate and never overwrites a configured browser", async t=>{
  const db=new Map();
  t.after(()=>delete globalThis.localStorage);
  globalThis.localStorage={getItem:key=>db.get(key),setItem:(k,v)=>db.set(k,v)};
  const code="ui-test-only-parent-code";
  let device;
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    assert.equal(url,"https://ufxmtxyziymozszkoajw.supabase.co/functions/v1/device-pairing");
    assert.equal(options.redirect,"error");
    const {action,...fields}=JSON.parse(options.body);
    if (action==="redeem") {
      device=options.headers["X-Device-Token"];
      assert.match(device,/^[a-f0-9]{64}$/);
      assert.notEqual(device,ticket);
      assert.equal(options.headers["X-OCR-Code"],undefined);
      assert.deepEqual(fields,{family,ticket});
      return Response.json({ok:true});
    }
    assert.equal(options.headers["X-OCR-Code"],code);
    return Response.json(action==="create"?{ok:true,ticket,expiresIn:300}:{ok:true,state:"used"});
  });
  assert.equal(await issuePair(family,code,signal),ticket);
  const saved=await redeemPair(family,ticket,signal);
  assert.equal(saved.deviceToken,device);
  assert.equal(saved.mode,"deepseek");
  assert.equal(saved.accessCode,"");
  assert.equal(await pairStatus(family,code,ticket,signal),"used");
  const stored=[...db.values()].join("");
  assert.ok(!stored.includes(ticket) && !stored.includes(code));
  await assert.rejects(redeemPair(family,ticket,signal),/已有/);
});

test("wrong family and expired tickets never write a device credential",async t=>{
  t.after(()=>delete globalThis.localStorage);
  let saved=false;
  globalThis.localStorage={getItem:()=>null,setItem:()=>{saved=true;}};
  const responses=["wrong_family","expired"];
  t.mock.method(globalThis,"fetch",async()=>Response.json({code:responses.shift()},{status:409}));
  await assert.rejects(redeemPair(family,ticket,signal),/家庭同步码/);
  await assert.rejects(redeemPair(family,ticket,signal),/失效/);
  assert.equal(saved,false);
});
