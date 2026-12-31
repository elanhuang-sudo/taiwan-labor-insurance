// 驗證 other-withholding/index.html：直接抽 CORE 與 CALC 區塊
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
  "\nreturn { Core: Core, calcWithholding: calcWithholding, whMinGross: whMinGross, whCalcAt: whCalcAt, whTax: whTax, whHealth: whHealth, whBreakpoints: whBreakpoints };"
)();
const Core = api.Core;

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

function run(opts) {
  return api.calcWithholding(Object.assign({
    key: "9A", resident: true, mode: "gross", amount: 20000,
    healthObject: true, union: false, monthlyInsured: 0, bonusPaid: 0
  }, opts || {}));
}

console.log("=== 一、9A 執行業務（居住者） ===");
let r = run({ amount: 20000 });
check("20,000 → 稅 0", r.tax, 0);
check("  健保 422", r.fee, 422);
check("  實拿 19,578", r.net, 19578);
r = run({ amount: 20010 });
check("20,010 → 稅 2,001", r.tax, 2001);
check("  健保 422", r.fee, 422);
check("  實拿 17,587", r.net, 17587);
r = run({ amount: 20010, union: true });
check("工會免扣 → 健保 0", r.fee, 0);
check("  稅不變 2,001", r.tax, 2001);
r = run({ amount: 20026 });
check("健保四捨五入：20,026 → 423", r.fee, 423);
r = run({ amount: 20020 });
check("稅額進位：20,020 → 2,002", r.tax, 2002);

console.log();
console.log("=== 二、9B 非居住者 5,000 門檻 ===");
r = run({ key: "9B", resident: false, amount: 5000 });
check("5,000 → 稅 0", r.tax, 0);
check("  健保 0（未達 20,000）", r.fee, 0);
check("  實拿 5,000", r.net, 5000);
r = run({ key: "9B", resident: false, amount: 5001 });
check("5,001 → 稅 1,000", r.tax, 1000);
check("  健保 0", r.fee, 0);
r = run({ key: "9B", resident: true, amount: 20010 });
check("9B 居住者 20,010 → 稅 2,001", r.tax, 2001);
check("  健保 422", r.fee, 422);

console.log();
console.log("=== 三、91 競技中獎不課二代健保 ===");
r = run({ key: "91", amount: 20010 });
check("91 20,010 → 稅 2,001", r.tax, 2001);
check("  健保 0", r.fee, 0);
r = run({ key: "91", amount: 20010, healthObject: false });
check("  健保 0（未勾保險對象也一樣）", r.fee, 0);

console.log();
console.log("=== 四、5A 利息：工會不免扣 ===");
r = run({ key: "5A", amount: 20010, union: true });
check("5A 20,010 勾工會 → 稅 2,001", r.tax, 2001);
check("  健保仍 422", r.fee, 422);
r = run({ key: "5A", amount: 20010, union: true, healthObject: false });
check("  非健保對象 → 健保 0", r.fee, 0);

console.log();
console.log("=== 五、50 兼職 ===");
r = run({ key: "50P", amount: 90500 });
check("90,500 → 稅 0", r.tax, 0);
check("  健保 1,910", r.fee, 1910);
r = run({ key: "50P", amount: 90501 });
check("90,501 → 稅 4,525", r.tax, 4525);
check("  健保 1,910", r.fee, 1910);
r = run({ key: "50P", amount: 30899 });
check("30,899 → 健保 0", r.fee, 0);
r = run({ key: "50P", amount: 30900 });
check("30,900 → 健保 652", r.fee, 652);
r = run({ key: "50P", amount: 50000, union: true });
check("50P 工會 → 健保 0", r.fee, 0);
r = run({ key: "50P", resident: false, amount: 46350 });
check("非居住者 46,350 → 稅 6%（2,781）", r.tax, 2781);
r = run({ key: "50P", resident: false, amount: 46351 });
check("非居住者 46,351 → 稅 18%（8,343）", r.tax, 8343);
r = run({ key: "50P", resident: false, amount: 46350 });
check("  46,350 健保 978", r.fee, 978);

