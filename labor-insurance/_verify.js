// 驗證 index.html 內嵌的保費表（115 與 116 兩個年度）：
//   合計是否等於各項加總、級距是否遞增、公式回推、級距判定、抽樣對照
const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "index.html");
const html = fs.readFileSync(file, "utf8");

function grab(name) {
  const re = new RegExp("var " + name + " = (\\[[\\s\\S]*?\\n  \\]);");
  const m = html.match(re);
  if (!m) return null;
  return eval(m[1]);
}

const YEARS = {
  115: {
    rows: grab("ROWS_115"),
    rate: 0.125,           // 普通事故 11.5% + 就保 1%
    healthMin: 29500,
    splitJiu: false,
  },
  116: {
    rows: grab("ROWS_116"),
    rate: 0.13,            // 普通事故 12% + 就保 1%
    healthMin: 30900,
    splitJiu: true,        // 就保與勞保脫鉤：勞保上限 45,800、就保上限 50,600
  },
};

const F = { no: 0, lv: 1, li: 2, le: 3, wf: 4, hi: 5, he: 6, lp: 7, ti: 8, te: 9, memo: 10 };
let errors = 0;
const near = (a, b) => Math.abs(a - b) <= 1;
const halfUp = (x) => Math.floor(x + 0.5);

// 各年度的抽樣（員工合計／單位合計）
const SAMPLES = {
  115: [[29500, 1196, 5787], [36300, 1471, 7120], [45800, 1855, 8983], [150000, 3472, 20278], [313000, 6000, 28165]],
  116: [[30900, 1283, 6169], [36300, 1507, 7247], [45800, 1901, 9143], [50600, 1985, 9697], [150000, 3527, 20471], [313000, 6055, 28358]],
};

Object.keys(YEARS).forEach(function (y) {
  const Y = YEARS[y];
  const ROWS = Y.rows;
  console.log("=== " + y + " 年 ===");
  if (!ROWS) { console.log("✗ 找不到 ROWS_" + y); errors++; return; }
  console.log("資料筆數：", ROWS.length);

  // 1. 每列欄位數
  ROWS.forEach((r, i) => {
    if (r.length !== 11) { console.log(`✗ 第${i}列欄位數 ${r.length}`); errors++; }
  });

  // 2. 級距遞增
  for (let i = 1; i < ROWS.length; i++) {
    if (ROWS[i][F.lv] <= ROWS[i - 1][F.lv]) {
      console.log(`✗ 級距未遞增：${ROWS[i - 1][F.lv]} → ${ROWS[i][F.lv]}`);
      errors++;
    }
  }

  // 3. 合計 = 各項加總
  ROWS.forEach((r) => {
    const wSum = r[F.li] + r[F.hi];
    const eSum = r[F.le] + r[F.wf] + r[F.he] + r[F.lp];
    if (wSum !== r[F.ti]) { console.log(`✗ ${r[F.lv]} 員工合計 ${r[F.ti]} ≠ ${wSum}`); errors++; }
    if (eSum !== r[F.te]) { console.log(`✗ ${r[F.lv]} 雇主合計 ${r[F.te]} ≠ ${eSum}`); errors++; }
  });

  // 4. 級數編號連續
  const withNo = ROWS.filter((r) => r[F.no] > 0);
  withNo.forEach((r, i) => {
    if (r[F.no] !== i + 1) { console.log(`✗ 級數不連續：索引${i} → ${r[F.no]}`); errors++; }
  });
  console.log("有級數的列：", withNo.length);

  // 5. 公式回推（容許 ±1 元四捨五入）
  ROWS.forEach((r) => {
    const lv = r[F.lv];
    const insBase = Math.min(Math.max(lv, 11100), 45800);
    const hiBase = Math.max(lv, Y.healthMin);
    let li, le;
    if (Y.splitJiu && lv > 45800) {
      // 116 年起就保與勞保脫鉤：勞保 12% 上限 45,800、就保 1% 上限 50,600
      const jiuBase = lv <= 48200 ? 48200 : 50600;
      li = insBase * 0.12 * 0.2 + jiuBase * 0.01 * 0.2;
      le = insBase * 0.12 * 0.7 + jiuBase * 0.01 * 0.7;
    } else if (Y.splitJiu) {
      li = insBase * 0.12 * 0.2 + insBase * 0.01 * 0.2;
      le = insBase * 0.12 * 0.7 + insBase * 0.01 * 0.7;
    } else {
      li = insBase * Y.rate * 0.2;
      le = insBase * Y.rate * 0.7;
    }
    const hi = hiBase * 0.0517 * 0.3;
    const he = hiBase * 0.0517 * 0.6 * 1.56;
    const lp = Math.min(lv, 150000) * 0.06;
    const wf = insBase * 0.00025;
    const bad = [];
    if (!near(r[F.li], li)) bad.push(`勞保勞 ${r[F.li]}≈${li.toFixed(1)}`);
    if (!near(r[F.le], le)) bad.push(`勞保雇 ${r[F.le]}≈${le.toFixed(1)}`);
    if (!near(r[F.hi], hi)) bad.push(`健保勞 ${r[F.hi]}≈${hi.toFixed(1)}`);
    if (!near(r[F.he], he)) bad.push(`健保雇 ${r[F.he]}≈${he.toFixed(1)}`);
    if (!near(r[F.lp], lp)) bad.push(`勞退 ${r[F.lp]}≈${lp.toFixed(1)}`);
    if (!near(r[F.wf], wf)) bad.push(`墊償 ${r[F.wf]}≈${wf.toFixed(2)}`);
    if (bad.length) console.log(`△ ${lv}：` + bad.join("、"));
  });

  // 6. 級距判定邏輯
  for (let i = 0; i < ROWS.length - 1; i++) {
    if (ROWS[i][F.lv] >= ROWS[i + 1][F.lv]) { errors++; }
  }
  function findLevel(wage, rows) {
    for (let i = 0; i < rows.length; i++) if (wage <= rows[i][F.lv]) return i;
    return rows.length - 1;
  }
  const cases = [[0, 1500], [1500, 1500], [1501, 3000], [35000, 36300], [45800, 45800], [45801, 48200], [100000, 101100], [400000, 313000]];
  cases.forEach(([w, exp]) => {
    const got = ROWS[findLevel(w, ROWS)][F.lv];
    console.log(got === exp ? `✓ 輸入 ${w} → ${got}` : `✗ 輸入 ${w} → ${got}（預期 ${exp}）`);
    if (got !== exp) errors++;
  });

  // 7. 抽樣對照原文
  SAMPLES[y].forEach(([lv, ti, te]) => {
    const r = ROWS.find((x) => x[F.lv] === lv);
    const ok = r && r[F.ti] === ti && r[F.te] === te;
    console.log(ok ? `✓ ${lv}：員工 ${ti}／單位 ${te}` : `✗ ${lv} 對照失敗`);
    if (!ok) errors++;
  });

  console.log("");
});

console.log(errors === 0 ? "全部通過 ✔" : `共 ${errors} 個錯誤 ✘`);
process.exit(errors === 0 ? 0 : 1);
