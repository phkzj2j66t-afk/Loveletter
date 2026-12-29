/** 1〜8は基本カード（番号＝強さ）。10番台は拡張カード（下1桁＝強さ、10は町娘） */
export type Card = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 10 | 13 | 14 | 15 | 17;

export type CardDef = {
  name: string;
  /** 強さ */
  value: number;
  /** 基本セットでの枚数 */
  count: number;
  /** 拡張ありでの枚数 */
  expCount: number;
  text: string;
  /** other：相手を指名する / any：自分も指名できる */
  target?: 'other' | 'any';
  /** 指名された側のボタンの言葉 */
  respond?: string;
};

export const CARDS: Record<Card, CardDef> = {
  1: { name: '兵士', value: 1, count: 5, expCount: 5, target: 'other', respond: '受けて立つ', text: '相手の手札の数字を宣言。当たれば脱落させる（1は宣言不可）' },
  2: { name: '道化', value: 2, count: 2, expCount: 2, target: 'other', respond: '手札を見せる', text: '相手の手札を見る' },
  3: { name: '騎士', value: 3, count: 2, expCount: 1, target: 'other', respond: '勝負する！', text: '手札を比べ、弱い方が脱落' },
  4: { name: '僧侶', value: 4, count: 2, expCount: 1, text: '次の自分の手番まで効果を受けない' },
  5: { name: '魔術師', value: 5, count: 2, expCount: 1, target: 'any', respond: '手札を捨てる', text: '自分か相手の手札を捨てさせ、引き直させる' },
  6: { name: '将軍', value: 6, count: 1, expCount: 1, target: 'other', respond: '手札を交換する', text: '相手と手札を交換する' },
  7: { name: '大臣', value: 7, count: 1, expCount: 0, text: '手札の合計が12以上になると脱落' },
  8: { name: '姫', value: 8, count: 1, expCount: 1, text: '出すか捨てると脱落' },
  10: { name: '町娘', value: 0, count: 0, expCount: 1, text: '山札切れの勝負では強さが7になる' },
  13: { name: '商人', value: 3, count: 0, expCount: 1, target: 'other', respond: '手札を調べさせる', text: '相手の手札の強さが3以下なら脱落させる' },
  14: { name: '執事', value: 4, count: 0, expCount: 1, text: '捨て札にある間、あなたの手札の強さ＋2' },
  15: { name: '学者', value: 5, count: 0, expCount: 1, target: 'other', respond: '勝負する！', text: '手札を比べ、強い方が脱落' },
  17: { name: '女侯爵', value: 7, count: 0, expCount: 1, text: '手札の合計が12以上なら、必ずこれを出す' },
};

export const countOf = (card: Card, expansion: boolean) => (expansion ? CARDS[card].expCount : CARDS[card].count);

/** その構成で使うカードを、強さの順に返す */
export const deckCards = (expansion: boolean): Card[] =>
  (Object.keys(CARDS).map(Number) as Card[])
    .filter((c) => countOf(c, expansion) > 0)
    .sort((a, b) => CARDS[a].value - CARDS[b].value || a - b);

/** 兵士で宣言できる強さ */
export const guessValues = (expansion: boolean) =>
  [...new Set(deckCards(expansion).map((c) => CARDS[c].value))].filter((v) => v !== 1);

export const valueLabel = (value: number, expansion: boolean) =>
  `${value} ${deckCards(expansion).filter((c) => CARDS[c].value === value).map((c) => CARDS[c].name).join('・')}`;

/** 手札の条件で、出すカードが決まってしまう場合はそのカードを返す */
export const forcedCard = (hand: readonly Card[]): Card | null =>
  hand.includes(17) && hand.reduce((sum, c) => sum + CARDS[c].value, 0) >= 12 ? 17 : null;
