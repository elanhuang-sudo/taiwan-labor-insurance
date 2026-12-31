// 驗證 overtime/index.html：直接抽 CORE 與 CALC 區塊，不另抄公式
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
  "\nreturn { calcOvertime: calcOvertime, fmtHours: fmtHours };"
)();

let errors = 0;
function check(name, got, exp) {
  const ok = Math.abs(got - exp) < 1e-9;
  console.log((ok ? "✓ " : "✗ ") + name + "：得到 " + got + (ok ? "" : "，預期 " + exp));
  if (!ok) errors++;
}
function checkTrue(name, cond, detail) {
  console.log((cond ? "✓ " : "✗ ") + name + (cond || !detail ? "" : "：" + detail));
  if (!cond) errors++;
}

function run(inp) {
  return api.calcOvertime(inp);
}
function money(monthly, type, hours, prior) {
  return run({ payType: "monthly", monthly: monthly, type: type, hours: hours, prior: prior || 0 });
}
function hourly(rate, type, hours, prior) {
  return run({ payType: "hourly", hourly: rate, type: type, hours: hours, prior: prior || 0 });
}

console.log("=== 一、月薪 36,000（時薪 150） ===");
check("平日 2h", money(36000, "weekday", 2).amount, 400);
check("平日 4h", money(36000, "weekday", 4).amount, 900);
check("休息日 2h", money(36000, "rest", 2).amount, 400);
check("休息日 8h", money(36000, "rest", 8).amount, 1900);
check("休息日 10h", money(36000, "rest", 10).amount, 2700);
check("國定假日 1h", money(36000, "holiday", 1).amount, 1200);
check("國定假日 8h", money(36000, "holiday", 8).amount, 1200);
check("國定假日 10h", money(36000, "holiday", 10).amount, 1600);

console.log();
console.log("=== 二、時薪制國定假日（205 元） ===");
check("時薪 205、國定假日 1h = 205×2", hourly(205, "holiday", 1).amount, 410);
check("時薪 205、國定假日 8h = 205×8×2", hourly(205, "holiday", 8).amount, 3280);
check("時薪 205、國定假日 13h", hourly(205, "holiday", 13).amount, 4852);
check("時薪 205、平日 2h（4/3）", hourly(205, "weekday", 2).amount, Math.ceil(205 * 4 / 3 * 2 - 1e-9));

console.log();
console.log("=== 三、非整除月薪 30,900（進位） ===");
check("平日 2h = ceil(343.333...)", money(30900, "weekday", 2).amount, 344);
check("平日 4h = ceil(772.5)（各段不先進位）", money(30900, "weekday", 4).amount, 773);

console.log();
console.log("=== 四、46 小時額度 ===");
let r = money(36000, "weekday", 4, 44);
check("已累計 44＋平日 4 → 本次計入", r.counted, 4);
check("  → 累計", r.totalCounted, 48);
check("  → 超過", r.over, 2);
r = money(36000, "holiday", 8, 46);
check("已累計 46＋國定假日 8 → 本次計入 0", r.counted, 0);
check("  → 累計", r.totalCounted, 46);
check("  → 未超過", r.over, 0);
r = money(36000, "holiday", 10, 46);
check("已累計 46＋國定假日 10 → 本次計入 2", r.counted, 2);
check("  → 超過 2", r.over, 2);
r = money(36000, "rest", 6, 46);
check("已累計 46＋休息日 6 → 本次計入 6", r.counted, 6);
check("  → 累計 52", r.totalCounted, 52);
check("  → 超過 6", r.over, 6);
r = money(36000, "regular", 8, 46);
check("例假 8h 不計入", r.counted, 0);

console.log();
console.log("=== 五、每日上限與提醒 ===");
checkTrue("平日 4h 不警告 12 小時上限", !money(36000, "weekday", 4).warnings.some(w => w.includes("12 小時上限")));
checkTrue("平日 5h 警告 12 小時上限", money(36000, "weekday", 5).warnings.some(w => w.includes("12 小時上限")));
checkTrue("休息日 12h 不警告", !money(36000, "rest", 12).warnings.some(w => w.includes("12 小時上限")));
checkTrue("休息日 13h 警告", money(36000, "rest", 13).warnings.some(w => w.includes("12 小時上限")));
checkTrue("國定假日 13h 警告", money(36000, "holiday", 13).warnings.some(w => w.includes("12 小時上限")));
checkTrue("超過 46 小時有警告", money(36000, "weekday", 4, 44).warnings.some(w => w.includes("超過")));
checkTrue("例假有補假與 24 小時提醒", money(36000, "regular", 8).warnings.some(w => w.includes("補假")));
checkTrue("例假提醒含 24 小時", money(36000, "regular", 8).warnings.some(w => w.includes("24 小時")));
checkTrue("國定假日不顯示例假補假警告", !money(36000, "holiday", 8).warnings.some(w => w.includes("補假")));
checkTrue("月薪低於 30,900 警示", money(30000, "weekday", 1).warnings.some(w => w.includes("最低工資")));
checkTrue("時薪低於 205 警示", hourly(200, "weekday", 1).warnings.some(w => w.includes("最低時薪")));

console.log();
console.log("=== 六、空狀態 ===");
checkTrue("月薪 0 → 不計算", run({ payType: "monthly", monthly: 0, type: "weekday", hours: 2 }).ok === false);
checkTrue("時薪 0 → 不計算", run({ payType: "hourly", hourly: 0, type: "weekday", hours: 2 }).ok === false);
checkTrue("時數 0 → 不計算", run({ payType: "monthly", monthly: 36000, type: "weekday", hours: 0 }).ok === false);
checkTrue("時數負數 → 不計算", run({ payType: "monthly", monthly: 36000, type: "weekday", hours: -2 }).ok === false);
checkTrue("月薪 0＋時數 0 → 不計算", run({ payType: "monthly", monthly: 0, type: "weekday", hours: 0 }).ok === false);

console.log();
console.log("=== 七、時薪制平日／休息日 ===");
check("時薪 205、平日 2h", hourly(205, "weekday", 2).amount, Math.ceil(205 * 4 / 3 * 2 - 1e-9));
check("時薪 205、休息日 8h", hourly(205, "rest", 8).amount, Math.ceil(205 * 4 / 3 * 2 + 205 * 5 / 3 * 6 - 1e-9));

console.log();
console.log(errors === 0 ? "全部通過 ✔" : ("共 " + errors + " 個錯誤 ✘"));
process.exit(errors === 0 ? 0 : 1);