console.log();
console.log("=== 六、50 獎金（4 倍門檻） ===");
r = run({ key: "50B", amount: 30000, monthlyInsured: 30900, bonusPaid: 100000 });
check("月投保 30,900、本年已領 100,000、本次 30,000 → 門檻 123,600", r.health.quota, 123600);
check("  超過門檻 6,400", r.health.over, 6400);
check("  費基 6,400", r.health.base, 6400);
check("  健保 135", r.fee, 135);
r = run({ key: "50B", amount: 30000, monthlyInsured: 0, bonusPaid: 0 });
check("月投保 0 → 健保不可計算（null）", r.fee === null ? 1 : 0, 1);
check("  稅額仍可算：30,000 未達 90,501 → 0", r.tax, 0);
r = run({ key: "50B", amount: 200000, monthlyInsured: 0, bonusPaid: 0 });
check("月投保 0、20 萬 → 稅 10,000", r.tax, 10000);
check("  健保 null", r.fee === null ? 1 : 0, 1);
r = run({ key: "50B", amount: 200000, monthlyInsured: 30900, bonusPaid: 0, union: true });
check("獎金無工會免扣：月投保 30,900、本次 200,000 → 超過 76,400", r.health.over, 76400);
check("  費基 76,400", r.health.base, 76400);
check("  健保 1,612", r.fee, 1612);
check("  稅 10,000", r.tax, 10000);

console.log();
console.log("=== 七、上限 1,000 萬 ===");
r = run({ key: "5A", amount: 20000000 });
check("5A 2,000 萬 → 稅 2,000,000", r.tax, 2000000);
check("  健保費基上限 1,000 萬 → 211,000", r.fee, 211000);
r = run({ key: "9A", resident: false, amount: 10000001 });
check("9A 非居住者 10,000,001 → 稅 2,000,000", r.tax, 2000000);
check("  健保 211,000", r.fee, 211000);

console.log();
console.log("=== 八、實拿反推 ===");
r = run({ mode: "net", amount: 19578 });
check("9A 居住者目標 19,578 → 毛額 19,578", r.gross, 19578);
check("  稅 0", r.tax, 0);
r = run({ mode: "net", amount: 20000 });
check("9A 居住者目標 20,000 → 毛額 22,755", r.gross, 22755);
check("  稅 2,275", r.tax, 2275);
check("  健保 480", r.fee, 480);
check("  實拿 20,000", r.net, 20000);
checkTrue("  前一個毛額達不到目標", api.whCalcAt(22754, "9A", true, { healthObject: true, union: false, monthlyInsured: 0, paidBefore: 0 }).net < 20000);
r = run({ key: "9B", resident: false, mode: "net", amount: 5000 });
check("9B 非居住者目標 5,000 → 毛額 5,000", r.gross, 5000);
r = run({ key: "9B", resident: false, mode: "net", amount: 5001 });
check("9B 非居住者目標 5,001 → 毛額 6,251", r.gross, 6251);
check("  稅 1,250", r.tax, 1250);
check("  實拿 5,001", r.net, 5001);
r = run({ key: "50P", resident: true, mode: "net", amount: 50000 });
checkTrue("50P 居住者目標 50,000 有解", r.ok && r.gross > 50000);
checkTrue("  實拿 ≥ 目標", r.net >= 50000);
checkTrue("  毛額 - 1 的實拿 < 目標", api.whCalcAt(r.gross - 1, "50P", true, { healthObject: true, union: false, monthlyInsured: 0, paidBefore: 0 }).net < 50000);
r = run({ key: "50B", monthlyInsured: 0, mode: "net", amount: 50000 });
check("50B 實拿模式缺月投保 → 不計算", r.ok === false && r.reason === "needsInsured" ? 1 : 0, 1);
r = run({ key: "50B", monthlyInsured: 30900, bonusPaid: 0, mode: "net", amount: 125000 });
checkTrue("50B 實拿目標 125,000 有解", r.ok);
checkTrue("  實拿 ≥ 目標", r.net >= 125000);
checkTrue("  毛額 - 1 的實拿 < 目標", api.whCalcAt(r.gross - 1, "50B", true, { healthObject: true, union: false, monthlyInsured: 30900, paidBefore: 0 }).net < 125000);

console.log();
console.log("=== 九、空狀態與錯誤 ===");
check("金額 0 → 不計算", run({ amount: 0 }).ok ? 1 : 0, 0);
check("金額負數 → 不計算", run({ amount: -5 }).ok ? 1 : 0, 0);
check("未知類別 → 不計算", run({ key: "ZZ", amount: 1000 }).ok ? 1 : 0, 0);
r = run({ key: "9A", amount: 1000, healthObject: false });
check("非健保對象 → 健保 0", r.fee, 0);
check("  稅 0（未達 20,010）", r.tax, 0);

console.log();
console.log(errors === 0 ? "全部通過 ✔" : ("共 " + errors + " 個錯誤 ✘"));
process.exit(errors === 0 ? 0 : 1);
