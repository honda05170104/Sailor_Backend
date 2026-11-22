/** Animal groups and the species a member can pick for a pet. */
export const PET_SPECIES_GROUPS = Object.freeze([
  Object.freeze({
    animal: '守宮',
    species: Object.freeze(['豹紋守宮', '睫角守宮', '肥尾守宮', '冠頭守宮', '蓋勾亞守宮', '日行守宮']),
  }),
  Object.freeze({
    animal: '蜥蜴',
    species: Object.freeze(['鬃獅蜥', '綠鬣蜥', '藍舌蜥', '猴尾蜥', '草原巨蜥']),
  }),
  Object.freeze({
    animal: '蛇',
    species: Object.freeze(['玉米蛇', '球蟒', '王蛇']),
  }),
  Object.freeze({
    animal: '龜',
    species: Object.freeze(['蘇卡達象龜', '赫曼陸龜', '歐洲陸龜', '豹紋陸龜', '星龜', '亞達伯拉象龜']),
  }),
  Object.freeze({
    animal: '變色龍',
    species: Object.freeze(['高冠變色龍', '傑克森變色龍', '七彩變色龍']),
  }),
  Object.freeze({
    animal: '兩棲',
    species: Object.freeze(['角蛙', '樹蛙', '六角恐龍']),
  }),
  Object.freeze({
    animal: '其他',
    species: Object.freeze(['其他']),
  }),
]);

export const PET_SPECIES = new Set(PET_SPECIES_GROUPS.flatMap((group) => group.species));
