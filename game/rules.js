// 干瞪眼核心牌型与比牌规则引擎

const SUITS = ['S', 'H', 'C', 'D']; // 黑桃, 红桃, 梅花, 方块
const RANK_LABELS = {
  3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王',
};

function createDeck(numDecks = 1) {
  const count = numDecks === 2 ? 2 : 1;
  const deck = [];
  for (let d = 1; d <= count; d++) {
    const prefix = count === 1 ? '' : `d${d}_`;
    for (let rank = 3; rank <= 15; rank++) {
      for (const suit of SUITS) {
        deck.push({
          id: `${prefix}${rank}_${suit}`,
          rank,
          suit,
          label: RANK_LABELS[rank],
          isJoker: false,
        });
      }
    }
    deck.push({ id: `${prefix}16_SJ`, rank: 16, suit: 'SJ', label: '小王', isJoker: true });
    deck.push({ id: `${prefix}17_BJ`, rank: 17, suit: 'BJ', label: '大王', isJoker: true });
  }
  return deck;
}

function shuffleDeck(deck) {
  const arr = [...deck];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sortHand(cards) {
  const suitOrder = { BJ: 5, SJ: 4, S: 3, H: 2, C: 1, D: 0 };
  return [...cards].sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return (suitOrder[a.suit] || 0) - (suitOrder[b.suit] || 0);
  });
}

function rankName(rank) {
  return RANK_LABELS[rank] || String(rank);
}

/**
 * 分析一组牌的所有合法牌型解释（考虑大小王作赖子）
 */
function analyzeHand(cards, options = {}) {
  if (!Array.isArray(cards) || cards.length === 0) return [];

  const n = cards.length;
  const jokers = cards.filter((c) => c.isJoker);
  const normals = cards.filter((c) => !c.isJoker);
  const jokerCount = jokers.length;
  const results = [];

  // 1. 单张
  if (n === 1) {
    const c = cards[0];
    if (!c.isJoker) {
      results.push({
        type: 'SINGLE',
        rank: c.rank,
        length: 1,
        isBomb: false,
        bombLevel: 0,
        label: `单张 ${rankName(c.rank)}`,
      });
    } else if (options.allowLastJokerSingle) {
      results.push({
        type: 'SINGLE',
        rank: c.rank,
        length: 1,
        isBomb: false,
        bombLevel: 0,
        label: `${c.label}`,
      });
    }
    return results;
  }

  // 2. 王炸（双王 / 两副牌时的三王炸、四王炸）
  if (n >= 2 && jokerCount === n) {
    const rocketLabels = { 2: '王炸', 3: '三王炸', 4: '四王炸' };
    results.push({
      type: n === 2 ? 'ROCKET' : `ROCKET_${n}`,
      rank: 17,
      length: n,
      isBomb: true,
      bombLevel: 100 + (n - 2),
      label: rocketLabels[n] || `${n}王炸`,
    });
    return results;
  }

  // 统计普通牌的点数分布
  const rankCounts = new Map();
  for (const c of normals) {
    rankCounts.set(c.rank, (rankCounts.get(c.rank) || 0) + 1);
  }
  const uniqueRanks = [...rankCounts.keys()].sort((a, b) => a - b);

  // 3. 对子 / 炸弹（同点数 + 赖子）
  if (uniqueRanks.length === 1) {
    const r = uniqueRanks[0];
    if (n === 2) {
      results.push({
        type: 'PAIR',
        rank: r,
        length: 2,
        isBomb: false,
        bombLevel: 0,
        label: `对${rankName(r)}`,
      });
    } else if (n === 3) {
      results.push({
        type: 'BOMB_3',
        rank: r,
        length: 3,
        isBomb: true,
        bombLevel: 1,
        label: `三张炸 ${rankName(r)}`,
      });
    } else if (n === 4) {
      results.push({
        type: 'BOMB_4',
        rank: r,
        length: 4,
        isBomb: true,
        bombLevel: 2,
        label: `四张炸 ${rankName(r)}`,
      });
    } else if (n >= 5) {
      results.push({
        type: `BOMB_${n}`,
        rank: r,
        length: n,
        isBomb: true,
        bombLevel: n - 2,
        label: `${n}张超级炸 ${rankName(r)}`,
      });
    }
  }

  // 4. 顺子（>= 3张，不含2，范围 3..A）
  if (n >= 3 && n <= 12) {
    const hasTwo = normals.some((c) => c.rank === 15);
    const hasDup = uniqueRanks.some((r) => rankCounts.get(r) > 1);
    if (!hasTwo && !hasDup && normals.length > 0) {
      const minNormal = uniqueRanks[0];
      const maxNormal = uniqueRanks[uniqueRanks.length - 1];
      const maxStart = Math.min(minNormal, 14 - n + 1);
      const minStart = Math.max(3, maxNormal - n + 1);
      for (let start = minStart; start <= maxStart; start++) {
        results.push({
          type: 'STRAIGHT',
          rank: start,
          length: n,
          isBomb: false,
          bombLevel: 0,
          label: `顺子 ${rankName(start)}-${rankName(start + n - 1)}`,
        });
      }
    }
  }

  // 5. 连对 / 双龙（>= 2对即4张起，偶数张，不含2，范围 3..A）
  if (n >= 4 && n % 2 === 0) {
    const pairCount = n / 2;
    const hasTwo = normals.some((c) => c.rank === 15);
    const hasTriple = uniqueRanks.some((r) => rankCounts.get(r) > 2);
    if (!hasTwo && !hasTriple && normals.length > 0 && pairCount <= 12) {
      const minNormal = uniqueRanks[0];
      const maxNormal = uniqueRanks[uniqueRanks.length - 1];
      const maxStart = Math.min(minNormal, 14 - pairCount + 1);
      const minStart = Math.max(3, maxNormal - pairCount + 1);
      for (let start = minStart; start <= maxStart; start++) {
        let missing = 0;
        for (let r = start; r < start + pairCount; r++) {
          missing += 2 - (rankCounts.get(r) || 0);
        }
        if (missing === jokerCount) {
          results.push({
            type: 'DOUBLE_STRAIGHT',
            rank: start,
            length: n,
            isBomb: false,
            bombLevel: 0,
            label: `连对 ${rankName(start)}-${rankName(start + pairCount - 1)}`,
          });
        }
      }
    }
  }

  return results;
}

