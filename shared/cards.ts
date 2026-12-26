export type Card = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const CARDS: Record<Card, { name: string; count: number; text: string }> = {
  1: { name: '兵士', count: 5, text: '相手の手札を宣言。当たれば脱落させる（兵士は宣言不可）' },
  2: { name: '道化', count: 2, text: '相手の手札を見る' },
  3: { name: '騎士', count: 2, text: '手札を比べ、弱い方が脱落' },
  4: { name: '僧侶', count: 2, text: '次の自分の手番まで効果を受けない' },
  5: { name: '魔術師', count: 2, text: '自分か相手の手札を捨てさせ、引き直させる' },
  6: { name: '将軍', count: 1, text: '相手と手札を交換する' },
  7: { name: '大臣', count: 1, text: '手札の合計が12以上になると脱落' },
  8: { name: '姫', count: 1, text: '出すか捨てると脱落' },
};
