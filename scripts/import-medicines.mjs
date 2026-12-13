#!/usr/bin/env node
/**
 * Import the pharmacy's stock / item master into app_medicines (migration 029),
 * the medicine directory customers search in the Parchi app.
 *
 * Input: an .xlsx or .csv export from the billing software (Marg, GoFrugal,
 * etc.). First row = headers. Recognised headers (case-insensitive, any of):
 *   brand      : Item Name | Product | Brand | Name
 *   composition: Composition | Salt | Generic | Content
 *   form       : Form | Type | Dosage Form
 *   pack       : Pack | Packing | Pack Size
 *   maker      : Manufacturer | Company | Mfr | Mfg
 *   mrp        : MRP
 *   price      : Rate | Selling Price | Sale Rate | Price
 *   stock      : Stock | Qty | Closing Stock   (> 0 means in stock)
 *   rx         : Rx | Schedule | Schedule Type (H / H1 / X → prescription needed)
 *   code       : Item Code | Code | SKU        (used to update rows on re-import)
 *
 * Rows without a composition are skipped (alternatives need it) and listed.
 * Re-running updates rows by item code; items missing from the new file are
 * left as they are unless --deactivate-missing is passed.
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env.local.
 * Point it at DEV first.
 *
 * Run:  node scripts/import-medicines.mjs path/to/items.xlsx [--dry-run] [--deactivate-missing]
 */

import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const DRY = args.includes('--dry-run');
const DEACTIVATE = args.includes('--deactivate-missing');
if (!file) {
  console.error('Usage: node scripts/import-medicines.mjs <items.xlsx|items.csv> [--dry-run] [--deactivate-missing]');
  process.exit(1);
}

(function loadEnv() {
  const p = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
})();

const HEADERS = {
  brand: ['item name', 'product', 'brand', 'name', 'product name'],
  composition: ['composition', 'salt', 'generic', 'content', 'generic name'],
  form: ['form', 'type', 'dosage form'],
  pack: ['pack', 'packing', 'pack size'],
  maker: ['manufacturer', 'company', 'mfr', 'mfg'],
  mrp: ['mrp'],
  price: ['rate', 'selling price', 'sale rate', 'price'],
  stock: ['stock', 'qty', 'closing stock', 'quantity'],
  rx: ['rx', 'schedule', 'schedule type'],
  code: ['item code', 'code', 'sku'],
};

function cellText(v) {
  if (v == null) return '';
  if (typeof v === 'object' && 'result' in v) return String(v.result ?? '');
  if (typeof v === 'object' && 'text' in v) return String(v.text ?? '');
  return String(v);
}

async function readRows(filePath) {
  const wb = new ExcelJS.Workbook();
  const sheet = filePath.toLowerCase().endsWith('.csv')
    ? await wb.csv.readFile(filePath)
    : (await wb.xlsx.readFile(filePath), wb.worksheets[0]);
  const rows = [];
  let header = null;
  sheet.eachRow((row) => {
    const values = row.values.slice(1).map(cellText).map((s) => s.trim());
    if (!header) header = values.map((h) => h.toLowerCase());
    else rows.push(Object.fromEntries(header.map((h, i) => [h, values[i] ?? ''])));
  });
  return { header: header ?? [], rows };
}

function pick(row, key) {
  for (const h of HEADERS[key]) if (row[h] != null && row[h] !== '') return row[h];
  return '';
}

function num(s) {
  const n = Number(String(s).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

const { header, rows } = await readRows(file);
for (const key of ['brand', 'composition']) {
  if (!HEADERS[key].some((h) => header.includes(h))) {
    console.error(`Missing a "${key}" column. Headers found: ${header.join(', ')}`);
    process.exit(1);
  }
}

const skipped = [];
const records = [];
for (const r of rows) {
  const brand = pick(r, 'brand');
  const composition = pick(r, 'composition');
  if (!brand) continue;
  if (!composition) {
    skipped.push(brand);
    continue;
  }
  const schedule = pick(r, 'rx').toUpperCase().replace(/^SCHEDULE\s*/, '');
  const stock = pick(r, 'stock');
  records.push({
    brand_name: brand,
    composition,
    form: pick(r, 'form').toLowerCase() || null,
    pack_size: pick(r, 'pack') || null,
    manufacturer: pick(r, 'maker') || null,
    mrp: num(pick(r, 'mrp')),
    selling_price: num(pick(r, 'price')),
    in_stock: stock === '' ? true : Number(stock) > 0,
    rx_required: ['H', 'H1', 'X', 'YES', 'Y', 'RX'].includes(schedule),
    drug_schedule: schedule || null,
    external_code: pick(r, 'code') || null,
    source: 'inventory_import',
    is_active: true,
  });
}

console.log(`${records.length} medicines ready, ${skipped.length} skipped for missing composition.`);
if (skipped.length) console.log('Skipped:', skipped.slice(0, 30).join(', '), skipped.length > 30 ? '…' : '');
if (DRY) process.exit(0);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false } });

const withCode = records.filter((r) => r.external_code);
const withoutCode = records.filter((r) => !r.external_code);
for (let i = 0; i < withCode.length; i += 500) {
  const { error } = await db.from('app_medicines').upsert(withCode.slice(i, i + 500), { onConflict: 'external_code' });
  if (error) throw error;
}
for (let i = 0; i < withoutCode.length; i += 500) {
  const { error } = await db.from('app_medicines').insert(withoutCode.slice(i, i + 500));
  if (error) throw error;
}
if (DEACTIVATE && withCode.length) {
  const codes = new Set(withCode.map((r) => r.external_code));
  const { data } = await db.from('app_medicines').select('id, external_code').eq('source', 'inventory_import').eq('is_active', true);
  const gone = (data ?? []).filter((m) => m.external_code && !codes.has(m.external_code)).map((m) => m.id);
  for (let i = 0; i < gone.length; i += 500) {
    await db.from('app_medicines').update({ is_active: false }).in('id', gone.slice(i, i + 500));
  }
  console.log(`Deactivated ${gone.length} items no longer in the file.`);
}
console.log('Done.');
