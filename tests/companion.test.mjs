import test from "node:test";
import assert from "node:assert/strict";
import { fetchCloudData, restoreCloudBackup, saveCompanion, saveWish, updateCloudSettings } from "../src/supabase.ts";
import { parseBackup } from "../src/backup.ts";
import {
  companionProgress, companionSpecies, growCompanion, hatchDue, validCompanion, validCompanionName, stages,
} from "../src/companionLogic.ts";

const day = "2026-05-03";

test("破壳只在到达门槛或曾见过蛋且错过破壳时自动触发，已看过或老伙伴不重复弹出", () => {
  assert.equal(hatchDue(6, "egg"), false);
  assert.equal(hatchDue(7, null), true);
  assert.equal(hatchDue(7, "egg"), true);
  assert.equal(hatchDue(8, "egg"), true);
  assert.equal(hatchDue(7, "seen"), false);
  assert.equal(hatchDue(8, "seen"), false);
  assert.equal(hatchDue(90, null), false);
});

const at = (time, date = day) => new Date(date + "T" + time).toISOString();
const next = "2026-05-04";
const profile = { adoptedAt: at("17:00"), days: [], outfit: "plain", name: "小星" };
const done = (endTime) => ({ id: "one", status: "completed", startDate: day, endTime });
const session = (...segments) => ({ id: "session:time", status: "paused", startDate: day, segments });

test("adoption starts at zero even with earlier activity on the same date", () => {
  const history = [
    done(at("16:45")), done(profile.adoptedAt), done(at("17:21")),
    { ...done(at("16:00")), actualMinutes: 120 },
    { ...done(), actualMinutes: 100 },
    { id: "a", status: "running", startTime: at("17:01") },
    session({ start: at("15:30"), end: at("16:15") }),
    session({ start: at("16:30"), end: at("17:00:59") }),
  ];
  const atAdoption = growCompanion(profile, history, Date.parse(profile.adoptedAt));
  const after = growCompanion(atAdoption, history, Date.parse(at("17:20")));
  assert.equal(after, profile);
  assert.equal(companionProgress(after.days.length).xp, 0);
});

test("saved intervals and completion stamps count once, never reducing EXP on deletion or a break", () => {
  const records = [
    session({ start: at("16:58"), end: at("17:00:40") }),
    session({ start: at("17:10"), end: at("17:10:20"), estimated: true }),
  ];
  const now = Date.parse(at("18:00", next));
  const first = growCompanion(profile, records, now);
  assert.deepEqual(first.days, [day]);
  assert.deepEqual(profile.days, []);
  assert.equal(growCompanion(first, [done(at("19:00")), ...records], now), first);
  const second = growCompanion(first, [done(at("17:00", next)), done(at("17:03", next))], now);
  assert.deepEqual(second.days, [day, next]);
  const later = growCompanion(second, [], Date.parse(at("18:00", "2027-04-02")));
  assert.equal(later, second);
  assert.equal(companionProgress(later.days.length).xp, 20);
});

test("count a minute of total time from either side of midnight, not an empty session", () => {
  const now = Date.parse(at("00:12", next));
  const empty = { ...done(at("17:30")), id: "session:abc" };
  assert.equal(growCompanion(profile, [empty], now), profile);
  const cross = session({ start: at("23:59"), end: at("00:01", next) });
  assert.deepEqual(growCompanion(profile, [cross], now).days, [day, next]);
  const short = session({ start: at("23:59:30"), end: at("00:00:30", next) });
  assert.equal(growCompanion(profile, [short], now), profile);
});

test("stages and equipment unlock over a year of participation, without resetting accumulated experience", () => {
  const days = [];
  assert.deepEqual(stages.map(s=>s.days), [0,7,30,90,180,365]);
  for (let i = 0; i <= 400; i++) {
    const result = companionProgress(i);
    if (i > 0) days.push(new Date(Date.UTC(2026,4,3+i)).toISOString().slice(0,10));
    assert.equal(result.xp, i * 10);
    assert.ok(result.progress >= 0 && result.progress <= 1);
    assert.ok(validCompanion({ ...profile, days, outfit: result.stage.outfit }));
    if (result.next) {
      assert.ok(!validCompanion({ ...profile, days, outfit: result.next.outfit }));
      assert.equal(result.remaining, result.next.days-i);
    } else {
      assert.equal(result.level, 6);
      assert.equal(result.progress, 1);
      assert.equal(result.remaining, 0);
    }
  }
});