/**
 * 判断 playInterp 能否管上 tablePlay
 */
function canBeat(playInterp, tablePlay) {
  if (!playInterp) return false;
  if (!tablePlay) return true;

  // 炸弹管牌逻辑
  if (playInterp.isBomb) {
    if (!tablePlay.isBomb) return true;
    if (playInterp.bombLevel > tablePlay.bombLevel) return true;
    if (playInterp.bombLevel === tablePlay.bombLevel && playInterp.rank > tablePlay.rank) {
      return true;
    }
    return false;
  }

  // 非炸弹不能管炸弹
  if (tablePlay.isBomb) return false;

  // 必须同牌型、同张数
  if (playInterp.type !== tablePlay.type || playInterp.length !== tablePlay.length) {
    return false;
  }

  // 单张和对子：严格大一点，或者用 2 / 对2 通吃 3..A
  if (playInterp.type === 'SINGLE' || playInterp.type === 'PAIR') {
    if (tablePlay.rank === 15) return false; // 2 或 对2 只能用炸弹管
    if (playInterp.rank === 15) return true; // 2 或 对2 可管任意 3..A
    return playInterp.rank === tablePlay.rank + 1;
  }

  // 顺子和连对：严格大一点
  if (playInterp.type === 'STRAIGHT' || playInterp.type === 'DOUBLE_STRAIGHT') {
    return playInterp.rank === tablePlay.rank + 1;
  }

  return false;
}

/**
 * 解析并校验一次出牌，返回最佳匹配牌型，不合法则返回 null
 */
function resolvePlay(cards, tablePlay, options = {}) {
  const interps = analyzeHand(cards, options);
  const valid = interps.filter((i) => canBeat(i, tablePlay));
  if (valid.length === 0) return null;

  // 领出时若有多种赖子解释（如 4-5-王 可作 345 或 456），优先选点数大的（456）
  valid.sort((a, b) => {
    if (a.isBomb !== b.isBomb) return a.isBomb ? 1 : -1;
    return b.rank - a.rank;
  });
  return valid[0];
}

/**
 * 从手牌中寻找所有能管上 tablePlay 的推荐出牌组合（用于“提示”按钮和人机AI）
 */
