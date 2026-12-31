// 驗證 annual-leave/index.html：直接抽 CORE 與 CALC 區塊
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
  "\nreturn { Core: Core, leavePeriod: leavePeriod, anniversaryLeave: anniversaryLeave, calendarLeave: calendarLeave, leavePayout: leavePayout };"
)();
const Core = api.Core;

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
const D = Core.parseDate;
function ann(hire, base) {
  return api.anniversaryLeave(D(hire), D(base));
}

console.log("=== 一、法定特休天數（到職 2026-01-01） ===");
check("滿 5 個月（2026-06-01）", ann("2026-01-01", "2026-06-01").days, 0);
check("滿 6 個月（2026-07-01）", ann("2026-01-01", "2026-07-01").days, 3);
check("滿 1 年（2027-01-01）", ann("2026-01-01", "2027-01-01").days, 7);
check("滿 2 年（2028-01-01）", ann("2026-01-01", "2028-01-01").days, 10);
check("滿 3 年（2029-01-01）", ann("2026-01-01", "2029-01-01").days, 14);
check("滿 5 年（2031-01-01）", ann("2026-01-01", "2031-01-01").days, 15);
check("滿 10 年（2036-01-01）", ann("2026-01-01", "2036-01-01").days, 16);
check("滿 24 年（2050-01-01）", ann("2026-01-01", "2050-01-01").days, 30);
check("滿 30 年（2056-01-01）", ann("2026-01-01", "2056-01-01").days, 30);

console.log();
console.log("=== 二、週年制期間與下一次增加 ===");
let a = ann("2026-01-01", "2026-07-01");
checkStr("滿 6 個月期間起", Core.fmtDate(a.period.start), "2026-07-01");
checkStr("滿 6 個月期間訖（不含）", Core.fmtDate(a.period.end), "2027-01-01");
checkStr("下一次增加日", Core.fmtDate(a.next.date), "2027-01-01");
check("下一次增加天數", a.next.days, 7);
a = ann("2026-01-01", "2029-01-01");
checkStr("滿 3 年（14 天）下一次增加日", Core.fmtDate(a.next.date), "2031-01-01");
check("下一次增加天數（跨過同為 14 天的年度）", a.next.days, 15);
a = ann("2026-01-01", "2050-01-01");
checkTrue("滿 24 年已達 30 天，無下一次增加", a.next === null);
check("到職當日（0 天）", ann("2026-01-01", "2026-01-01").days, 0);
checkStr("到職當日下一次增加", Core.fmtDate(ann("2026-01-01", "2026-01-01").next.date), "2026-07-01");
checkTrue("到職日晚於基準日 → null", ann("2026-02-01", "2026-01-01") === null);

console.log();
console.log("=== 三、月底與閏年 ===");
check("1/31 到職、7/31 基準 → 6 個月（3 天）", ann("2026-01-31", "2026-07-31").days, 3);
a = ann("2026-01-31", "2026-07-30");
check("1/31 到職、7/30 基準 → 未滿 6 個月（0 天）", a.days, 0);
check("閏年 2024-02-29 到職、2025-02-28 基準 → 7 天", ann("2024-02-29", "2025-02-28").days, 7);
check("2024-02-29 到職、2025-02-27 基準 → 仍 3 天", ann("2024-02-29", "2025-02-27").days, 3);
const ymd = Core.ymdDiff(D("2026-01-31"), D("2026-07-31"));
check("ymdDiff 1/31→7/31 為 6 個月", ymd.y * 12 + ymd.m + ymd.d * 0, 6);
check("ymdDiff 1/31→7/31 日數為 0", ymd.d, 0);

console.log();
console.log("=== 四、曆年制比例 ===");
let c = api.calendarLeave(D("2017-07-01"), 2018);
check("2017-07-01 到職、2018 年度 ≈ 6.53 天", Math.round(c.days * 100) / 100, 6.53);
check("  2018 年度分攤筆數", c.rows.length, 2);
check("  首筆（3 天全落在 2018）貢獻", Math.round(c.rows[0].contrib * 100) / 100, 3);
check("  次筆 7 天 × 184/365", Math.round(c.rows[1].contrib * 100) / 100, 3.53);
c = api.calendarLeave(D("2026-06-01"), 2026);
check("2026-06-01 到職、2026 年度 ≈ 0.51 天", Math.round(c.days * 100) / 100, 0.51);
c = api.calendarLeave(D("2026-01-01"), 2026);
check("2026-01-01 到職、2026 年度 = 3 天", Math.round(c.days * 100) / 100, 3);
c = api.calendarLeave(D("2026-06-01"), 2027);
checkTrue("2026-06-01 到職、2027 年度有分攤", c.rows.length >= 2 && c.days > 0);
check("2026-06-01 到職、2025 年度（到職前）= 0", api.calendarLeave(D("2026-06-01"), 2025).days, 0);

console.log();
console.log("=== 五、未休折現 ===");
let p = api.leavePayout(36000, 0.5);
check("36,000 × 0.5 天 = 600", p.amount, 600);
p = api.leavePayout(40000, 1);
check("40,000 × 1 天 = 1,334（ceil）", p.amount, 1334);
p = api.leavePayout(36000, 0);
check("未休 0 天 → 0 元（有效 0）", p.amount, 0);
checkTrue("月薪 0 → 不計算", api.leavePayout(0, 1) === null);
checkTrue("月薪負數 → 不計算", api.leavePayout(-100, 1) === null);
p = api.leavePayout(30000, 2.5);
check("30,000 × 2.5 天 = 2,500", p.amount, 2500);

console.log();
console.log("=== 六、天數表上限 ===");
const hire = D("2026-01-01");
check("n=10 → 16 天", api.leavePeriod(hire, 10).days, 16);
check("n=23 → 29 天", api.leavePeriod(hire, 23).days, 29);
check("n=24 → 30 天", api.leavePeriod(hire, 24).days, 30);
check("n=30 → 30 天", api.leavePeriod(hire, 30).days, 30);

console.log();
console.log(errors === 0 ? "全部通過 ✔" : ("共 " + errors + " 個錯誤 ✘"));
process.exit(errors === 0 ? 0 : 1);
