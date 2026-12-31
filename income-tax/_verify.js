// 驗證 income-tax/index.html 的 115/116 年度資料與試算邏輯
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");

const m = html.match(/var YEARS = (\{[\s\S]*?\n  \});/);
if (!m) { console.error("✗ 找不到 YEARS"); process.exit(1); }
const YEARS = eval("(" + m[1] + ")");

let errors = 0;
function checkStr(name, got, exp) {
  const ok = got === exp;
  console.log((ok ? "✓ " : "✗ ") + name + (ok ? "" : "：得到 " + got + "，預期 " + exp));
  if (!ok) errors++;
}
function check(name, got, exp) {
  const ok = Math.abs(got - exp) < 1e-9;
  console.log((ok ? "✓ " : "✗ ") + name + "：得到 " + got + (ok ? "" : "，預期 " + exp));
  if (!ok) errors++;
}

console.log("=== 一、115 年度金額（財政部 2025-11-27 公告）===");
const Y115 = YEARS[115];
check("免稅額（一般）", Y115.exemption, 101000);
check("免稅額（70 歲以上）", Y115.exemption70, 151500);
check("免稅額（受扶養未成年子女，115 年度起 +50%）", Y115.exemptionMinor, 151500);
check("標準扣除額（單身）", Y115.standardSingle, 136000);
check("標準扣除額（有配偶）", Y115.standardCouple, 272000);
check("薪資所得特別扣除額", Y115.salaryDed, 227000);
check("身心障礙特別扣除額", Y115.disabilityDed, 227000);
check("儲蓄投資特別扣除額上限", Y115.savingCap, 270000);
check("教育學費特別扣除額（每人）", Y115.educationDed, 25000);
check("幼兒學前（第 1 名）", Y115.preschoolFirst, 150000);
check("幼兒學前（第 2 名起）", Y115.preschoolMore, 225000);
check("長期照顧特別扣除額（每人）", Y115.longcareDed, 180000);
check("房屋租金支出特別扣除額上限", Y115.rentCap, 180000);
check("基本生活費（115 年度）", Y115.basicLiving, 220000);
console.log();

console.log("=== 二、116 年度金額（財政部 2026-12-01 公告）===");
const Y116 = YEARS[116];
["exemption", "exemption70", "standardSingle", "standardCouple", "salaryDed",
 "disabilityDed", "savingCap", "educationDed", "preschoolFirst", "preschoolMore",
 "longcareDed", "rentCap"].forEach(k => {
  check("  " + k + " 與 115 年度相同", Y116[k], Y115[k]);
});
check("116 年度基本生活費尚未公告（null）", Y116.basicLiving === null ? 1 : 0, 1);
check("116 年度未成年子女免稅額與 115 同", Y116.exemptionMinor, 151500);
console.log();

console.log("=== 三、課稅級距與累進差額 ===");
const B = Y115.brackets;
check("級距數", B.length, 5);
check("第 1 級上限 610,000", B[0].upTo, 610000);
check("第 2 級上限 1,380,000", B[1].upTo, 1380000);
check("第 3 級上限 2,770,000", B[2].upTo, 2770000);
check("第 4 級上限 5,190,000", B[3].upTo, 5190000);
check("稅率 5%", B[0].rate, 0.05);
check("稅率 12%", B[1].rate, 0.12);
check("稅率 20%", B[2].rate, 0.21 - 0.01);
check("稅率 30%", B[3].rate, 0.30);
check("稅率 40%", B[4].rate, 0.40);
// 累進差額 = 級距起點 × 稅率 − 前級累計稅額
check("累進差額 12% 級 = 610,000×12% − 610,000×5%", B[1].deduct, 610000 * 0.12 - 610000 * 0.05);
check("累進差額 20% 級 = 1,380,000×20% − (1,380,000×12%−42,700)", B[2].deduct,
      1380000 * 0.20 - (1380000 * 0.12 - 42700));
check("累進差額 30% 級 = 2,770,000×30% − (2,770,000×20%−153,100)", B[3].deduct,
      2770000 * 0.30 - (2770000 * 0.20 - 153100));
check("累進差額 40% 級 = 5,190,000×40% − (5,190,000×30%−430,100)", B[4].deduct,
      5190000 * 0.40 - (5190000 * 0.30 - 430100));
checkStr("116 年度級距與 115 年度完全相同", JSON.stringify(Y116.brackets), JSON.stringify(Y115.brackets));
console.log();