test("bad profile data, invalid names, duplicates and locked outfits cannot be restored", () => {
  assert.ok(validCompanionName("星⭐🐾"));
  for (const name of ["", " 太空", "换\n行", "01234567890", 2]) assert.ok(!validCompanionName(name));
  for (const override of [
    {days: [day,day]}, {days: ["2026-02-30"]}, {days:null}, {adoptedAt:"bad"},
    {outfit:"crown"}, {outfit:"alien"}, {name:"\u0000"}, {name:"\ud800"},
  ]) assert.ok(!validCompanion({ ...profile,...override }));
});

// Exercise the real PostgREST URL, including revision matching, without cloud I/O.
function mockSettings(t) {
  const tables = { family_settings: [], family_rewards: [] };
  const prefixes = [];
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const url = new URL(input);
    const table = url.pathname.split("/").at(-1);
    const query = url.searchParams;
    const rows = tables[table] ??= [];
    const values = init.body && JSON.parse(init.body);
    const matches = rows.filter(row => [...query].every(([field, expression]) => {
      if (expression.startsWith("eq.")) return row[field] === expression.slice(3);
      if (expression.startsWith("like.")) {
        assert.equal(field, "child_name");
        assert.match(expression,/^like\.\{"revision":"[0-9a-f-]{36}",[%*]$/);
        const prefix = expression.slice(5,-1);
        prefixes.push(prefix);
        return row[field].startsWith(prefix);
      }
      return true;
    }));
    if (init.method === "GET") return Response.json(matches, {
      headers: { "content-range": matches.length ? "0-" + (matches.length-1) + "/" + matches.length : "*/0" },
    });
    if (init.method === "DELETE") tables[table] = rows.filter(row=>!matches.includes(row));
    if (init.method === "PATCH") matches.forEach(row=>Object.assign(row,values));
    if (init.method === "POST") {
      const ignore = new Headers(init.headers).get("prefer")?.includes("resolution=ignore-duplicates");
      matches.length = 0;
      for (const value of values) {
        const prior = rows.find(r=>r.id===value.id && r.family_code===value.family_code);
        if (!prior) rows.push(value);
        else if (ignore) continue;
        else Object.assign(prior,value);
        matches.push(value);
      }
    }
    return query.has("select") ? Response.json(matches.map(({id})=>({id}))) : new Response(null, { status:204 });
  });
  return { tables,prefixes };
}

async function loadSettings(family) {
  const { settings } = await fetchCloudData(family);
  assert.equal(settings.length,1);
  return settings[0];
}

test("all six companion species survive adoption, daily XP, JSON backup and restore", async t=>{
  mockSettings(t);
  assert.deepEqual(companionSpecies,["rabbit","cat","panda","fox","dino","penguin"]);
  for (const species of companionSpecies) {
    await updateCloudSettings(species,{id:"default",childName:"小孩"});
    const pet = {...profile,species};
    assert.equal(await saveCompanion(species,undefined,pet),true);
    const adopted = (await loadSettings(species)).companion;
    assert.equal(adopted.species,species);
    assert.deepEqual(adopted.days,[]);
    const grown = growCompanion(adopted,[done(at("17:01"))],Date.parse(at("18:00")));
    assert.equal(grown.species,species);
    assert.equal(await saveCompanion(species,adopted,grown),true);
    const data = await fetchCloudData(species);
    data.rewards = [{id:"books",title:"新书",pointsCost:20,enabled:true}];
    const copy = parseBackup(JSON.stringify(data));
    assert.equal(copy.settings[0].companion.species,species);
    await restoreCloudBackup("new-family",copy,"overwrite");
    const restored = (await loadSettings("new-family")).companion;
    assert.equal(restored.species,species);
    assert.deepEqual(restored.days,[day]);
    assert.equal(restored.adoptedAt,profile.adoptedAt);
  }
});

test("changing an old companion's species keeps its days and outfit and resists stale updates", async t=>{
  mockSettings(t);
  const days = Array.from({length:7},(_,i)=>day.slice(0,9)+(i+3));
  const legacy = {...profile,days,outfit:"sprout"};
  await updateCloudSettings("family",{id:"default",childName:"小孩"});
  assert.equal(await saveCompanion("family",undefined,legacy),true);
  const original = (await loadSettings("family")).companion;
  assert.equal(original.species,undefined);
  assert.equal(await saveCompanion("family",original,{...legacy,species:"cat"}),true);
  assert.equal(await saveCompanion("family",original,{...legacy,species:"penguin"}),false);
  const cat = (await loadSettings("family")).companion;
  assert.equal(await saveCompanion("family",cat,{...legacy,name:"小猫"}),true);
  const current = (await loadSettings("family")).companion;
  assert.equal(current.species,"cat");
  assert.deepEqual(current.days,days);
  assert.equal(current.outfit,"sprout");
  assert.equal(companionProgress(current.days.length).xp,70);
  assert.equal(await saveCompanion("family",current,{...current,species:"rabbit"}),true);
  assert.equal((await loadSettings("family")).companion.species,"rabbit");
});

