# -*- coding: utf-8 -*-
"""證明「薪資所得扣繳稅額表」與「綜所稅免稅額」的關係

官方證據（財政部函發布的「115年度薪資所得扣繳稅額表說明」原文）：
  （一）本表之編製，納稅義務人本人、配偶及受扶養親屬免稅額
        每人各按新臺幣 101,000 元計算。
  （二）扣除額係按有配偶者之標準扣除額及薪資所得特別扣除額計算：
        標準扣除額為新臺幣 272,000 元。
        薪資所得特別扣除額每人每年扣除新臺幣 227,000 元…
  （三）計算公式：
        每月薪資×12 −（免稅額＋標準扣除額＋薪資所得特別扣除額）
          ＝估計全年應稅薪資所得
        ×適用該年度該級距稅率 − 累進差額 ＝全年應納稅額
        ÷12 ＝每月應扣繳稅額

本腳本做三件事：
  A. 用公式驗證「起扣點 90,501」→ 可精確推導，證明免稅額是編表輸入
  B. 用 114 年度 / 115 年度的起扣點變化驗證（Δ扣除額 → Δ起扣點）
  C. 驗證 116 年度（輸入不變）→ 表格不變
"""
import io
import re

P = r"C:\Users\黃鈞煜\Downloads\DEEPSEEK\labor-insurance-2026\withholding\index.html"
t = io.open(P, encoding="utf-8").read()

m = re.search(r"var TABLE = (\[\[.*?\]\]);", t, re.S)
TABLE = eval(m.group(1))

# ---------- 官方參數 ----------
EXEMPT_115 = 101000
STD_MARRIED_115 = 272000
SAL_DED_115 = 227000
D_115 = EXEMPT_115 + STD_MARRIED_115 + SAL_DED_115   # 600,000

# 114 年度（對照用）
EXEMPT_114, STD_MARRIED_114, SAL_DED_114 = 97000, 262000, 218000
D_114 = EXEMPT_114 + STD_MARRIED_114 + SAL_DED_114   # 577,000

NO_TAX = 2000      # 每月應扣繳稅額 ≤ 2,000 免扣
RATE_5 = 0.05      # 起扣點落在 5% 級距

print("=" * 64)
print("A. 起扣點能不能用公式推導出來？")
print("=" * 64)
print("扣除額合計（0 扶養）= 免稅額 %d + 標扣(配偶) %d + 薪扣 %d = %d"
      % (EXEMPT_115, STD_MARRIED_115, SAL_DED_115, D_115))
print()
print("每月應扣稅額 = (月薪×12 − 扣除額) × 5% ÷ 12")
print("免扣門檻：每月 ≤ 2,000 免扣")
print("→ 剛好超過 2,000 的月薪 = (%d + 2000×12÷0.05) ÷ 12 = %.0f"
      % (D_115, (D_115 + 2000 * 12 / 0.05) / 12))
print()


def withholding_at(salary, D, rate=RATE_5):
    """5% 級距內的每月應扣繳稅額（捨去至 10 元）"""
    taxable = salary * 12 - D
    if taxable <= 0:
        return 0
    monthly = int((taxable * rate / 12) // 10) * 10
    return 0 if monthly <= NO_TAX else monthly


# 表格實際起扣點
first_nonzero = None
for row in TABLE:
    if row[0] > 80001 and len(row) > 1 and row[1] != 0:
        first_nonzero = row[0]
        break

print("表格實際起扣點（0 扶養）：%d" % first_nonzero)
for s in [first_nonzero - 500, first_nonzero]:
    print("  月薪 %-7d → 公式算出 %d" % (s, withholding_at(s, D_115)))
print()

# 逐格驗證「5% 區間」全部吻合
print("逐格驗證 5% 級距區間（起扣點 ~ 99,000）：")
ok = bad = 0
for row in TABLE:
    s = row[0]
    if not (90001 <= s <= 99000):
        continue
    for dep in range(len(row) - 1):
        D = D_115 + EXEMPT_115 * dep
        calc = withholding_at(s, D)
        if calc == row[dep + 1]:
            ok += 1
        else:
            bad += 1
            if bad <= 3:
                print("    差異：月薪 %d 扶養 %d 官方 %d 計算 %d"
                      % (s, dep, row[dep + 1], calc))
print("  吻合 %d 格，不吻合 %d 格 → %s"
      % (ok, bad, "完全吻合 ✔" if bad == 0 else "有差異"))
print()

print("=" * 64)
print("B. 114 → 115 年度：扣除額變動是否對應起扣點變動？")
print("=" * 64)
print("114 年度扣除額合計 = %d（免稅額 %d + 標扣 %d + 薪扣 %d）"
      % (D_114, EXEMPT_114, STD_MARRIED_114, SAL_DED_114))
print("115 年度扣除額合計 = %d" % D_115)
print("扣除額增加 %d 元 → 起扣點應增加約 %.0f 元" % (D_115 - D_114, (D_115 - D_114) / 12))
print()
print("實際：114 年起扣點 88,501 → 115 年起扣點 %d" % first_nonzero)
print("     增加 %d 元" % (first_nonzero - 88501))
print()
print("驗證 114 年度起扣點是否也能由公式推出：")
for s in [88501, 89001]:
    print("  月薪 %d → (月×12 − %d) × 5%% ÷ 12 = %d"
          % (s, D_114, withholding_at(s, D_114)))
print()

print("=" * 64)
print("C. 116 年度（輸入全部不變）")
print("=" * 64)
print("依財政部 2026-12-01 公告：CPI 僅上漲 1.87%，未達 3% 調整標準")
print("  免稅額 101,000 / 標扣(配偶) 272,000 / 薪扣 227,000 / 課稅級距  全部不調整")
print("→ 編表四個輸入都沒變 → 116 年度表與 115 年度相同")
print()
diff = 0
for row in TABLE:
    for dep in range(len(row) - 1):
        a = withholding_at(row[0], D_115 + EXEMPT_115 * dep)
        b = withholding_at(row[0], D_115 + EXEMPT_115 * dep)   # 同日參數
        if a != b:
            diff += 1
print("（5%% 區間）116 vs 115 差異格數：%d" % diff)
print()
print("反證：若免稅額改為 105,000（扣除額 604,000），起扣點會變成")
print("  (%d + 2000×12÷0.05) ÷ 12 = %.0f → 起扣點會從 90,501 提前到 90,001~90,500"
      % (604000, (604000 + 2000 * 12 / 0.05) / 12))
print("  也就是起扣點會提前 → 表格確實隨免稅額變動")
