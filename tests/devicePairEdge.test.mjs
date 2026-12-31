import assert from "node:assert/strict";
import test from "node:test";
import { handle as pair } from "../supabase/functions/device-pairing/index.ts";
import { handle as ocr } from "../supabase/functions/homework-ocr/index.ts";
import { handle as buddy } from "../supabase/functions/study-buddy/index.ts";

const origin = "https://nickel1217.github.io";
const config = {
  SUPABASE_URL: "https://mock-database.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "test-only-db",
  OCR_ACCESS_CODE: "test-only-ocr-access",
  DEEPSEEK_API_KEY: "test-only-provider",
  BAIDU_OCR_API_KEY: "test-only-provider",
  BAIDU_OCR_SECRET_KEY: "test-only-provider",
};
const owner = { "X-OCR-Code": config.OCR_ACCESS_CODE };
const device = { "X-Device-Token": "ad".repeat(32) };
const buddyToken = { "X-Buddy-Token": "bc".repeat(32) };
const family = "test-only-family";
const ticket = "ef".repeat(32);
const success = { ok: true, unrelated: "test-only-never-return" };
const unauthorized = { ok: false, code: "unauthorized" };
const rpc = config.SUPABASE_URL + "/rest/v1/rpc/device_pairing";

async function run(fn, data, headers, results = [], options = {}) {
  const calls = [];
  const method = options.method ?? "POST";
  const form = data instanceof FormData;
  const req = new Request("https://edge.invalid", {
    headers: { Origin: origin, ...(!form && { "Content-Type": "application/json" }), ...headers },
    method,
    body: method === "POST" ? (form ? data : JSON.stringify(data)) : null,
  });
  const response = await fn(req, name => ({ ...config, ...options.env })[name], async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), redirect: init.redirect, method: init.method });
    const result = results[calls.length-1];
    if (!result) throw new Error("unexpected RPC");
    return result instanceof Response ? result : Response.json(result);
  });
  const json = method === "OPTIONS" ? null : await response.json();
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.doesNotMatch(JSON.stringify(json), /test-only-|mock-database/);
  for (const call of calls) {
    assert.equal(call.method, "POST");
    assert.equal(call.redirect, "error");
    assert.doesNotMatch(JSON.stringify(call.body), /test-only-|mock-database/);
  }
  return { status: response.status, headers: response.headers, json, calls };
}

test("The household code can issue and monitor tickets, but paired devices cannot delegate", async () => {
  const first = await run(pair, { action:"create", family }, owner, [success]);
  assert.equal(first.status, 200);
  assert.match(first.json.ticket, /^[0-9a-f]{64}$/);
  assert.deepEqual(first.json, { ok:true, ticket:first.json.ticket, expiresIn:300 });
  const second = await run(pair, { action:"create", family }, owner, [success]);
  assert.notEqual(first.json.ticket, second.json.ticket);
  assert.equal(first.calls[0].url, rpc);
  const issued = first.calls[0].body;
  assert.equal(issued.p_action, "create");
  assert.equal(issued.p_device, null);
  for (const hash of [issued.p_owner, issued.p_family, issued.p_ticket]) assert.match(hash, /^[0-9a-f]{64}$/);
  assert.notEqual(issued.p_ticket, first.json.ticket);
  for (const action of ["create", "cancel", "status"]) {
    const payload = {action, family, ticket:first.json.ticket};
    const blocked = await run(pair, payload, device);
    assert.equal(blocked.status, 401);
    assert.deepEqual(blocked.calls, []);
    if (action === "create") continue;
    const result = await run(pair, payload, owner, [{...success,state:"pending"}]);
    assert.deepEqual(result.json, action === "status" ? {ok:true,state:"pending"} : {ok:true});
    assert.deepEqual(result.calls[0].body, {...issued,p_action:action});
  }
});