function findHints(hand, tablePlay, options = {}) {
  const sorted = sortHand(hand);
  const jokers = sorted.filter((c) => c.isJoker);
  const normals = sorted.filter((c) => !c.isJoker);

  const byRank = new Map();
  for (const c of normals) {
    if (!byRank.has(c.rank)) byRank.set(c.rank, []);
    byRank.get(c.rank).push(c);
  }

  const hints = [];
  const seenKeys = new Set();

  function addHint(cards) {
    const resolved = resolvePlay(cards, tablePlay, options);
    if (!resolved) return;
    const key = cards.map((c) => c.id).sort().join(',');
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    hints.push({ cards, resolved });
  }

  // 领出时：提供最小顺子、最小连对、最小对子、最小单张、以及炸弹
  if (!tablePlay) {
    // 尝试找顺子（不用赖子优先）
    for (let len = 5; len >= 3; len--) {
      for (let start = 3; start <= 14 - len + 1; start++) {
        const picked = [];
        let ok = true;
        for (let r = start; r < start + len; r++) {
          const list = byRank.get(r);
          if (!list || list.length === 0) {
            ok = false;
            break;
          }
          picked.push(list[0]);
        }
        if (ok) addHint(picked);
      }
    }
    // 尝试找连对
    for (let start = 3; start <= 13; start++) {
      const l1 = byRank.get(start);
      const l2 = byRank.get(start + 1);
      if (l1 && l1.length >= 2 && l2 && l2.length >= 2) {
        addHint([l1[0], l1[1], l2[0], l2[1]]);
      }
    }
    // 找对子
    for (const [r, list] of byRank.entries()) {
      if (list.length >= 2) addHint(list.slice(0, 2));
    }
    // 找单张（从小到大）
    for (const [r, list] of byRank.entries()) {
      addHint([list[0]]);
    }
    // 若只剩一张牌+赖子，也可凑对子
    if (jokers.length >= 1 && normals.length >= 1) {
      addHint([normals[0], jokers[0]]);
    }
    // 王炸
    if (jokers.length === 2) {
      addHint([...jokers]);
    }
    // 兜底：最后一张赖子且牌堆已空
    if (hints.length === 0 && jokers.length === 1 && sorted.length === 1 && options.allowLastJokerSingle) {
      addHint([jokers[0]]);
    }
    return hints;
  }

  // 跟牌时：先找同牌型管牌
  if (!tablePlay.isBomb) {
    if (tablePlay.type === 'SINGLE') {
      if (tablePlay.rank < 14) {
        const nextList = byRank.get(tablePlay.rank + 1);
        if (nextList && nextList.length > 0) addHint([nextList[0]]);
      }
      if (tablePlay.rank < 15) {
        const twos = byRank.get(15);
        if (twos && twos.length > 0) addHint([twos[0]]);
      }
    } else if (tablePlay.type === 'PAIR') {
      const targetRanks = [];
      if (tablePlay.rank < 14) targetRanks.push(tablePlay.rank + 1);
      if (tablePlay.rank < 15) targetRanks.push(15);
      for (const tr of targetRanks) {
        const list = byRank.get(tr) || [];
        if (list.length >= 2) {
          addHint(list.slice(0, 2));
        } else if (list.length === 1 && jokers.length >= 1) {
          addHint([list[0], jokers[0]]);
        }
      }
    } else if (tablePlay.type === 'STRAIGHT') {
      const nextStart = tablePlay.rank + 1;
      const len = tablePlay.length;
      if (nextStart + len - 1 <= 14) {
        const picked = [];
        let neededJokers = 0;
        for (let r = nextStart; r < nextStart + len; r++) {
          const list = byRank.get(r);
          if (list && list.length > 0) picked.push(list[0]);
          else neededJokers++;
        }
        if (neededJokers <= jokers.length && picked.length > 0) {
          addHint([...picked, ...jokers.slice(0, neededJokers)]);
        }
      }
    } else if (tablePlay.type === 'DOUBLE_STRAIGHT') {
      const nextStart = tablePlay.rank + 1;
      const pairCount = tablePlay.length / 2;
      if (nextStart + pairCount - 1 <= 14) {
        const picked = [];
        let neededJokers = 0;
        for (let r = nextStart; r < nextStart + pairCount; r++) {
          const list = byRank.get(r) || [];
          const take = Math.min(2, list.length);
          for (let k = 0; k < take; k++) picked.push(list[k]);
          neededJokers += 2 - take;
        }
        if (neededJokers <= jokers.length && picked.length > 0) {
          addHint([...picked, ...jokers.slice(0, neededJokers)]);
        }
      }
    }
  }

  // 再找所有能管上的炸弹（三张炸 -> 四张炸 -> 王炸）
  // 1. 三张炸（纯牌优先，再用赖子）
  for (const [r, list] of byRank.entries()) {
    if (list.length >= 3) {
      addHint(list.slice(0, 3));
    } else if (list.length === 2 && jokers.length >= 1) {
      addHint([list[0], list[1], jokers[0]]);
    } else if (list.length === 1 && jokers.length >= 2) {
      addHint([list[0], jokers[0], jokers[1]]);
    }
  }
  // 2. 四张炸
  for (const [r, list] of byRank.entries()) {
    if (list.length >= 4) {
      addHint(list.slice(0, 4));
    } else if (list.length === 3 && jokers.length >= 1) {
      addHint([list[0], list[1], list[2], jokers[0]]);
    } else if (list.length === 2 && jokers.length >= 2) {
      addHint([list[0], list[1], jokers[0], jokers[1]]);
    }
  }
  // 3. 四张及以上炸弹（支持两副牌最多8张同点炸）
  for (let size = 5; size <= 8; size++) {
    for (const [r, list] of byRank.entries()) {
      if (list.length >= size) {
        addHint(list.slice(0, size));
      } else if (list.length > 0 && list.length + jokers.length >= size) {
        const need = size - list.length;
        addHint([...list, ...jokers.slice(0, need)]);
      }
    }
  }
  // 4. 王炸（2王 / 3王 / 4王）
  for (let jk = 2; jk <= jokers.length; jk++) {
    addHint(jokers.slice(0, jk));
  }

  return hints;
}

module.exports = {
  SUITS,
  RANK_LABELS,
  createDeck,
  shuffleDeck,
  sortHand,
  rankName,
  analyzeHand,
  canBeat,
  resolvePlay,
  findHints,
};
