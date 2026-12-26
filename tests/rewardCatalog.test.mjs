import assert from "node:assert/strict";
import test from "node:test";
import * as lucide from "lucide-react";
import { categoryOf, groupForIcon, rewardGroups } from "../src/rewardCatalog.ts";

test("every icon is distinct, available in Lucide and resolves to its own group", () => {
  const names = new Set();
  assert.equal(new Set(rewardGroups.map(group => group.name)).size, 10);
  for (const group of rewardGroups) {
    assert.equal(group.icons.length, 6);
    for (const { name, label } of group.icons) {
      assert.ok(label.trim());
      assert.ok(Object.hasOwn(lucide, name), name);
      assert.equal(groupForIcon(name), group);
      names.add(name);
    }
  }
  assert.equal(names.size, 60);
});

test("each parent template uses an icon in its category and a positive integer cost", () => {
  const titles = new Set();
  for (const group of rewardGroups) {
    assert.equal(group.templates.length, 2);
    for (const template of group.templates) {
      assert.ok(group.icons.some(icon => icon.name === template.icon));
      assert.ok(Number.isInteger(template.pointsCost) && template.pointsCost > 0);
      assert.ok(template.title.trim());
      titles.add(template.title);
    }
  }
  assert.equal(titles.size, 20);
});

test("infer old rewards by icon without overriding a parent's own category", () => {
  const legacy = {
    Gift: "玩具礼物", Tv: "动画游戏", Gamepad2: "动画游戏", Popcorn: "动画游戏",
    Cookie: "美食零嘴", IceCreamBowl: "美食零嘴", BookOpen: "阅读学习", Palette: "创意手作",
    Music: "创意手作", Ticket: "特别体验", Trophy: "运动健身",
  };
  for (const [icon, name] of Object.entries(legacy)) assert.equal(categoryOf({ icon }), name);
  assert.equal(categoryOf({ category: "周末限定", icon: "Tv" }), "周末限定");
  assert.equal(categoryOf({ category: "亲子时光", icon: "Tv" }), "亲子时光");
  assert.equal(categoryOf({ category: "  ", icon: "Tv" }), "动画游戏");
  for (const icon of [null, undefined, "", "unknown", "toString", "__proto__"]) {
    assert.equal(groupForIcon(icon), groupForIcon("Gift"));
  }
});
