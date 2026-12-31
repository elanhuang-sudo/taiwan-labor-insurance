// 驗證 severance/index.html：直接抽 CORE 與 CALC 區塊
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");

function block(name) {
  const re = new RegExp("/\\* " + name + "-BEGIN \\*/([\\s\\S]*?)/\\* " + name + "-END \\*/");
  const m = html.match(re);
  if (!m) throw new Error("找不到 " + name + " 區塊");
  return m[1];
}

const api = new Function(
  block("CORE") + "\n" + block("CALC") +
  "\nreturn { Core: Core, calcSeverance: calcSeverance };"
)();
const Core = api.Core;
const D = Core.parseDate;

let errors = 0;
function check(name, got, exp) {
  const ok = Math.abs(got - exp) < 1e-6;
  console.log((ok ? "✓ " : "✗ ") + name + "：得到 " + got + (ok ? "" : "，預期 " + exp));
  if (!ok) errors++;
}
function checkStr(name, got, exp) {
  const ok = got === exp;
  console.log((ok ? "✓ " : "✗ ") + name + "：得到 " + got + (ok ? "" : "，預期 " + exp));
  if (!ok) errors++;
}
function checkTrue(name, cond, detail) {
  console.log((cond ? "✓ " : "✗ ") + name + (cond || !detail ? "" : "：" + detail));
  if (!cond) errors++;
}
function run(hire, leave, opts) {
  const o = opts || {};
  return api.calcSeverance({
    hire: D(hire), leave: D(leave),
    avgWage: o.avgWage === undefined ? 36000 : o.avgWage,
    lastNormalWage: o.lastNormalWage || 0,
    actualNoticeDays: o.actualNoticeDays || 0,
    disaster: !!o.disaster
  });
}

console.log("=== 一、年資與新制資遣費（平均工資 36,000） ===");
let r = run("2026-01-01", "2026-02-28");
check("2 個月 → 預告 0 天", r.noticeDays, 0);
check("  基數 = 2/12×0.5", Math.round(r.base * 1e6) / 1e6, 0.083333);
check("  資遣費 = 3,000（ceil）", r.severance, 3000);

r = run("2026-01-01", "2026-06-30");
check("6 個月 → 預告 10 天", r.noticeDays, 10);
check("  基數 0.25", r.base, 0.25);
check("  資遣費 9,000", r.severance, 9000);

r = run("2026-01-01", "2027-12-31");
check("2 年 → 預告 20 天", r.noticeDays, 20);
check("  基數 1.0", r.base, 1);
check("  資遣費 36,000", r.severance, 36000);

r = run("2026-01-01", "2030-12-31");
check("5 年 → 預告 30 天", r.noticeDays, 30);
check("  基數 2.5", r.base, 2.5);
check("  資遣費 90,000", r.severance, 90000);

r = run("2026-01-01", "2040-12-31");
check("15 年 → 基數上限 6.0", r.base, 6);
check("  資遣費 216,000", r.severance, 216000);

r = run("2026-01-01", "2026-03-30");
check("到職 2 個月 30 日（含首尾）→ 預告 0 天", r.noticeDays, 0);
check("  基數 0.125", r.base, 0.125);
check("  資遣費 = ceil(36000×0.125)", r.severance, 4500);

console.log();
console.log("=== 二、預告邊界 ===");
r = run("2026-01-01", "2026-03-31");
check("含首尾滿 3 個月 → 10 天", r.noticeDays, 10);
r = run("2026-01-01", "2026-12-31");
check("含首尾滿 1 年 → 20 天", r.noticeDays, 20);
r = run("2026-01-01", "2028-12-31");
check("含首尾滿 3 年 → 30 天", r.noticeDays, 30);
r = run("2026-01-01", "2028-12-30");
check("3 年少 1 日 → 20 天", r.noticeDays, 20);

