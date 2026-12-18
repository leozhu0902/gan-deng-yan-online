const {
  createDeck,
  shuffleDeck,
  sortHand,
  resolvePlay,
  findHints,
} = require('./rules');

const MAX_PLAYERS = 10;
const BOT_NAMES = [
  '东北老铁', '长春牌王', '哈尔滨大舅', '沈阳小老弟', '成都麻神',
  '铁岭战神', '大连海王', '锦州烧烤侠', '吉林雪人', '丹东草莓哥',
];
const BOT_AVATARS = [
  'avatars/avatar_1.png',
  'avatars/avatar_2.png',
  'avatars/avatar_3.png',
  'avatars/avatar_4.png',
  'avatars/avatar_5.png',
  'avatars/avatar_6.png',
  'avatars/avatar_7.png',
  'avatars/avatar_8.png',
  'avatars/avatar_9.png',
];

class GameRoom {
  constructor(roomCode, hostPlayer) {
    this.roomCode = roomCode;
    this.hostId = hostPlayer.id;
    this.baseScore = 1;
    this.numDecks = 1; // 1 = 一副牌(54张), 2 = 两副牌(108张)
    this.maxRounds = 16; // 16 | 32 | 48
    this.status = 'waiting'; // 'waiting' | 'playing' | 'round_over' | 'match_over'
    this.roundNumber = 0;
    this.dealerId = hostPlayer.id;
    this.players = [this._makePlayer(hostPlayer)];
    this.deck = [];
    this.currentTurnIndex = 0;
    this.tablePlay = null; // { playerId, playerName, cards, interp }
    this.lastPlayPlayerId = null;
    this.passedIds = new Set();
    this.bombCount = 0;
    this.lastEvent = null; // 用于前端播报动画/音效
    this.lastRoundResult = null;
    this.matchSummary = null;
    this.createdAt = Date.now();
    this.updatedAt = Date.now();
  }

  _makePlayer({ id, name, avatar, socketId = null, isBot = false }) {
    return {
      id,
      name,
      avatar: avatar || '😎',
      socketId,
      isBot,
      connected: true,
      hand: [],
      hasPlayedCard: false,
      totalScore: 0,
      winsCount: 0,
      springCount: 0,
      lastActionText: '',
    };
  }

  touch() {
    this.updatedAt = Date.now();
  }

  getPlayer(playerId) {
    return this.players.find((p) => p.id === playerId);
  }

  addPlayer(playerInfo) {
    this.touch();
    const existing = this.getPlayer(playerInfo.id);
    if (existing) {
      existing.socketId = playerInfo.socketId;
      existing.connected = true;
      if (playerInfo.name) existing.name = playerInfo.name;
      if (playerInfo.avatar) existing.avatar = playerInfo.avatar;
      return { ok: true, rejoined: true, player: existing };
    }
    if (this.status === 'playing') {
      return { ok: false, error: '对局已经开始，请等本局结束或加入其他房间' };
    }
    if (this.players.length >= MAX_PLAYERS) {
      return { ok: false, error: `房间已满（最多${MAX_PLAYERS}人）` };
    }
    const p = this._makePlayer(playerInfo);
    this.players.push(p);
    return { ok: true, rejoined: false, player: p };
  }