function taxBy(net, brackets) {
  if (net <= 0) return 0;
  for (let i = 0; i < brackets.length; i++) {
    if (net <= brackets[i].upTo) return Math.max(0, Math.floor(net * brackets[i].rate - brackets[i].deduct + 1e-9));
  }
  const last = brackets[brackets.length - 1];
  return Math.max(0, Math.floor(net * last.rate - last.deduct + 1e-9));
}

// 與頁面 calc 內使用的 taxBy 相同介面（回傳物件）
function taxInfo(net, brackets) {
  if (net <= 0) return { tax: 0, rate: 0, deduct: 0, idx: -1 };
  for (let i = 0; i < brackets.length; i++) {
    if (net <= brackets[i].upTo) {
      const v = net * brackets[i].rate - brackets[i].deduct;
      return { tax: Math.max(0, Math.floor(v + 1e-9)), rate: brackets[i].rate, deduct: brackets[i].deduct, idx: i };
    }
  }
  const last = brackets[brackets.length - 1];
  const v = net * last.rate - last.deduct;
  return { tax: Math.max(0, Math.floor(v + 1e-9)), rate: last.rate, deduct: last.deduct, idx: brackets.length - 1 };
}

console.log("=== 四、稅額計算與級距連續性 ===");
check("淨額 0 → 0", taxBy(0, B), 0);
check("淨額 610,000 → 30,500", taxBy(610000, B), 30500);
check("淨額 610,001 → 30,500（角以下捨去）", taxBy(610001, B), 30500);
check("淨額 1,380,000 → 122,900", taxBy(1380000, B), 122900);
check("淨額 1,380,001 → 122,900", taxBy(1380001, B), 122900);
check("淨額 2,770,000 → 400,900", taxBy(2770000, B), 400900);
check("淨額 2,770,001 → 400,900", taxBy(2770001, B), 400900);
check("淨額 5,190,000 → 1,126,900", taxBy(5190000, B), 1126900);
check("淨額 5,190,001 → 1,126,900", taxBy(5190001, B), 1126900);
check("淨額 6,000,000 → 1,450,900（6,000,000×40%−949,100）", taxBy(6000000, B), 6000000 * 0.40 - 949100);
check("淨額 365,192 → 18,259（角以下捨去，非四捨五入）", taxBy(365192, B), 18259);
console.log();

console.log("=== 五、複製頁面 calc 邏輯做情境驗證 ===");
function makeCalcSelf() {
  // 直接讀頁面原始碼的 calc 函式並包一層，確保測的是頁面同一份邏輯
  const src = html.match(/function calc\(Y\)\{[\s\S]*?\n  \}\n\n  function row/);
  if (!src) throw new Error("找不到 calc");
  const code = src[0].replace(/\n\n  function row$/, "") +
    "\n  return calc;";
  // 需要提供 el 與 state 的替身
  const fakeEl = {};
  const fields = ["salarySelf","salarySpouse","salaryDep","salaryDepCount","interest","otherIncome",
    "dependents","minor","over70","itemized","saving","disabilityCount","educationCount","preschoolCount",
    "longcareCount","rent","propertyLoss"];
  const vals = {};
  fields.forEach(f => { vals[f] = { value: "0" }; });
  const fakeState = { year: 115, married: false };
  const fn = new Function("state", "el", "num", "int", "taxBy",
    code + "\n  return calc;")(fakeState, vals, v => { const x = parseFloat(v); return (isFinite(x) && x > 0) ? x : 0; },
    v => { const x = parseInt(v, 10); return (isFinite(x) && x > 0) ? x : 0; }, taxInfo);
  return { fn, vals, fakeState };
}

let h;
function setAll(obj) {
  for (const k in obj) h.vals[k].value = String(obj[k]);
}
function run(married, year, obj) {
  // 先把所有欄位歸零，避免前一測試的數值殘留
  for (const k in h.vals) h.vals[k].value = "0";
  h.fakeState.married = married;
  h.fakeState.year = year;
  setAll(obj || {});
  return h.fn(YEARS[year]);
}

// 頁面 calc 依賴 el（欄位）與 state，需在每次呼叫重建
h = makeCalcSelf();

// 單身年薪 90 萬：淨額 436,000、稅 21,800
let r = run(false, 115, { salarySelf: 900000 });
check("單身薪資 900,000 → 淨額", r.net, 436000);
check("  顧問舉例稅額 21,800", r.tax, 21800);

// 租屋單身 644,000：免稅
r = run(false, 115, { salarySelf: 644000, rent: 180000 });
check("租屋自住單身年薪 644,000 → 淨額", r.net, 0);
check("  稅額 0", r.tax, 0);

