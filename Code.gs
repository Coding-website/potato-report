// หลังบ้านรายงานยอด RCT: วางโค้ดนี้ใน Google Apps Script ของ Google Sheet
const ADMIN_PIN = '1234';        // เปลี่ยนเป็นรหัสของคุณ ใช้เข้าหน้า "หลังบ้าน"
const SHEET_NAME = 'events';
const MAX_ROWS = 4000;
const DAILY_LIMIT = 80;          // เรียกอ่านรูปได้สูงสุดกี่ครั้งต่อวัน กันค่าใช้จ่ายบาน
// ตั้งค่าใน Project Settings > Script properties:  ANTHROPIC_KEY = sk-ant-...   (ไม่ต้องใส่ในโค้ด)
const MODEL = 'claude-sonnet-5-5';
const PROMPT = "You are reading photos for the daily sales report of one Potato Corner kiosk (branch RCT) in Thailand.\nThe photos may include: (A) printed POS end-of-shift receipts (\"Financial Report\" or \"Midday by Cashier Report\") with English labels, one per cashier or shift; (B) the handwritten daily stock count sheet (ใบนับสต๊อกประจำวัน); (C) the handwritten staff timetable (ตารางพนักงาน) with one block per date.\nFirst decide what each photo is. Then extract the values below. Add together the POS receipts of different shifts. If two photos show the same receipt, count it once and say so in notes.\n\nReply with only one JSON object in this shape. Numbers are plain numbers without commas. Use null when a value is not visible. Never guess.\n{\"sheet_date\": \"dd/mm/yy exactly as written on the stock sheet (Buddhist-era year), or null\",\n \"tenders\": {\"cash\": {\"amount\": 0}, \"visa\": {\"count\": 0, \"amount\": 0}, \"credit\": {\"count\": 0, \"amount\": 0}, \"prompay\": {\"count\": 0, \"amount\": 0}, \"master\": {\"count\": 0, \"amount\": 0}, \"truemoney\": {\"count\": 0, \"amount\": 0}, \"shopeepay\": {\"count\": 0, \"amount\": 0}, \"wechat\": {\"count\": 0, \"amount\": 0}},\n \"delivery\": {\"grab\": {\"count\": 0, \"amount\": 0}, \"lineman\": {\"count\": 0, \"amount\": 0}, \"shopeefood\": {\"count\": 0, \"amount\": 0}},\n \"ta_bills\": 0, \"pos_net_sales\": 0, \"voided\": {\"count\": 0, \"amount\": 0},\n \"stock\": {\"FF\": 0, \"CK\": 0, \"CNG\": 0, \"CS\": 0, \"CHRG\": 0, \"CHR\": 0},\n \"staff_sheet\": {\"budget_day\": 0, \"sales_day\": 0, \"sales_mtd\": 0, \"hours_day\": 0, \"hours_mtd\": 0, \"cost_day\": 0, \"cost_mtd\": 0, \"col_day\": 0, \"col_mtd\": 0},\n \"evidence\": {\"cash\": \"\", \"visa\": \"\", \"credit\": \"\", \"prompay\": \"\", \"master\": \"\", \"truemoney\": \"\", \"shopeepay\": \"\", \"wechat\": \"\", \"grab\": \"\", \"lineman\": \"\", \"shopeefood\": \"\", \"ta\": \"\", \"void\": \"\", \"FF\": \"\", \"CK\": \"\", \"CNG\": \"\", \"CS\": \"\", \"CHRG\": \"\", \"CHR\": \"\", \"sales_mtd\": \"\", \"budget\": \"\", \"act_day\": \"\", \"act_mtd\": \"\", \"col\": \"\"},\n \"notes\": [\"short Thai sentences about anything unreadable, uncertain, duplicated or missing\"]}\n\nRules:\n1. \"tenders\" are the take-away payment types in the Tender Report. The Cash line has an amount only. PROMPTPAY goes to prompay. Credit card lines go to credit (or to visa / master when the card brand is named). ShopeePay is a wallet and is not ShopeeFood. A payment type that is not printed gets count 0 and amount 0.\n2. In the Tender Report, \"GrabPay\" is the Grab delivery, \"LINE Pay\" is the Lineman delivery and \"ShopeeFood\" is the ShopeeFood delivery. They go under \"delivery\" and never under \"tenders\". Prefer the Delivery Mode block of the Sales Mode Report (GRAB-Delivery, LINEMAN-Delivery, ShopeeFood-Delivery) for their count and amount.\n3. ta_bills is the bill count of \"Take Away\" in the Sales Mode Report (General Mode), summed over receipts.\n4. pos_net_sales is \"Net Sales\" (the figure that equals Net Tender), summed over receipts.\n5. voided is the \"Voided Bill\" line of the Cashier Statistic Report (count and amount), summed over receipts. It is not \"Delete Item\".\n6. stock: in the stock sheet each product row has a blue handwritten entry like \"86 / 2,400g.\". Take ONLY the number before the slash (the unit count), for FF (เฟรนช์ฟรายส์), CK (ไก่ป๊อบ), CNG (ชิกกี้นักเก็ต), CS (หนังไก่), CHR and CHRG. Ignore the weight in grams after the slash completely. If there is no stock sheet, use null for every stock value.\n7. staff_sheet comes from the staff timetable sheet (ตารางพนักงาน, columns ชื่อ-สกุล / ตำแหน่ง / เวลาปฏิบัติงาน / จำนวน ชม. / คิดเป็นค่าแรง). Its summary rows are handwritten as \"today / month-to-date\" pairs: the \"ยอดขาย\" row (for example 16,530 / 322,212) gives sales_day and sales_mtd; the \"รวม\" row gives hours (for example 31 / 581) and labor cost (for example 1,395 / 28,420) as hours_day, hours_mtd, cost_day, cost_mtd; the \"COL\" row gives the percentages (for example 8% / 8%) as col_day and col_mtd, as plain numbers without the % sign. The red number in the first value column of the \"ยอดขาย\" row (for example 15,000) is budget_day; the red number below it in the COL row (for example -558) is a difference that you ignore. Read hours_* and cost_* from the \"รวม\" row exactly as written and do not recompute them: they are already the totals of all staff. Part-timers (PT) are paid 45 baht per counted hour; a full-timer (FT) has a fixed 360 baht per day, and on an OFF day the 360 baht is in the cost but no hours are counted, so cost can be higher than hours x 45. Use the block of the sheet that belongs to the date being reported. If a pair is not clearly readable, use null for it. If there is no staff sheet, use null for all of staff_sheet.\n8. \"Credit Card (EFT)\" in the Tender Report goes to credit. The receipt may show tenders as \"count/amount\" pairs such as 25/3,440. If Cash shows only an amount, use it; otherwise derive Cash as Net Tender minus the other take-away tenders (do not include delivery tenders already listed under delivery).\n9. The report date is {{DATE}}. On the staff timetable use only the block whose date equals it; on the stock sheet use the sheet dated the same. If the dates differ, still read it and add a Thai note.\n10. evidence: for each key copy, as short text, exactly what is printed or written in the photo for that value (for example \"25/3,440\", \"86 / 2,400g.\", \"31 / 1,395\", \"8% / 8%\"), so a person can find it in the photo. Use \"\" when it is not visible. Keys: act_day and act_mtd are the hours/cost pairs of the \"รวม\" row; col is the COL row.";           // ส่งกลับล่าสุดไม่เกินกี่แถว

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange('A:F').setNumberFormat('@');
    sh.appendRow(['time', 'type', 'name', 'date', 'sales', 'data']);
    sh.setFrozenRows(1);
  }
  return sh;
}
function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.type === 'vision') return vision_(d);
    const type = String(d.type || '');
    if (['open', 'scan', 'submit'].indexOf(type) < 0) return out_({ ok: false, error: 'type' });
    const row = [
      String(Number(d.at) || Date.now()), type,
      String(d.name || '').slice(0, 40), String(d.date || '').slice(0, 10),
      String(Number(d.sales) || 0), JSON.stringify(d).slice(0, 45000)
    ];
    lock.waitLock(10000);
    sheet_().appendRow(row);
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  } finally {
    try { lock.releaseLock(); } catch (x) { /* ignore */ }
  }
}
function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action === 'month') {
    const mon = String(p.month || '').slice(0, 7);
    const sh0 = sheet_(), last0 = sh0.getLastRow(), days = {};
    if (last0 >= 2) {
      const st0 = Math.max(2, last0 - MAX_ROWS + 1);
      sh0.getRange(st0, 1, last0 - st0 + 1, 5).getValues().forEach(function (r) {
        if (r[1] === 'submit' && String(r[3]).slice(0, 7) === mon && Number(r[4]) > 0) days[String(r[3])] = Number(r[4]);
      });
    }
    return out_({ ok: true, days: days });
  }
  if (String(p.pin || '') !== String(ADMIN_PIN)) return out_({ ok: false, error: 'pin' });
  const sh = sheet_();
  const last = sh.getLastRow();
  if (last < 2) return out_({ ok: true, events: [] });
  const start = Math.max(2, last - MAX_ROWS + 1);
  const vals = sh.getRange(start, 1, last - start + 1, 6).getValues();
  const events = vals.map(function (r) {
    let data = {};
    try { data = JSON.parse(r[5]); } catch (x) { data = {}; }
    return { at: Number(r[0]) || 0, type: String(r[1]), name: String(r[2]), date: String(data.date || ''), sales: Number(r[4]) || 0, data: data };
  });
  return out_({ ok: true, events: events });
}