test("Pairing binds a separate device credential and returns only whitelisted outcomes", async () => {
  const data = { action:"redeem", family, ticket };
  const redeemed = await run(pair, data, device, [success]);
  assert.deepEqual(redeemed.json, {ok:true});
  const stored = redeemed.calls[0].body;
  assert.equal(stored.p_action, "redeem");
  assert.match(stored.p_device, /^[0-9a-f]{64}$/);
  assert.notEqual(stored.p_device, device["X-Device-Token"]);
  assert.notEqual(stored.p_ticket, ticket);
  const revoked = await run(pair, { action:"revoke" }, device, [success]);
  assert.deepEqual(revoked.json, {ok:true});
  assert.deepEqual(revoked.calls[0].body,{...stored,p_action:"revoke",p_ticket:null,p_family:null});
  const changed = await run(pair, data, device, [success], {env:{OCR_ACCESS_CODE:"test-only-changed-code"}});
  assert.notEqual(changed.calls[0].body.p_owner, stored.p_owner);
  for (const [code,status] of [["expired",410],["wrong_family",409]]) {
    const result = await run(pair, data, device, [{ok:false,code,details:"test-only-db-error"}]);
    assert.equal(result.status, status);
    assert.deepEqual(result.json,{code});
  }
  const failure = await run(pair,data,device,[new Response("test-only-db-error",{status:503})]);
  assert.equal(failure.status,503);
  assert.deepEqual(failure.json,{code:"unavailable"});
});

test("Only allowed origins, configured deployments and valid pairing inputs reach the RPC", async () => {
  for (const fn of [ocr,buddy,pair]) {
    const preflight = await run(fn, null, {}, [], {method:"OPTIONS"});
    assert.equal(preflight.headers.get("Access-Control-Allow-Origin"),origin);
    assert.match(preflight.headers.get("Access-Control-Allow-Headers"), /x-device-token/i);
    assert.deepEqual(preflight.calls,[]);
  }
  for (const [data,headers,opts] of [
    [{action:"create",family},{...owner,Origin:origin+".invalid"}],
    [{action:"create",family},owner,{env:{OCR_ACCESS_CODE:""}}],
    [{action:"status",family},owner],
    [{action:"create",family:""},owner],
    [{action:"create",family:"x".repeat(5000)},owner],
    [{action:"revoke"},owner],
    [{action:"check"},device],
    [{action:"redeem",family,ticket},owner],
    [{action:"redeem",family,ticket:"invalid"},device],
    [{action:"redeem",family,ticket},{"X-Device-Token":ticket}],
  ]) {
    const result = await run(pair,data,headers,[],opts);
    assert.ok(result.status>=400);
    assert.deepEqual(result.calls,[]);
  }
});

test("One paired credential checks OCR and authorizes AI configuration without replacing the chat gate", async () => {
  const redeemed = await run(pair,{action:"redeem",family,ticket},device,[success]);
  const check = {...redeemed.calls[0].body,p_action:"check",p_ticket:null,p_family:null};
  for (const mode of ["deepseek","dual"]) {
    const form = new FormData();
    form.append("mode",mode);
    form.append("check","1");
    const result = await run(ocr,form,device,[success]);
    assert.deepEqual(result.json,{ready:true,mode});
    assert.equal(result.calls.length,1);
    assert.equal(result.calls[0].url,rpc);
    assert.deepEqual(result.calls[0].body,check);
    const notPaired = await run(ocr,form,device,[unauthorized]);
    assert.equal(notPaired.status,401);
    assert.equal(notPaired.calls.length,1);
  }
  const rules = {tutor:"step",fun:false,daily:10,minutes:5};
  const enable = {action:"enable",rules};
  const enabled = await run(buddy,enable,{...device,...buddyToken},[success,success]);
  assert.deepEqual(enabled.json,{ok:true});
  assert.deepEqual(enabled.calls[0].body,check);
  assert.match(enabled.calls[1].url,/study_buddy_gate$/);
  assert.deepEqual(enabled.calls[1].body.p_rules,rules);
  assert.notEqual(enabled.calls[1].body.p_token,check.p_device);
  const totals = {calls:0, input:0, output:0, unknown:0};
  const days = Array.from({length:7},(_,i)=>({...totals,date:"2026-06-0"+(i+1)}));
  const report = {ok:true,scope:"all",days,today:totals,month:totals};
  const usage = {action:"usage",scope:"all"};
  const metered = await run(buddy,usage,device,[success,report]);
  assert.deepEqual(metered.json,report);
  assert.deepEqual(metered.calls[0].body,check);
  assert.match(metered.calls[1].url,/study_buddy_meter$/);
  for (const body of [usage,enable]) {
    const blocked = await run(buddy,body,{...device,...buddyToken},[unauthorized]);
    assert.equal(blocked.status,401);
    assert.equal(blocked.calls.length,1);
  }
  for (const body of [enable,{action:"use"},{action:"draft"},{action:"disable"}]) {
    const noChatToken = await run(buddy,body,device);
    assert.equal(noChatToken.status,401);
    assert.deepEqual(noChatToken.calls,[]);
  }
});
