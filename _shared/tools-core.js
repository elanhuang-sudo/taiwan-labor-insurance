/* tools-core.js — 4 個新工具共用核心（日期與數值純函式）
 *
 * 各頁面的 <script> 內、CORE-BEGIN 與 CORE-END 之間的內容必須與本檔一致；
 * verify/verify_common.py 會比對。改這裡之後請同步到 4 個頁面。
 * 只放純函式，不碰 DOM；所有日期都用 UTC 日曆日，避免時區造成前一天／後一天。
 */
/* CORE-BEGIN */
var Core = (function(){
  "use strict";

  function pad2(n){ return n < 10 ? "0" + n : String(n); }

  // "YYYY-MM-DD" -> UTC 00:00 的 Date；格式錯誤或不存在（例如 2/30）回 null
  function parseDate(s){
    if (typeof s !== "string") return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }

  function fmtDate(d){
    if (!(d instanceof Date) || isNaN(d.getTime())) return "";
    return d.getUTCFullYear() + "-" + pad2(d.getUTCMonth() + 1) + "-" + pad2(d.getUTCDate());
  }

  function addDays(d, n){
    var x = new Date(d.getTime());
    x.setUTCDate(x.getUTCDate() + n);
    return x;
  }

  // m 是 1-12
  function daysInMonth(y, m){
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }

  // 月底 clamp：1/31 + 1 個月 = 2/28（或閏年 2/29），不會變成 3/3
  function addMonthsClamped(d, n){
    var day = d.getUTCDate();
    var t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
    var nd = Math.min(day, daysInMonth(t.getUTCFullYear(), t.getUTCMonth() + 1));
    return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), nd));
  }

  function addYearsClamped(d, n){
    return addMonthsClamped(d, 12 * n);
  }

  function daysBetween(a, b){
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  // a 到 b（b 不含）的整年、整月、剩餘日；b <= a 時回 neg:true
  // 年月都從原始 a 起算，避免月底 clamp 後再逐月加而少算（例：1/31→7/31 應為 6 個月 0 日）
  function ymdDiff(a, b){
    if (b.getTime() <= a.getTime()) return { y: 0, m: 0, d: 0, neg: true };
    var y = 0, m = 0;
    while (y < 300 && addMonthsClamped(a, 12 * (y + 1)).getTime() <= b.getTime()) y++;
    while (m < 12 && addMonthsClamped(a, 12 * y + m + 1).getTime() <= b.getTime()) m++;
    var cur = addMonthsClamped(a, 12 * y + m);
    return { y: y, m: m, d: daysBetween(cur, b), neg: false };
  }

  // 台灣日曆日（UTC+8）；回傳 UTC 00:00 的 Date。now 可注入供測試。
  function todayTaipei(now){
    var base = (now === undefined || now === null) ? new Date() : (now instanceof Date ? now : new Date(now));
    var t = new Date(base.getTime() + 8 * 3600 * 1000);
    return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
  }

  function toNumber(v){
    var n = typeof v === "number" ? v : parseFloat(v);
    return isFinite(n) ? n : 0;
  }

  function toNonNeg(v){
    var n = toNumber(v);
    return n > 0 ? n : 0;
  }

  function toInt(v){
    var n = parseInt(v, 10);
    return (isFinite(n) && n > 0) ? n : 0;
  }

  function round2(n){
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  // 儘量避免 772.5000000001 進位成 773 這類浮點誤差
  function ceilYuan(n){ return Math.ceil(n - 1e-9); }
  function floorYuan(n){ return Math.floor(n + 1e-9); }
  function roundYuan(n){ return Math.round(n + 1e-9); }

  function fmtMoney(n){
    if (typeof n !== "number" || !isFinite(n)) return "—";
    return Math.round(n).toLocaleString("en-US");
  }

  return {
    parseDate: parseDate, fmtDate: fmtDate, addDays: addDays,
    daysInMonth: daysInMonth, addMonthsClamped: addMonthsClamped, addYearsClamped: addYearsClamped,
    daysBetween: daysBetween, ymdDiff: ymdDiff, todayTaipei: todayTaipei,
    toNumber: toNumber, toNonNeg: toNonNeg, toInt: toInt,
    round2: round2, ceilYuan: ceilYuan, floorYuan: floorYuan, roundYuan: roundYuan,
    fmtMoney: fmtMoney
  };
})();
/* CORE-END */