function vision_(d) {
  const key = PropertiesService.getScriptProperties().getProperty('ANTHROPIC_KEY');
  if (!key) return out_({ ok: false, error: 'nokey' });
  const imgs = (d.images || []).slice(0, 8);
  if (!imgs.length) return out_({ ok: false, error: 'noimage' });
  const props = PropertiesService.getScriptProperties();
  const day = Utilities.formatDate(new Date(), 'Asia/Bangkok', 'yyyyMMdd');
  const k = 'cnt' + day;
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  const n = Number(props.getProperty(k) || 0);
  if (n >= DAILY_LIMIT) { lock.releaseLock(); return out_({ ok: false, error: 'limit' }); }
  props.setProperty(k, String(n + 1));
  lock.releaseLock();
  const content = imgs.map(function (b) {
    return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: String(b).replace(/^data:[^,]*,/, '') } };
  });
  const extras = (d.extras || []).slice(0, 30).map(function (x) { return String(x).replace(/["\\\n]/g, ' ').slice(0, 30); }).filter(String);
  const extraRule = extras.length ? '\n11. extra_stock: the stock sheet also has these additional product rows: ' + extras.map(function (x) { return '"' + x + '"'; }).join(', ') + '. Read each the same way as rule 6 (number before the slash) and return them in a JSON object "extra_stock" keyed by exactly that name, for example {"' + extras[0] + '": 0}. Also add the same names to evidence.' : '';
  const hid = (d.hidden || []).filter(function (x) { return ['FF', 'CK', 'CNG', 'CS', 'CHRG', 'CHR'].indexOf(x) >= 0; });
  const hidRule = hid.length ? '\n12. These stock items are no longer sold; do not read them and use null for them: ' + hid.join(', ') + '.' : '';
  content.push({ type: 'text', text: PROMPT.replace('{{DATE}}', String(d.date || 'unknown').slice(0, 20)) + extraRule + hidRule });
  const res = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    payload: JSON.stringify({ model: MODEL, max_tokens: 2000, messages: [{ role: 'user', content: content }] })
  });
  if (res.getResponseCode() !== 200) return out_({ ok: false, error: 'api ' + res.getResponseCode() });
  const txt = (JSON.parse(res.getContentText()).content || []).map(function (c) { return c.text || ''; }).join('');
  const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
  try { return out_({ ok: true, data: JSON.parse(txt.slice(a, b + 1)) }); }
  catch (e) { return out_({ ok: false, error: 'json' }); }
}
