/**
 * Lightweight city-resolution checks (no Next path aliases).
 * Mirrors SEED + free-text matching used by opt-patch/lib/coach-city.ts.
 */
import assert from "node:assert/strict";
import test from "node:test";

const SEED = { xu_shudong: "wuxi", nan_ge: "wuxi" };
const CITIES = [
  { id: "wuxi", zh: "无锡", aliases: ["wuxi", "无锡"] },
  { id: "shanghai", zh: "上海", aliases: ["shanghai", "上海"] },
  { id: "beijing", zh: "北京", aliases: ["beijing", "北京"] },
];

function resolve(fields) {
  const explicit = String(fields.cityId || "").trim();
  if (explicit && CITIES.some((c) => c.id === explicit)) return explicit;
  const cityRaw = String(fields.city || "").trim();
  if (cityRaw) {
    for (const c of CITIES) {
      if (c.zh === cityRaw || c.aliases.includes(cityRaw.toLowerCase())) return c.id;
      if (c.aliases.some((a) => cityRaw.includes(a))) return c.id;
    }
  }
  const blob = [fields.city, fields.styleTagline, fields.achievements]
    .map((s) => String(s || ""))
    .join(" ");
  for (const c of CITIES) {
    for (const a of c.aliases) {
      if (blob.includes(a) || blob.includes(c.zh)) return c.id;
    }
  }
  return SEED[fields.coachId] || null;
}

function filterByCity(list, cityId) {
  if (!cityId) return list;
  return list.filter((c) => resolve(c) === cityId);
}

test("seed coaches resolve to wuxi", () => {
  assert.equal(resolve({ coachId: "xu_shudong" }), "wuxi");
  assert.equal(resolve({ coachId: "nan_ge" }), "wuxi");
});

test("free-text city 无锡 maps to wuxi", () => {
  assert.equal(
    resolve({ coachId: "c_test", city: "无锡", styleTagline: "无锡 · 锡山区 · t立方" }),
    "wuxi",
  );
});

test("city filter keeps same-city only; AI not in list", () => {
  const published = [
    { coachId: "xu_shudong", displayName: "许曙东" },
    { coachId: "c_sh", city: "上海", displayName: "沪教练" },
  ];
  const wuxi = filterByCity(published, "wuxi");
  assert.equal(wuxi.length, 1);
  assert.equal(wuxi[0].coachId, "xu_shudong");
  const sh = filterByCity(published, "shanghai");
  assert.equal(sh.length, 1);
  assert.equal(sh[0].coachId, "c_sh");
});

test("changing city drops out-of-city modal selections", () => {
  const list = [
    { coachId: "xu_shudong" },
    { coachId: "c_sh", city: "上海" },
  ];
  const selected = ["xu_shudong", "c_sh"];
  const nextCity = "shanghai";
  const allowed = new Set(filterByCity(list, nextCity).map((c) => c.coachId));
  const kept = selected.filter((id) => allowed.has(id));
  assert.deepEqual(kept, ["c_sh"]);
});
