// 驗證 estate/index.html 的遺產稅與贈與稅計算
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");

// 抽出 YEARS 資料
const m = html.match(/var YEARS = (\{[\s\S]*?\n  \});/);
if (!m) { console.error("✗ 找不到 YEARS"); process.exit(1); }
const YEARS = eval("(" + m[1] + ")");

let errors = 0;
function check(name, got, exp) {
  const ok = Math.abs(got - exp) < 1e-9;
  console.log((ok ? "✓ " : "✗ ") + name + "：得到 " + got + (ok ? "" : "，預期 " + exp));
  if (!ok) errors++;
}

console.log("=== 資料結構檢查 ===");
[115, 116].forEach(y => {
  const Y = YEARS[y];
  if (!Y) { console.log(`✗ 缺 ${y} 年`); errors++; return; }
  console.log(`  ${y}：免稅額 遺產 ${Y.est.exemption} / 贈與 ${Y.gift.exemption}`);
  console.log(`       級距 遺產 ${Y.est.brackets.length} 段 / 贈與 ${Y.gift.brackets.length} 段`);
});
console.log();

console.log("=== 對照財政部公告的免稅額 ===");
check("115 遺產稅免稅額 1,333 萬", YEARS[115].est.exemption, 13330000);
check("115 贈與稅免稅額 244 萬", YEARS[115].gift.exemption, 2440000);
check("116 遺產稅免稅額 1,492 萬", YEARS[116].est.exemption, 14920000);
check("116 贈與稅免稅額 273 萬", YEARS[116].gift.exemption, 2730000);
check("  遺產稅調增 159 萬", YEARS[116].est.exemption - YEARS[115].est.exemption, 1590000);
check("  贈與稅調增 29 萬", YEARS[116].gift.exemption - YEARS[115].gift.exemption, 290000);
console.log();

console.log("=== 扣除額應與 115 年相同（116 年不調整）===");
["spouse", "child", "childMinor", "parents", "disabled", "siblings", "funeral", "dailyUse", "tools"].forEach(k => {
  check("  " + k + " 兩年相同", YEARS[116].est[k], YEARS[115].est[k]);
});
console.log();

console.log("=== 累進差額 vs 官方「累加式」公式 ===");
// 官方公告寫法：稅 = 起點累計稅額 + (淨額 − 起點) × 稅率
// 程式用寫法：  稅 = 淨額 × 稅率 − 累進差額
// 兩者等價 → 累進差額 = 起點 × 稅率 − 起點累計稅額
//
// 這是本頁最容易寫錯的地方：把「起點累計稅額」誤當「累進差額」，
// 會讓跨級距的稅額嚴重低估。

// 官方累加式
function officialEstate(net) {
  if (net <= 56210000) return net * 0.10;
  if (net <= 112420000) return 5621000 + (net - 56210000) * 0.15;
  return 14052500 + (net - 112420000) * 0.20;
}
function officialGift(net) {
  if (net <= 28110000) return net * 0.10;
  if (net <= 56210000) return 2811000 + (net - 28110000) * 0.15;
  return 7026000 + (net - 56210000) * 0.20;
}

const eB = YEARS[115].est.brackets;
check("遺產 15% 累進差額 = 5,621萬×15% − 562.1萬", eB[1].deduct, 2810500);
check("遺產 20% 累進差額 = 1.1242億×20% − 1,405.25萬", eB[2].deduct, 8431500);
const gB = YEARS[115].gift.brackets;
check("贈與 15% 累進差額 = 2,811萬×15% − 281.1萬", gB[1].deduct, 1405500);
check("贈與 20% 累進差額 = 5,621萬×20% − 702.6萬", gB[2].deduct, 4216000);
console.log();

console.log("=== 級距連續性（起點兩側稅額應連續）===");
// 遺產 5,621 萬：兩式應相等
check("遺產 5,621 萬（官方）", Math.round(officialEstate(56210000)),
      Math.round(56210000 * 0.10 - eB[0].deduct));
check("遺產 1.1242 億（官方）", Math.round(officialEstate(112420000)),
      Math.round(112420000 * 0.15 - eB[1].deduct));
check("贈與 5,621 萬（官方）", Math.round(officialGift(56210000)),
      Math.round(56210000 * 0.15 - gB[1].deduct));
console.log();

console.log("=== 逐點比對：程式算法 == 官方累加式 ===");
let mismatch = 0;
const testNets = [
  1000000, 20000000, 28110000, 40000000, 56210000, 56210001,
  60000000, 80000000, 112420000, 112420001, 150000000, 300000000
];
testNets.forEach(net => {
  const mineE = taxBy(net, eB);
  const offE = Math.round(officialEstate(net));
  const mineG = taxBy(net, gB);
  const offG = Math.round(officialGift(net));
  if (mineE !== offE) {
    console.log(`  ✗ 遺產 淨額 ${net.toLocaleString()}：程式 ${mineE} ≠ 官方 ${offE}`);
    mismatch++;
  }
  if (mineG !== offG) {
    console.log(`  ✗ 贈與 淨額 ${net.toLocaleString()}：程式 ${mineG} ≠ 官方 ${offG}`);
    mismatch++;
  }
});
check("  12 個測試點 × 2 種稅目，全部吻合", mismatch, 0);
console.log();