console.log();
console.log("=== 三、年資換算式與月底 ===");
r = run("2026-01-01", "2029-07-15");
check("3 年 6 個月 15 天 → 換算年資", Math.round(r.convertedYears * 1e6) / 1e6, Math.round((3 + (6 + 15 / 30) / 12) * 1e6) / 1e6);
r = run("2026-01-31", "2026-03-01");
// 1/31→3/2（含 3/1）: ymdDiff 0y1m2d
check("1/31 到職、3/1 離職（含首尾）→ 年資日數", r.serviceDays, 30);
check("  年資月數（ymd）", r.ymd.m, 1);
check("  年資日數（ymd）", r.ymd.d, 2);

console.log();
console.log("=== 四、預告工資 ===");
r = run("2026-01-01", "2027-12-31", { avgWage: 36000, actualNoticeDays: 0 });
check("2 年、未預告：20 天 × 1,200", r.noticePay, 24000);
r = run("2026-01-01", "2027-12-31", { avgWage: 36000, actualNoticeDays: 10 });
check("2 年、已預告 10 天：不足 10 天", r.noticePay, 12000);
r = run("2026-01-01", "2027-12-31", { avgWage: 36000, lastNormalWage: 42000, actualNoticeDays: 0 });
check("最近一個月正常工資 42,000 → 一日 1,400，20 天 28,000", r.noticePay, 28000);
r = run("2026-01-01", "2027-12-31", { avgWage: 36000, lastNormalWage: 30000, actualNoticeDays: 0 });
check("最近一個月正常工資 30,000（低於平均）→ 仍用 1,200", r.noticePay, 24000);
r = run("2026-01-01", "2027-12-31", { avgWage: 36000, actualNoticeDays: 20 });
check("已足額預告 20 天 → 預告工資 0", r.noticePay, 0);
r = run("2026-01-01", "2027-12-31", { avgWage: 0, actualNoticeDays: 20 });
check("已足額預告、平均工資 0 → 預告工資仍為 0", r.noticePay, 0);
r = run("2026-01-01", "2027-12-31", { avgWage: 0, actualNoticeDays: 0 });
checkTrue("未預告、平均工資 0 → 預告工資不可計算（null）", r.noticePay === null);
r = run("2026-01-01", "2026-02-28", { avgWage: 36000, actualNoticeDays: 0 });
check("2 個月（未滿 3 個月）→ 預告 0、預告工資 0", r.noticePay, 0);

console.log();
console.log("=== 五、資遣通報與發放期限 ===");
r = run("2025-01-01", "2026-01-11");
checkStr("離職前 10 日通報", Core.fmtDate(r.reportDate), "2026-01-01");
checkStr("離職日後 30 日發放", Core.fmtDate(r.dueDate), "2026-02-10");
r = run("2026-01-03", "2026-01-11");
checkStr("到職未滿 10 日（含首尾 9 日）→ 規則", r.reportRule, "under10");
checkStr("  通報截止 = 離職日 + 3", Core.fmtDate(r.reportDate), "2026-01-14");
r = run("2025-01-01", "2026-01-11", { disaster: true });
checkStr("天災事變 → 規則", r.reportRule, "disaster");
checkStr("  通報截止 = 離職日 + 3", Core.fmtDate(r.reportDate), "2026-01-14");
r = run("2025-01-01", "2026-01-11", { disaster: false });
checkStr("一般情形規則", r.reportRule, "normal");

console.log();
console.log("=== 六、空狀態與錯誤 ===");
checkTrue("日期未填 → ok false", api.calcSeverance({ hire: null, leave: null }).ok === false);
checkTrue("離職日早於到職日 → order", api.calcSeverance({ hire: D("2026-02-01"), leave: D("2026-01-01") }).reason === "order");
r = run("2026-01-01", "2026-06-30", { avgWage: 0 });
checkTrue("平均工資 0 → 資遣費 null", r.severance === null);
checkTrue("年資已算出來", r.ymd.m === 6);

console.log();
console.log(errors === 0 ? "全部通過 ✔" : ("共 " + errors + " 個錯誤 ✘"));
process.exit(errors === 0 ? 0 : 1);