test("invalid species are rejected before a cloud write or destructive restore",async t=>{
  const {tables} = mockSettings(t);
  await updateCloudSettings("family",{id:"default",childName:"小孩"});
  const before = structuredClone(tables.family_settings);
  for (const species of [null,0,"","CAT","tiger",["dino"]]) {
    const companion = {...profile,species};
    assert.equal(validCompanion(companion),false);
    await assert.rejects(saveCompanion("family",undefined,companion));
    const bad = {
      settings:[{id:"default",childName:"别的名字",companion}],
      tasks:[],exams:[],badges:[],rewards:[{id:"books",title:"新书",pointsCost:20,enabled:true}],
    };
    assert.throws(()=>parseBackup(JSON.stringify(bad)),/companion/);
    await assert.rejects(restoreCloudBackup("family",bad,"overwrite"),/companion/);
  }
  assert.deepEqual(tables.family_settings,before);
});

test("simultaneous adoption and renaming preserve the first write and isolate family preferences", async t=>{
  const {prefixes} = mockSettings(t);
  const basic = {id:"default",childName:"小孩",badgeStartDate:day};
  await updateCloudSettings("family",basic);
  await updateCloudSettings("other",basic);
  assert.equal((await loadSettings("family")).companion,undefined);
  const race = await Promise.all([saveCompanion("family",undefined,profile),saveCompanion("family",undefined,profile)]);
  assert.deepEqual(race.sort(),[false,true]);
  await saveWish("family","zoo");
  const first = await loadSettings("family");
  assert.equal(first.childName,basic.childName);
  assert.equal(first.wishId,"zoo");
  assert.ok(validCompanion(first.companion));
  assert.equal((await loadSettings("other")).companion,undefined);
  const grown = growCompanion(first.companion,[done(at("17:01"))],Date.parse(at("18:00")));
  assert.equal(await saveCompanion("family",first.companion,grown),true);
  assert.equal(await saveCompanion("family",first.companion,{...first.companion,name:"过时的名称"}),false);
  assert.equal(await saveCompanion("family",undefined,profile),false);
  const second = await loadSettings("family");
  assert.notEqual(first.companion.revision,second.companion.revision);
  assert.deepEqual(second.companion.days,[day]);
  assert.equal(second.companion.name,profile.name);
  assert.ok(prefixes.length >= 2);
  await assert.rejects(saveCompanion("family",second.companion,{...second.companion,days:[]}));
  await assert.rejects(saveCompanion("family",second.companion,{...second.companion,adoptedAt:at("12:10")}));
  assert.equal(await saveCompanion("family",second.companion,{...second.companion,name:"小彩虹"}),true);
  await updateCloudSettings("family",{...basic,childName:"我的名字"});
  const final = await loadSettings("family");
  assert.equal(final.companion.name,"小彩虹");
  assert.equal(final.wishId,"zoo");
  await saveWish("family","",final.wishId);
  const removed = await loadSettings("family");
  assert.equal(removed.wishId,undefined);
  assert.deepEqual(removed.companion,final.companion);
});

test("a merged backup preserves current companion, overwrite restores settings with a fresh revision", async t=>{
  mockSettings(t);
  const backup = {
    settings:[{id:"default",childName:"小孩",companion:{...profile,days:[day]},wishId:"zoo"}],
    tasks:[],exams:[],badges:[],rewards:[{id:"zoo",title:"动物园",pointsCost:10,enabled:true}],
  };
  await restoreCloudBackup("family",backup,"merge");
  const older = parseBackup(JSON.stringify(await fetchCloudData("family")));
  const first = older.settings[0].companion;
  assert.ok(first.revision);
  assert.deepEqual(first.days,[day]);
  assert.equal(await saveCompanion("family",first,{ ...first,days:[day,next] }),true);
  await saveWish("family","a");
  await restoreCloudBackup("family",older,"merge");
  const merged = await loadSettings("family");
  assert.deepEqual(merged.companion.days,[day,next]);
  assert.equal(merged.wishId,"a");
  await restoreCloudBackup("family",older,"overwrite");
  const restored = await loadSettings("family");
  assert.deepEqual(restored.companion.days,[day]);
  assert.notEqual(restored.companion.revision,first.revision);
  assert.equal(restored.wishId,"zoo");
  assert.equal(await saveCompanion("family",first,{...first,name:"过期存档"}),false);
  const malicious = {...backup,settings:[{...backup.settings[0],companion:{...first,revision:"%"}}]};
  await assert.rejects(restoreCloudBackup("family",malicious,"overwrite"));
  assert.deepEqual(await loadSettings("family"),restored);
});