// 雙薪租屋家庭 1,108,000
r = run(true, 115, { salarySelf: 554000, salarySpouse: 554000, rent: 180000 });
check("雙薪租屋家庭年薪 1,108,000 → 淨額", r.net, 0);
check("  稅額 0", r.tax, 0);

// 四口之家（租屋、扶養 2 名 6 歲以下）年薪 1,685,000
r = run(true, 115, { salarySelf: 842500, salarySpouse: 842500, dependents: 2, preschoolCount: 2, rent: 180000 });
check("四口之家薪資 1,685,000 → 淨額", r.net, 0);
check("  稅額 0", r.tax, 0);

// 基本生活費差額：單身薪資 400,000，無其他扣除
r = run(false, 115, { salarySelf: 400000 });
// 比較基準 = 免稅額 101,000 + 一般 136,000 = 237,000；基本生活費 220,000 → 差額 0
check("單身 400,000 基本生活費差額 0", r.basicDiff, 0);
// 扶養 3 人（申報戶 4 人）基本生活費 880,000 vs 比較基準 404,000+272,000=676,000 → 差額 204,000
r = run(true, 115, { salarySelf: 500000, salarySpouse: 500000, dependents: 2 });
check("夫妻+2 扶養（4 人）基本生活費差額", r.basicDiff, 220000 * 4 - (101000 * 4 + 272000));

// 70 歲以上免稅額 151,500
r = run(true, 115, { salarySelf: 300000, over70: 1 });
check("夫妻+1 位 70 歲以上 → 免稅額", r.exemption, 151500 + 101000);

// 115 年度新制：受扶養未成年子女免稅額加 50%（151,500）
r = run(false, 115, { salarySelf: 300000, dependents: 1, minor: 1 });
check("單身+1 未成年子女 → 免稅額 101,000+151,500", r.exemption, 252500);
r = run(true, 115, { salarySelf: 300000, dependents: 2, minor: 2 });
check("夫妻+2 未成年子女 → 免稅額 2×101,000+2×151,500", r.exemption, 505000);
// 未成年子女與 70 歲以上不可重複計入；超過可列報人數會 clamp
r = run(false, 115, { salarySelf: 300000, dependents: 1, minor: 2 });
check("未成年子女超過扶養親屬人數 → clamp 後免稅額", r.exemption, 252500);
// 6 歲以下幼兒學前特別扣除額可與未成年子女加計免稅額同時適用
r = run(true, 115, { salarySelf: 1000000, salarySpouse: 1000000, dependents: 2, minor: 2, preschoolCount: 2 });
check("未成年子女免稅額與幼兒學前扣除可並用（免稅額）", r.exemption, 505000);
check("  幼兒學前特別扣除 150,000+225,000", r.preschoolDed, 375000);

// 儲蓄投資上限 270,000
r = run(false, 115, { salarySelf: 500000, saving: 500000 });
check("儲蓄投資扣除上限 270,000", r.savingDed, 270000);

// 列舉 vs 標準
r = run(false, 115, { salarySelf: 500000, itemized: 200000 });
check("列舉 200,000 > 標準 136,000 → 採用列舉", r.general, 200000);
check("  usingItemized", r.usingItemized ? 1 : 0, 1);
r = run(false, 115, { salarySelf: 500000, itemized: 100000 });
check("列舉 100,000 < 標準 → 採用標準", r.general, 136000);

// 排富：稅率 20% 以上排除幼兒學前/長照/房租
r = run(false, 115, { salarySelf: 3000000, rent: 180000 });
check("高所得（20% 級）租屋扣除被排除", r.rentDed, 0);
check("  richExcluded", r.richExcluded ? 1 : 0, 1);
check("  淨額 = 3,000,000−101,000−136,000−227,000", r.net, 3000000 - 101000 - 136000 - 227000);
r = run(false, 115, { salarySelf: 900000, rent: 180000 });
check("低所得租屋扣除保留", r.rentDed, 180000);

// 116 年度：不計基本生活費差額
r = run(true, 116, { salarySelf: 500000, salarySpouse: 500000, dependents: 2 });
check("116 年度基本生活費差額為 0（未公告）", r.basicDiff, 0);
check("116 年度 4 人免稅額與 115 相同", r.exemption, 404000);

// 薪資特別扣除額上限：薪資低於 227,000 只能扣薪資收入
r = run(false, 115, { salarySelf: 150000 });
check("薪資 150,000 → 薪資特別扣除額 150,000", r.salaryDed, 150000);

console.log();
console.log(errors === 0 ? "全部通過 ✔" : `共 ${errors} 個錯誤 ✘`);
process.exit(errors === 0 ? 0 : 1);
