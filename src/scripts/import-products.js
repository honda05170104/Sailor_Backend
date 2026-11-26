import 'dotenv/config';
import path from 'node:path';
import XLSX from 'xlsx';
import connectDB from '../config/db.js';
import mongoose from 'mongoose';
import Product from '../models/Product.js';

const FILES = [
  'product_details-export.xlsx',
  'product_details-export (1).xlsx',
  'product_details-export (3).xlsx',
  'product_details-export (4).xlsx',
  'product_details-export (5).xlsx',
  'product_details-export (6).xlsx',
  'product_details-export (7).xlsx',
  'product_details-export (8).xlsx',
  'product_details-export (9).xlsx',
  'product_details-export (10).xlsx',
];

function text(value) {
  let raw = String(value ?? '').trim();
  if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
    raw = raw.slice(1, -1).trim();
  }
  return raw;
}

function numberOrZero(value) {
  if (value === '' || value == null) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function tagsOf(value) {
  return [
    ...new Set(
      text(value)
        .split(/[,，;；]/)
        .map((tag) => tag.trim())
        .filter(Boolean)
    ),
  ];
}

function readRows(filePath) {
  const workbook = XLSX.readFile(filePath);
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  return rows.filter((row) => row.productId && row.productId !== '商品UUID');
}

function buildProducts(rows) {
  const grouped = new Map();
  for (const row of rows) {
    const externalId = text(row.productId);
    if (!externalId) continue;
    if (!grouped.has(externalId)) grouped.set(externalId, []);
    grouped.get(externalId).push(row);
  }

  return [...grouped.entries()].map(([externalId, variants]) => {
    const first = variants[0];
    const descriptions = variants.map((row) => text(row.description)).filter(Boolean);
    const description = descriptions.sort((a, b) => b.length - a.length)[0] || '';
    const seen = new Set();
    const variantDocs = [];
    for (const row of variants) {
      const variantId = text(row.variantId);
      if (!variantId || seen.has(variantId)) continue;
      seen.add(variantId);
      variantDocs.push({
        externalId: variantId,
        name: text(row.name) || text(row.productName),
        sku: text(row.sku),
        price: numberOrZero(row.price),
        barcode: text(row.barcode),
        optionType: text(row.optionType1),
        optionValue: text(row.variantOption1),
        tags: tagsOf(row.tags),
        isActive: text(row.isActive) !== '否',
      });
    }
    return {
      externalId,
      handle: text(first.handle),
      category: text(first.categoryName),
      name: text(first.productName) || text(first.handle) || text(first.name) || '未命名商品',
      description,
      variants: variantDocs,
    };
  });
}

async function main() {
  const dir = process.env.PRODUCT_IMPORT_DIR || '/Users/linhongda/Downloads';
  const rows = FILES.flatMap((file) => readRows(path.join(dir, file)));
  const products = buildProducts(rows);

  await connectDB();
  const result = await Product.bulkWrite(
    products.map((product) => ({
      updateOne: {
        filter: { externalId: product.externalId },
        update: { $set: product },
        upsert: true,
      },
    })),
    { ordered: false }
  );

  const skuOwners = new Map();
  let emptySku = 0;
  let variantCount = 0;
  for (const product of products) {
    for (const variant of product.variants) {
      variantCount += 1;
      if (!variant.sku) {
        emptySku += 1;
        continue;
      }
      if (!skuOwners.has(variant.sku)) skuOwners.set(variant.sku, []);
      skuOwners.get(variant.sku).push(`${product.name} / ${variant.name}`);
    }
  }
  const duplicates = [...skuOwners.entries()].filter(([, owners]) => owners.length > 1);

  console.log(
    JSON.stringify(
      {
        files: FILES.length,
        products: products.length,
        variants: variantCount,
        upserted: result.upsertedCount,
        modified: result.modifiedCount,
        emptySku,
        duplicateSkus: duplicates.length,
      },
      null,
      2
    )
  );
}

try {
  await main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