// 稅額計算
function taxBy(net, brackets) {
  if (net <= 0) return 0;
  for (let i = 0; i < brackets.length; i++) {
    if (net <= brackets[i].upTo) return Math.max(0, Math.round(net * brackets[i].rate - brackets[i].deduct));
  }
  const last = brackets[brackets.length - 1];
  return Math.max(0, Math.round(net * last.rate - last.deduct));
}

function estateTax(total, Y) {
  const net = Math.max(0, total - Y.est.exemption);
  return { net, tax: taxBy(net, Y.est.brackets) };
}

function giftTax(total, used, Y) {
  const remain = Math.max(0, Y.gift.exemption - used);
  const net = Math.max(0, total - remain);
  return { net, tax: taxBy(net, Y.gift.brackets) };
}

console.log("=== 遺產稅實算（僅免稅額，無扣除）===");
let r = estateTax(20000000, YEARS[115]);
check("115：2,000 萬 → 淨額", r.net, 6670000);
check("115：2,000 萬 → 稅額 667 萬×10%", r.tax, 667000);

r = estateTax(20000000, YEARS[116]);
check("116：2,000 萬 → 淨額", r.net, 5080000);
check("116：2,000 萬 → 稅額 508 萬×10%", r.tax, 508000);
check("  116 比 115 少繳", 667000 - r.tax, 159000);
console.log();

console.log("=== 遺產稅跨級距 ===");
r = estateTax(60000000, YEARS[116]);   // 淨額 60000000-14920000=45080000 → 10%
check("116：6,000 萬 → 淨額 4,508 萬（10% 級）", r.net, 45080000);
check("  稅額", r.tax, Math.round(45080000 * 0.10));

r = estateTax(80000000, YEARS[116]);   // 淨額 65080000 → 15% 級
check("116：8,000 萬 → 淨額 6,508 萬（15% 級）", r.net, 65080000);
check("  稅額 = 淨額×15% − 281.05 萬", r.tax, Math.round(65080000 * 0.15 - 2810500));

r = estateTax(150000000, YEARS[116]);  // 淨額 1.3508 億 → 20% 級
check("116：1.5 億 → 淨額", r.net, 150000000 - 14920000);
check("  稅額 = 淨額×20% − 843.15 萬", r.tax, Math.round((150000000 - 14920000) * 0.20 - 8431500));
console.log();

console.log("=== 贈與稅實算 ===");
r = giftTax(5000000, 0, YEARS[115]);
check("115：贈與 500 萬 → 淨額 256 萬", r.net, 2560000);
check("  稅額", r.tax, 256000);

r = giftTax(5000000, 0, YEARS[116]);
check("116：贈與 500 萬 → 淨額 227 萬", r.net, 2270000);
check("  稅額", r.tax, 227000);

// 同年度累計
r = giftTax(5000000, 3000000, YEARS[116]);
check("116：已贈 300 萬 + 本次 500 萬 → 免稅額剩 0", r.net, 5000000);
check("  稅額 500 萬×10%", r.tax, 500000);

r = giftTax(5000000, 1000000, YEARS[116]);
check("116：已贈 100 萬 → 剩餘免稅額 173 萬", r.net, 5000000 - 1730000);
check("  稅額", r.tax, Math.round((5000000 - 1730000) * 0.10));

// 未超過免稅額
r = giftTax(2000000, 0, YEARS[116]);
check("116：贈與 200 萬 < 273 萬 → 淨額 0", r.net, 0);
check("  稅額 0", r.tax, 0);
console.log();

console.log("=== 贈與稅跨級距 ===");
r = giftTax(30000000, 0, YEARS[116]);  // 淨額 30000000-2730000=27270000 → 10%
check("116：3,000 萬 → 淨額 2,727 萬（10% 級）", r.net, 27270000);

r = giftTax(40000000, 0, YEARS[116]);  // 淨額 37270000 → 15% 級
check("116：4,000 萬 → 淨額 3,727 萬（15% 級）", r.net, 37270000);
check("  稅額 = 淨額×15% − 140.55 萬", r.tax, Math.round(37270000 * 0.15 - 1405500));

r = giftTax(100000000, 0, YEARS[116]); // 淨額 97270000 → 20% 級
check("116：1 億 → 淨額", r.net, 100000000 - 2730000);
check("  稅額 = 淨額×20% − 421.6 萬", r.tax, Math.round((100000000 - 2730000) * 0.20 - 4216000));
console.log();

console.log("=== 邊界 ===");
check("淨額 0 → 稅 0", taxBy(0, YEARS[116].est.brackets), 0);
check("淨額負數 → 稅 0", taxBy(-1000, YEARS[116].est.brackets), 0);
check("淨額剛好 5,621 萬 → 10%（562.1 萬）", taxBy(56210000, YEARS[116].est.brackets), 5621000);
// 級距邊界應該是連續的：多 1 元只多 0.15 元稅，不會突然跳一大段
const atBoundary = taxBy(56210000, YEARS[116].est.brackets);
const justOver = taxBy(56210001, YEARS[116].est.brackets);
check("淨額跨過 5,621 萬時稅額連續（差 0 或 1 元）", Math.abs(justOver - atBoundary) <= 1, true);
console.log();

console.log(errors === 0 ? "全部通過 ✔" : `共 ${errors} 個錯誤 ✘`);
process.exit(errors === 0 ? 0 : 1);