  addBot() {
    this.touch();
    if (this.status === 'playing') {
      return { ok: false, error: '游戏进行中不能添加人机' };
    }
    if (this.players.length >= MAX_PLAYERS) {
      return { ok: false, error: `房间已满（最多${MAX_PLAYERS}人）` };
    }
    const usedNames = new Set(this.players.map((p) => p.name));
    const usedAvatars = new Set(this.players.map((p) => p.avatar));
    const botIdx = this.players.filter((p) => p.isBot).length;
    const name = BOT_NAMES.find((n) => !usedNames.has(n)) || `AI老铁${botIdx + 1}`;
    const avatar = BOT_AVATARS.find((a) => !usedAvatars.has(a)) || BOT_AVATARS[botIdx % BOT_AVATARS.length];
    const bot = this._makePlayer({
      id: `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      avatar,
      isBot: true,
    });
    this.players.push(bot);
    return { ok: true, player: bot };
  }

  removePlayer(playerId) {
    this.touch();
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return { ok: false };
    const player = this.players[idx];
    if (this.status === 'playing') {
      // 游戏进行中掉线/离开只标记离线，保留座位方便重连
      player.connected = false;
      player.socketId = null;
      return { ok: true, markedOffline: true };
    }
    this.players.splice(idx, 1);
    if (this.hostId === playerId) {
      const nextHuman = this.players.find((p) => !p.isBot);
      this.hostId = nextHuman ? nextHuman.id : (this.players[0]?.id || null);
    }
    return { ok: true, removed: true };
  }

  setBaseScore(score) {
    if (![1, 2, 5, 10].includes(Number(score))) return;
    this.baseScore = Number(score);
    this.touch();
  }

  setNumDecks(num) {
    if (num !== 1 && num !== 2) return;
    this.numDecks = num;
    this.touch();
  }

  setMaxRounds(rounds) {
    if (![16, 32, 48].includes(Number(rounds))) return;
    this.maxRounds = Number(rounds);
    this.touch();
  }

  resetMatch() {
    this.touch();
    this.status = 'waiting';
    this.roundNumber = 0;
    this.deck = [];
    this.tablePlay = null;
    this.lastPlayPlayerId = null;
    this.passedIds = new Set();
    this.bombCount = 0;
    this.lastRoundResult = null;
    this.matchSummary = null;
    this.dealerId = this.hostId;
    for (const p of this.players) {
      p.hand = [];
      p.hasPlayedCard = false;
      p.totalScore = 0;
      p.winsCount = 0;
      p.springCount = 0;
      p.lastActionText = '';
    }
    this.lastEvent = {
      type: 'MATCH_RESET',
      message: '已开启新牌局，积分清零，等待房主发牌',
      ts: Date.now(),
    };
    return { ok: true };
  }

  startGame() {
    this.touch();
    if (this.players.length < 2) {
      return { ok: false, error: '至少需要2名玩家才能开始游戏（可点击“添加人机”凑人数）' };
    }
    if (this.status === 'match_over' || this.roundNumber >= this.maxRounds) {
      this.resetMatch();
    }
    this.roundNumber += 1;
    this.status = 'playing';
    this.deck = shuffleDeck(createDeck(this.numDecks));
    this.tablePlay = null;
    this.lastPlayPlayerId = null;
    this.passedIds = new Set();
    this.bombCount = 0;
    this.lastRoundResult = null;
    this.matchSummary = null;

    // 确定庄家（第一局房主，后续局上局赢家）
    let dealerIndex = this.players.findIndex((p) => p.id === this.dealerId);
    if (dealerIndex === -1) {
      dealerIndex = 0;
      this.dealerId = this.players[0].id;
    }

    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const count = i === dealerIndex ? 6 : 5;
      p.hand = sortHand(this.deck.splice(0, count));
      p.hasPlayedCard = false;
      p.lastActionText = '';
    }

    this.currentTurnIndex = dealerIndex;
    const dealer = this.players[dealerIndex];
    this.lastEvent = {
      type: 'ROUND_START',
      message: `第 ${this.roundNumber}/${this.maxRounds} 轮开始（${this.numDecks === 2 ? '两副牌 108张' : '一副牌 54张'}）！庄家【${dealer.name}】抓6张先出`,
      ts: Date.now(),
    };
    return { ok: true };
  }

  getCurrentPlayer() {
    return this.players[this.currentTurnIndex] || null;
  }

  playCards(playerId, cardIds) {
    this.touch();
    if (this.status !== 'playing') {
      return { ok: false, error: '当前不在对局中' };
    }
    const current = this.getCurrentPlayer();
    if (!current || current.id !== playerId) {
      return { ok: false, error: '还没轮到你出牌哦' };
    }
    if (!Array.isArray(cardIds) || cardIds.length === 0) {
      return { ok: false, error: '请先选择要出的牌' };
    }

    // 校验玩家手牌是否包含这些牌
    const cardMap = new Map(current.hand.map((c) => [c.id, c]));
    const selected = [];
    const seen = new Set();
    for (const id of cardIds) {
      if (seen.has(id) || !cardMap.has(id)) {
        return { ok: false, error: '选中的牌不在手牌中' };
      }
      seen.add(id);
      selected.push(cardMap.get(id));
    }

    const allowLastJokerSingle =
      this.deck.length === 0 && current.hand.length === 1 && selected.length === 1;
    const tableInterp = this.tablePlay ? this.tablePlay.interp : null;
    const resolved = resolvePlay(selected, tableInterp, { allowLastJokerSingle });

    if (!resolved) {
      if (selected.length === 1 && selected[0].isJoker) {
        return { ok: false, error: '大小王是赖子，不能单出！请搭配其他牌或出王炸' };
      }
      return {
        ok: false,
        error: tableInterp
          ? '管不上！记住干瞪眼规则：单张/对子/顺子只能严格大一点（2可管3~A，炸弹通吃）'
          : '不是合法的干瞪眼牌型哦',
      };
    }

    // 移除手牌
    current.hand = sortHand(current.hand.filter((c) => !seen.has(c.id)));
    current.hasPlayedCard = true;
    current.lastActionText = resolved.label;

    if (resolved.isBomb) {
      this.bombCount += 1;
    }

    // 清空其他人的“过”状态
    for (const p of this.players) {
      if (p.id !== current.id) p.lastActionText = '';
    }
    this.passedIds = new Set();
    this.lastPlayPlayerId = current.id;
    this.tablePlay = {
      playerId: current.id,
      playerName: current.name,
      cards: sortHand(selected),
      interp: resolved,
    };

    // 检查是否出完获胜
    if (current.hand.length === 0) {
      this._finishRound(current);
      return { ok: true, resolved, won: true };
    }

    this.lastEvent = {
      type: resolved.isBomb ? 'BOMB' : 'PLAY',
      playerId: current.id,
      playerName: current.name,
      label: resolved.label,
      warningOneCard: current.hand.length === 1,
      message: resolved.isBomb
        ? `💥 ${current.name} 甩出【${resolved.label}】！倍数翻倍 ×${Math.pow(2, this.bombCount)}`
        : `${current.name} 出了 ${resolved.label}`,
      ts: Date.now(),
    };

    // 轮到下一位
    this.currentTurnIndex = (this.currentTurnIndex + 1) % this.players.length;
    return { ok: true, resolved, won: false };
  }

  passTurn(playerId) {
    this.touch();
    if (this.status !== 'playing') {
      return { ok: false, error: '当前不在对局中' };
    }
    const current = this.getCurrentPlayer();
    if (!current || current.id !== playerId) {
      return { ok: false, error: '还没轮到你操作哦' };
    }
    if (!this.tablePlay || this.lastPlayPlayerId === current.id) {
      return { ok: false, error: '你是本轮领出玩家，必须出牌，不能过哦！' };
    }

    current.lastActionText = '要不起 / 过';
    this.passedIds.add(current.id);

    // 推进到下一位
    this.currentTurnIndex = (this.currentTurnIndex + 1) % this.players.length;
    const nextPlayer = this.getCurrentPlayer();

    // 如果转了一圈回到最后出牌的人，说明其他人都要不起 -> 赢下本墩并摸1张牌！
    if (nextPlayer.id === this.lastPlayPlayerId) {
      this.tablePlay = null;
      this.passedIds = new Set();
      for (const p of this.players) {
        p.lastActionText = '';
      }

      let drewCard = null;
      if (this.deck.length > 0) {
        drewCard = this.deck.shift();
        nextPlayer.hand = sortHand([...nextPlayer.hand, drewCard]);
        nextPlayer.lastActionText = '摸1张牌';
      }

      this.lastEvent = {
        type: 'TRICK_WIN',
        playerId: nextPlayer.id,
        playerName: nextPlayer.name,
        drew: Boolean(drewCard),
        message: drewCard
          ? `🃏 没人管得上！【${nextPlayer.name}】摸了1张牌，继续领出`
          : `🃏 没人管得上！牌堆已空，【${nextPlayer.name}】继续领出`,
        ts: Date.now(),
      };
    } else {
      this.lastEvent = {
        type: 'PASS',
        playerId: current.id,
        playerName: current.name,
        message: `${current.name}：干瞪眼，要不起！`,
        ts: Date.now(),
      };
    }

    return { ok: true };
  }

  _finishRound(winner) {
    const isFinalRound = this.roundNumber >= this.maxRounds;
    this.status = isFinalRound ? 'match_over' : 'round_over';
    this.dealerId = winner.id;
    winner.winsCount += 1;
    const multiplier = Math.pow(2, this.bombCount);

    let winnerGain = 0;
    const details = this.players.map((p) => {
      if (p.id === winner.id) {
        return {
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          isWinner: true,
          remainingCount: 0,
          remainingCards: [],
          isSpring: false,
          delta: 0,
          totalScore: p.totalScore,
        };
      }
      const isSpring = !p.hasPlayedCard; // 一张未出，关门/春天！
      const count = p.hand.length;
      const jokerCount = p.hand.filter((card) => card.isJoker).length;
      const isSingleExempt = count === 1 && jokerCount === 0 && p.hand[0].rank !== 3;
      const isSingleThree = count === 1 && jokerCount === 0 && p.hand[0].rank === 3;
      const jokerMultiplier = jokerCount > 0 ? Math.pow(2, jokerCount) : 1;

      if (isSpring && !isSingleExempt) p.springCount += 1;

      const penalty = isSingleExempt
        ? 0
        : count * this.baseScore * multiplier * jokerMultiplier * (isSpring ? 2 : 1);

      p.totalScore -= penalty;
      winnerGain += penalty;
      return {
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isWinner: false,
        remainingCount: count,
        remainingCards: p.hand,
        jokerCount,
        jokerMultiplier,
        isSingleExempt,
        isSingleThree,
        isSpring: isSpring && !isSingleExempt,
        delta: penalty === 0 ? 0 : -penalty,
        totalScore: p.totalScore,
      };
    });

    winner.totalScore += winnerGain;
    const winnerDetail = details.find((d) => d.id === winner.id);
    winnerDetail.delta = winnerGain;
    winnerDetail.totalScore = winner.totalScore;

    this.lastRoundResult = {
      roundNumber: this.roundNumber,
      maxRounds: this.maxRounds,
      isFinalRound,
      winnerId: winner.id,
      winnerName: winner.name,
      baseScore: this.baseScore,
      bombCount: this.bombCount,
      multiplier,
      details,
    };

    if (isFinalRound) {
      const rankings = [...this.players]
        .sort((a, b) => {
          if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
          return b.winsCount - a.winsCount;
        })
        .map((p, idx) => ({
          rank: idx + 1,
          id: p.id,
          name: p.name,
          avatar: p.avatar,
          totalScore: p.totalScore,
          winsCount: p.winsCount,
          springCount: p.springCount,
        }));

      this.matchSummary = {
        totalRounds: this.roundNumber,
        maxRounds: this.maxRounds,
        numDecks: this.numDecks,
        baseScore: this.baseScore,
        champion: rankings[0] || null,
        rankings,
      };

      this.lastEvent = {
        type: 'MATCH_OVER',
        winnerId: winner.id,
        winnerName: winner.name,
        message: `🏆 ${this.maxRounds} 轮全部结束！总冠军【${rankings[0]?.name || winner.name}】（总分 ${rankings[0]?.totalScore >= 0 ? '+' : ''}${rankings[0]?.totalScore ?? 0}）`,
        ts: Date.now(),
      };
    } else {
      this.lastEvent = {
        type: 'ROUND_OVER',
        winnerId: winner.id,
        winnerName: winner.name,
        message: `🏆 第 ${this.roundNumber}/${this.maxRounds} 轮【${winner.name}】获胜！赢得 +${winnerGain} 分`,
        ts: Date.now(),
      };
    }
  }

  getHintsFor(playerId) {
    if (this.status !== 'playing') return [];
    const current = this.getCurrentPlayer();
    if (!current || current.id !== playerId) return [];
    const allowLastJokerSingle = this.deck.length === 0 && current.hand.length === 1;
    const tableInterp = this.tablePlay ? this.tablePlay.interp : null;
    return findHints(current.hand, tableInterp, { allowLastJokerSingle });
  }

  chooseBotAction(botId) {
    const hints = this.getHintsFor(botId);
    if (!this.tablePlay) {
      // 领出时优先出非炸弹、出张数多的或点数小的
      const nonBombs = hints.filter((h) => !h.resolved.isBomb);
      const pool = nonBombs.length > 0 ? nonBombs : hints;
      if (pool.length === 0) return null;
      return { action: 'play', cardIds: pool[0].cards.map((c) => c.id) };
    }
    if (hints.length === 0) {
      return { action: 'pass' };
    }
    // 跟牌时优先用非炸弹管，手牌少于等于4张或桌上是2/对2时果断炸
    const bot = this.getPlayer(botId);
    const nonBombs = hints.filter((h) => !h.resolved.isBomb);
    if (nonBombs.length > 0) {
      return { action: 'play', cardIds: nonBombs[0].cards.map((c) => c.id) };
    }
    // 只有炸弹可管：如果手牌 <= 5 张，或者有人只剩 <= 2 张，就果断炸！
    const anyoneCloseToWin = this.players.some((p) => p.id !== botId && p.hand.length <= 2);
    if (bot.hand.length <= 5 || anyoneCloseToWin || Math.random() < 0.45) {
      return { action: 'play', cardIds: hints[0].cards.map((c) => c.id) };
    }
    return { action: 'pass' };
  }

  getStateForPlayer(playerId) {
    const current = this.getCurrentPlayer();
    const isMyTurn = this.status === 'playing' && current && current.id === playerId;
    const rawHints = isMyTurn ? this.getHintsFor(playerId) : [];
    const myPlayableHints = rawHints.map((h) => ({
      cardIds: h.cards.map((c) => c.id),
      label: h.resolved.label,
      isBomb: h.resolved.isBomb,
    }));
    const playableSet = new Set();
    for (const h of myPlayableHints) {
      for (const id of h.cardIds) playableSet.add(id);
    }

    return {
      roomCode: this.roomCode,
      hostId: this.hostId,
      baseScore: this.baseScore,
      numDecks: this.numDecks,
      maxRounds: this.maxRounds,
      maxPlayers: MAX_PLAYERS,
      status: this.status,
      roundNumber: this.roundNumber,
      dealerId: this.dealerId,
      deckCount: this.deck.length,
      bombCount: this.bombCount,
      multiplier: Math.pow(2, this.bombCount),
      currentTurnPlayerId: current ? current.id : null,
      tablePlay: this.tablePlay,
      lastEvent: this.lastEvent,
      lastRoundResult: this.lastRoundResult,
      matchSummary: this.matchSummary,
      myPlayableHints,
      myPlayableCardIds: [...playableSet],
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        avatar: p.avatar,
        isBot: p.isBot,
        connected: p.connected,
        isHost: p.id === this.hostId,
        isDealer: p.id === this.dealerId,
        cardCount: p.hand.length,
        hasPlayedCard: p.hasPlayedCard,
        totalScore: p.totalScore,
        lastActionText: p.lastActionText,
        // 只有自己能看到自己的手牌；结算时公开所有人余牌
        hand:
          p.id === playerId || this.status === 'round_over' || this.status === 'match_over'
            ? p.hand
            : undefined,
      })),
    };
  }
}

module.exports = { GameRoom };
