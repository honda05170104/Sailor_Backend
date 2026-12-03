/** Top-level pet categories a member can pick. */
export const PET_SPECIES = Object.freeze([
  '守宮',
  '蜥蜴',
  '蛇',
  '龜',
  '變色龍',
  '兩棲',
  '其他',
]);

export const PET_SPECIES_SET = new Set(PET_SPECIES);

/** Legacy detailed species → category (for migration / tolerance). */
export const LEGACY_SPECIES_TO_CATEGORY = Object.freeze({
  豹紋守宮: '守宮',
  睫角守宮: '守宮',
  肥尾守宮: '守宮',
  冠頭守宮: '守宮',
  蓋勾亞守宮: '守宮',
  日行守宮: '守宮',
  鬃獅蜥: '蜥蜴',
  綠鬣蜥: '蜥蜴',
  藍舌蜥: '蜥蜴',
  猴尾蜥: '蜥蜴',
  草原巨蜥: '蜥蜴',
  玉米蛇: '蛇',
  球蟒: '蛇',
  王蛇: '蛇',
  蘇卡達象龜: '龜',
  赫曼陸龜: '龜',
  歐洲陸龜: '龜',
  豹紋陸龜: '龜',
  星龜: '龜',
  亞達伯拉象龜: '龜',
  高冠變色龍: '變色龍',
  傑克森變色龍: '變色龍',
  七彩變色龍: '變色龍',
  角蛙: '兩棲',
  樹蛙: '兩棲',
  六角恐龍: '兩棲',
  其他: '其他',
});

export function normalizePetSpecies(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (PET_SPECIES_SET.has(raw)) return raw;
  return LEGACY_SPECIES_TO_CATEGORY[raw] || '';
}
