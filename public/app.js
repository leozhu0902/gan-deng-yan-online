(() => {
  const socket = io();

  const AVATARS = [
    'avatars/avatar_1.png',
    'avatars/avatar_2.png',
    'avatars/avatar_3.png',
    'avatars/avatar_4.png',
    'avatars/avatar_5.png',
    'avatars/avatar_6.png',
    'avatars/avatar_7.png',
    'avatars/avatar_8.png',
    'avatars/avatar_9.png',
    '😎',
  ];
  const SUIT_SYMBOL = { S: '♠', H: '♥', C: '♣', D: '♦' };

  function isImageAvatar(av) {
    return typeof av === 'string' && (av.startsWith('avatars/') || av.startsWith('/') || av.startsWith('http'));
  }

  function renderAvatarInner(av) {
    if (isImageAvatar(av)) {
      return `<img src="${escapeHtml(av)}" alt="头像" />`;
    }
    return escapeHtml(av || '😎');
  }

  function getOrCreatePlayerId() {
    let id = localStorage.getItem('gdy_player_id');
    if (!id) {
      id = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
      localStorage.setItem('gdy_player_id', id);
    }
    return id;
  }

  function getInitialAvatar() {
    const saved = localStorage.getItem('gdy_avatar');
    if (saved && AVATARS.includes(saved)) return saved;
    return AVATARS[0];
  }

  const state = {
    playerId: getOrCreatePlayerId(),
    nickname: localStorage.getItem('gdy_nickname') || '',
    avatar: getInitialAvatar(),
    roomCode: null,
    room: null,
    selectedCardIds: new Set(),
    quickPhrases: [],
    hintIndex: 0,
    lastEventTs: 0,
    lastResultRound: 0,
    lastMatchSummaryShown: false,
    bubbleTimers: new Map(),
  };

  // DOM 引用
  const $ = (id) => document.getElementById(id);
  const lobbyView = $('lobbyView');
  const gameView = $('gameView');
  const avatarPicker = $('avatarPicker');
  const nicknameInput = $('nicknameInput');
  const roomCodeInput = $('roomCodeInput');
  const createRoomBtn = $('createRoomBtn');
  const joinRoomBtn = $('joinRoomBtn');

  const roomCodeDisplay = $('roomCodeDisplay');
  const waitingCodeDisplay = $('waitingCodeDisplay');
  const roundProgressDisplay = $('roundProgressDisplay');
  const numDecksLabel = $('numDecksLabel');
  const seatCountBadge = $('seatCountBadge');
  const twoDeckRecommendTip = $('twoDeckRecommendTip');
  const guestRoomConfig = $('guestRoomConfig');
  const deckCountDisplay = $('deckCountDisplay');
  const multiplierDisplay = $('multiplierDisplay');
  const opponentsArea = $('opponentsArea');
  const waitingPanel = $('waitingPanel');
  const hostControls = $('hostControls');
  const guestWaitingTip = $('guestWaitingTip');
  const playTablePanel = $('playTablePanel');
  const eventBanner = $('eventBanner');
  const tablePlayCards = $('tablePlayCards');
  const tablePlayMeta = $('tablePlayMeta');
  const tableFelt = $('tableFelt');

  const turnHintBar = $('turnHintBar');
  const myAvatar = $('myAvatar');
  const myName = $('myName');
  const myDealerTag = $('myDealerTag');
  const myTurnTag = $('myTurnTag');
  const myScore = $('myScore');
  const myCardCount = $('myCardCount');
  const myHand = $('myHand');
  const myBubble = $('myBubble');
  const playButtons = $('playButtons');
  const passBtn = $('passBtn');
  const hintBtn = $('hintBtn');
  const clearBtn = $('clearBtn');
  const playBtn = $('playBtn');

  const chatDrawer = $('chatDrawer');
  const phraseGrid = $('phraseGrid');
  const customChatInput = $('customChatInput');
  const resultModal = $('resultModal');
  const matchSummaryModal = $('matchSummaryModal');
  const rulesModal = $('rulesModal');
  const toastEl = $('toast');

  let toastTimer = null;
  function showToast(msg, duration = 2600) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), duration);
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // 初始化头像选择器与 URL 参数
  function initLobby() {
    nicknameInput.value = state.nickname;
    avatarPicker.innerHTML = '';
    AVATARS.forEach((av) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `avatar-opt ${av === state.avatar ? 'selected' : ''}`;
      btn.innerHTML = renderAvatarInner(av);
      btn.addEventListener('click', () => {
        state.avatar = av;
        localStorage.setItem('gdy_avatar', av);
        avatarPicker.querySelectorAll('.avatar-opt').forEach((el) => el.classList.remove('selected'));
        btn.classList.add('selected');
      });
      avatarPicker.appendChild(btn);
    });

    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom) {
      roomCodeInput.value = urlRoom.trim();
      showToast(`已自动填入好友房间号 ${urlRoom.trim()}，选好头像就能进房！`, 3500);
    }
  }

  function saveProfile() {
    const nick = nicknameInput.value.trim();
    state.nickname = nick || `牌友${state.playerId.slice(-3)}`;
    localStorage.setItem('gdy_nickname', state.nickname);
    localStorage.setItem('gdy_avatar', state.avatar);
  }

  function enterGameView(roomCode) {
    state.roomCode = roomCode;
    lobbyView.classList.add('hidden');
    gameView.classList.remove('hidden');
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomCode);
    window.history.replaceState({}, '', url.toString());
  }

  function leaveToLobby() {
    state.roomCode = null;
    state.room = null;
    state.selectedCardIds.clear();
    resultModal.classList.add('hidden');
    matchSummaryModal.classList.add('hidden');
    gameView.classList.add('hidden');
    lobbyView.classList.remove('hidden');
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());
  }

  function copyInviteLink() {
    if (!state.roomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${state.roomCode}`;
    const text = `来打干瞪眼！点链接直接进房：${url} （房间号：${state.roomCode}）`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast('✅ 邀请链接已复制，快发到微信群喊人！'),
        () => fallbackCopy(text)
      );
    } else {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast('✅ 邀请链接已复制，快发给好友！');
    } catch (_e) {
      showToast(`房号：${state.roomCode}，直接发给好友即可`);
    }
    document.body.removeChild(ta);
  }

  // ==================== 扑克牌渲染 ====================
  function createCardEl(card, opts = {}) {
    const { selectable = false, highlightPlayable = false, dimmed = false } = opts;
    const div = document.createElement('div');
    div.className = 'poker-card';
    div.dataset.id = card.id;

    if (highlightPlayable) div.classList.add('playable');
    if (dimmed) div.classList.add('dimmed');

    const playableBadgeHtml = highlightPlayable ? '<span class="playable-pill">可接</span>' : '';

    if (card.isJoker) {
      div.classList.add(card.rank === 17 ? 'joker-big' : 'joker-small');
      div.innerHTML = `
        ${playableBadgeHtml}
        <div class="joker-vertical">${card.label}</div>
        <span class="wildcard-badge">赖子</span>
        <div class="card-center-suit">${card.rank === 17 ? '👑' : '🃏'}</div>
      `;
    } else {
      const isRed = card.suit === 'H' || card.suit === 'D';
      div.classList.add(isRed ? 'red' : 'black');
      const sym = SUIT_SYMBOL[card.suit] || '';
      div.innerHTML = `
        ${playableBadgeHtml}
        <div class="card-corner">
          <span class="card-rank">${card.label}</span>
          <span class="card-suit">${sym}</span>
        </div>
        <div class="card-center-suit">${sym}</div>
      `;
    }

    if (selectable) {
      if (state.selectedCardIds.has(card.id)) {
        div.classList.add('selected');
      }
      div.addEventListener('click', () => {
        SoundFX.cardSelect();
        if (state.selectedCardIds.has(card.id)) {
          state.selectedCardIds.delete(card.id);
          div.classList.remove('selected');
        } else {
          state.selectedCardIds.add(card.id);
          div.classList.add('selected');
        }
      });
    }
    return div;
  }

  // ==================== 渲染房间状态 ====================
  function renderRoom(room) {
    state.room = room;
    state.hintIndex = 0;

    roomCodeDisplay.textContent = room.roomCode;
    waitingCodeDisplay.textContent = room.roomCode;
    roundProgressDisplay.textContent = `${room.roundNumber}/${room.maxRounds || 16}`;
    numDecksLabel.textContent = room.numDecks === 2 ? '两副牌' : '一副牌';
    deckCountDisplay.textContent = room.deckCount;
    multiplierDisplay.textContent = `×${room.multiplier}`;
    seatCountBadge.textContent = `${room.players.length}/${room.maxPlayers || 10}人`;

    const meIndex = room.players.findIndex((p) => p.id === state.playerId);
    const me = meIndex >= 0 ? room.players[meIndex] : null;
    const isHost = room.hostId === state.playerId;

    // 事件音效与震动
    if (room.lastEvent && room.lastEvent.ts && room.lastEvent.ts !== state.lastEventTs) {
      state.lastEventTs = room.lastEvent.ts;
      if (room.lastEvent.type === 'BOMB') {
        SoundFX.bomb();
        tableFelt.classList.remove('bomb-shake');
        void tableFelt.offsetWidth;
        tableFelt.classList.add('bomb-shake');
      } else if (room.lastEvent.type === 'PLAY') {
        SoundFX.cardPlay();
      } else if (room.lastEvent.type === 'PASS') {
        SoundFX.pass();
      } else if (room.lastEvent.type === 'TRICK_WIN') {
        SoundFX.drawCard();
      } else if (room.lastEvent.type === 'ROUND_OVER' || room.lastEvent.type === 'MATCH_OVER') {
        SoundFX.win();
      }
    }

    // 1. 对手席位
    const opponents = [];
    if (meIndex >= 0) {
      for (let offset = 1; offset < room.players.length; offset++) {
        opponents.push(room.players[(meIndex + offset) % room.players.length]);
      }
    } else {
      opponents.push(...room.players);
    }

    opponentsArea.classList.toggle('compact', opponents.length >= 6);
    opponentsArea.innerHTML = '';
    opponents.forEach((p) => {
      const card = document.createElement('div');
      card.className = 'opponent-card';
      card.dataset.playerId = p.id;
      if (room.status === 'playing' && room.currentTurnPlayerId === p.id) {
        card.classList.add('active-turn');
      }
      if (!p.connected && !p.isBot) {
        card.classList.add('offline');
      }

      const dangerOne = room.status === 'playing' && p.cardCount === 1;
      card.innerHTML = `
        <div class="opp-avatar-wrap">
          <div class="avatar-box avatar-md">${renderAvatarInner(p.avatar)}</div>
          ${p.isDealer ? '<span class="dealer-tag opp-dealer-corner">庄</span>' : ''}
          ${room.status !== 'waiting' ? `<span class="opp-count-corner ${dangerOne ? 'danger-one' : ''}">${p.cardCount}</span>` : ''}
        </div>
        <div class="opp-info">
          <div class="opp-name-row">
            <span class="opp-name">${escapeHtml(p.name)}</span>
            ${p.isDealer ? '<span class="dealer-tag opp-dealer-inline">庄</span>' : ''}
            ${p.isBot ? '<span class="bot-tag">AI</span>' : ''}
          </div>
          <div class="opp-stats">
            <span class="opp-score-text">${p.totalScore >= 0 ? '+' : ''}${p.totalScore}分</span>
            ${room.status !== 'waiting' ? `<span class="card-count-badge ${dangerOne ? 'danger-one' : ''}">${dangerOne ? '剩1张!' : `剩${p.cardCount}张`}</span>` : `<span class="opp-ready-text">${p.connected || p.isBot ? '就绪' : '离线'}</span>`}
          </div>
        </div>
        ${p.lastActionText && room.status === 'playing' ? `<div class="opp-action-pill">${escapeHtml(p.lastActionText)}</div>` : ''}
      `;

      if (isHost && p.isBot && room.status !== 'playing') {
        const kick = document.createElement('button');
        kick.className = 'kick-bot-btn';
        kick.textContent = '✕';
        kick.title = '移除人机';
        kick.addEventListener('click', () => {
          socket.emit('remove_bot', { botId: p.id });
        });
        card.appendChild(kick);
      }

      opponentsArea.appendChild(card);
    });

    // 2. 中央面板
    if (room.status === 'waiting') {
      waitingPanel.classList.remove('hidden');
      playTablePanel.classList.add('hidden');
      hostControls.classList.toggle('hidden', !isHost);
      guestWaitingTip.classList.toggle('hidden', isHost);

      document.querySelectorAll('#numDecksChips .chip').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.decks) === (room.numDecks || 1));
      });
      twoDeckRecommendTip.classList.toggle(
        'hidden',
        !(room.players.length >= 6 && (room.numDecks || 1) === 1)
      );
      document.querySelectorAll('#maxRoundsChips .chip').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.rounds) === (room.maxRounds || 16));
      });
      guestRoomConfig.textContent = `${room.numDecks === 2 ? '两副牌(108张)' : '一副牌(54张)'} · ${room.maxRounds || 16}轮 · ${room.baseScore}分`;

      document.querySelectorAll('#baseScoreChips .chip').forEach((btn) => {
        btn.classList.toggle('active', Number(btn.dataset.score) === room.baseScore);
      });
    } else {
      waitingPanel.classList.add('hidden');
      playTablePanel.classList.remove('hidden');
      eventBanner.textContent = room.lastEvent ? room.lastEvent.message : '对局进行中...';

      tablePlayCards.innerHTML = '';
      if (room.tablePlay && room.tablePlay.cards.length > 0) {
        room.tablePlay.cards.forEach((c) => {
          tablePlayCards.appendChild(createCardEl(c, { selectable: false }));
        });
        tablePlayMeta.textContent = `${room.tablePlay.playerName} · ${room.tablePlay.interp.label}`;
      } else {
        tablePlayMeta.textContent = room.status === 'playing' ? '新的一墩，等待领出玩家出牌...' : '';
      }
    }

    // 3. 自己的区域 + 接牌智能高亮
    if (me) {
      myAvatar.innerHTML = renderAvatarInner(me.avatar);
      myName.textContent = me.name;
      myDealerTag.classList.toggle('hidden', !me.isDealer);
      myScore.textContent = me.totalScore;
      myCardCount.textContent = me.cardCount;

      const isMyTurn = room.status === 'playing' && room.currentTurnPlayerId === me.id;
      const isFollowing = isMyTurn && room.tablePlay && room.tablePlay.playerId !== me.id;
      const hints = room.myPlayableHints || [];
      const playableIds = new Set(room.myPlayableCardIds || []);

      myTurnTag.classList.toggle('hidden', !isMyTurn);
      playButtons.classList.toggle('hidden', room.status !== 'playing');

      passBtn.disabled = !isFollowing;
      playBtn.disabled = !isMyTurn;
      hintBtn.disabled = !isMyTurn;
      clearBtn.disabled = !isMyTurn;

      // 实时提示条 + 过牌按钮高亮
      passBtn.classList.remove('btn-pass-highlight');
      turnHintBar.classList.remove('hidden', 'can-beat', 'no-beat', 'lead-turn');

      if (!isMyTurn) {
        turnHintBar.classList.add('hidden');
      } else if (isFollowing) {
        if (hints.length > 0) {
          const previewLabels = [...new Set(hints.map((h) => h.label))].slice(0, 3).join(' / ');
          turnHintBar.classList.add('can-beat');
          turnHintBar.textContent = `✨ 接得上！绿框高亮的牌可管上（${previewLabels}），点「💡提示」一键选牌`;
        } else {
          turnHintBar.classList.add('no-beat');
          turnHintBar.textContent = '👀 接不上啦，干瞪眼吧！请点「要不起 / 过」';
          passBtn.classList.add('btn-pass-highlight');
        }
      } else {
        turnHintBar.classList.add('lead-turn');
        turnHintBar.textContent = '🎯 轮到你领出！任意选合法牌型出牌（也可点「💡提示」）';
      }

      // 清理已不在手牌中的选中状态
      const handIds = new Set((me.hand || []).map((c) => c.id));
      for (const id of [...state.selectedCardIds]) {
        if (!handIds.has(id)) state.selectedCardIds.delete(id);
      }

      myHand.classList.toggle('dense', (me.hand || []).length >= 8);
      myHand.innerHTML = '';
      (me.hand || []).forEach((c) => {
        const highlightPlayable = Boolean(isFollowing && playableIds.has(c.id));
        const dimmed = Boolean(isFollowing && !playableIds.has(c.id));
        myHand.appendChild(
          createCardEl(c, {
            selectable: room.status === 'playing',
            highlightPlayable,
            dimmed,
          })
        );
      });
    }

    // 4. 本局结算 / 最终全场总榜自动结算
    if (room.status === 'match_over' && room.matchSummary) {
      resultModal.classList.add('hidden');
      if (!state.lastMatchSummaryShown) {
        state.lastMatchSummaryShown = true;
        renderMatchSummaryModal(room.matchSummary, room.lastRoundResult, isHost);
      }
    } else if (room.status === 'round_over' && room.lastRoundResult) {
      state.lastMatchSummaryShown = false;
      matchSummaryModal.classList.add('hidden');
      if (state.lastResultRound !== room.lastRoundResult.roundNumber) {
        state.lastResultRound = room.lastRoundResult.roundNumber;
        renderResultModal(room.lastRoundResult, isHost);
      }
    } else {
      state.lastMatchSummaryShown = false;
      if (room.roundNumber === 0) state.lastResultRound = 0;
      resultModal.classList.add('hidden');
      matchSummaryModal.classList.add('hidden');
    }
  }

  function renderMatchSummaryModal(summary, lastRound, isHost) {
    const champName = summary.champion ? summary.champion.name : '';
    $('matchSummaryTitle').textContent = `🏆 ${summary.totalRounds} 轮收官！恭喜 ${champName} 夺冠`;
    $('matchSummarySub').textContent = `${summary.numDecks === 2 ? '两副牌' : '一副牌'} · 每张 ${summary.baseScore} 分 · 第 ${summary.totalRounds} 轮赢家：${lastRound ? lastRound.winnerName : '-'}`;

    const list = $('matchRankList');
    list.innerHTML = '';
    const medals = ['🥇', '🥈', '🥉'];

    summary.rankings.forEach((r) => {
      const row = document.createElement('div');
      const rankClass = r.rank <= 3 ? `rank-${r.rank}` : '';
      row.className = `result-row ${rankClass}`;
      row.innerHTML = `
        <div class="result-player-wrap">
          <div class="rank-medal">${medals[r.rank - 1] || r.rank}</div>
          <div class="avatar-box avatar-sm">${renderAvatarInner(r.avatar)}</div>
          <div class="result-player">
            <div class="result-name">
              <span>${escapeHtml(r.name)}</span>
              ${r.rank === 1 ? '<span class="dealer-tag">总冠军</span>' : ''}
            </div>
            <div class="result-cards-text">赢 ${r.winsCount} 轮${r.springCount > 0 ? ` · 被关门 ${r.springCount} 次` : ''}</div>
          </div>
        </div>
        <div class="result-score">
          <div class="${r.totalScore >= 0 ? 'delta-pos' : 'delta-neg'}">${r.totalScore >= 0 ? '+' : ''}${r.totalScore}</div>
          <div class="total-sub">最终总分</div>
        </div>
      `;
      list.appendChild(row);
    });

    $('resetMatchBtn').classList.toggle('hidden', !isHost);
    $('waitResetTip').classList.toggle('hidden', isHost);
    matchSummaryModal.classList.remove('hidden');
  }

  function renderResultModal(res, isHost) {
    $('resultTitle').textContent = `${res.winnerName} 赢下第 ${res.roundNumber}/${res.maxRounds || 16} 轮！`;
    $('resultSub').textContent = `每张 ${res.baseScore} 分 · 炸弹 ${res.bombCount} 次（×${res.multiplier}倍）`;
    const list = $('resultList');
    list.innerHTML = '';

    res.details.forEach((d) => {
      const row = document.createElement('div');
      row.className = `result-row ${d.isWinner ? 'winner' : ''}`;
      const cardsText = d.isWinner
        ? '全部出完！'
        : `剩 ${d.remainingCount} 张：${d.remainingCards.map((c) => c.label).join(' ')}`;
      const badges = [
        d.isWinner ? '<span class="dealer-tag">赢家</span>' : '',
        d.isSingleExempt ? '<span class="exempt-badge">剩1张免单</span>' : '',
        d.isSingleThree ? '<span class="three-badge">单3不免单</span>' : '',
        d.jokerCount > 0 ? `<span class="joker-pen-badge">烂王 ×${d.jokerMultiplier}</span>` : '',
        d.isSpring ? '<span class="spring-badge">被关门 ×2</span>' : '',
      ].join('');

      row.innerHTML = `
        <div class="result-player-wrap">
          <div class="avatar-box avatar-sm">${renderAvatarInner(d.avatar)}</div>
          <div class="result-player">
            <div class="result-name">
              <span>${escapeHtml(d.name)}</span>
              ${badges}
            </div>
            <div class="result-cards-text">${escapeHtml(cardsText)}</div>
          </div>
        </div>
        <div class="result-score">
          <div class="${d.delta > 0 ? 'delta-pos' : d.delta < 0 ? 'delta-neg' : 'delta-zero'}">${d.delta > 0 ? '+' : ''}${d.delta}</div>
          <div class="total-sub">总分 ${d.totalScore}</div>
        </div>
      `;
      list.appendChild(row);
    });

    const nextBtn = $('nextRoundBtn');
    nextBtn.textContent = `🎴 开始第 ${res.roundNumber + 1}/${res.maxRounds || 16} 轮`;
    nextBtn.classList.toggle('hidden', !isHost);
    $('waitNextRoundTip').classList.toggle('hidden', isHost);
    resultModal.classList.remove('hidden');
  }

  // ==================== 气泡与口头禅 ====================
  function renderPhraseGrid() {
    phraseGrid.innerHTML = '';
    state.quickPhrases.forEach((p) => {
      const btn = document.createElement('button');
      btn.className = 'phrase-btn';
      btn.innerHTML = `<span>${p.emoji}</span><span>${escapeHtml(p.text)}</span>`;
      btn.addEventListener('click', () => {
        socket.emit('send_chat', { phraseId: p.id });
        chatDrawer.classList.add('hidden');
      });
      phraseGrid.appendChild(btn);
    });
  }

  function showSpeechBubble({ playerId, text, emoji }) {
    SoundFX.chatPop();
    SoundFX.speak(text);

    const display = `${emoji || '💬'} ${text}`;
    if (playerId === state.playerId) {
      myBubble.textContent = display;
      myBubble.classList.remove('hidden');
      clearTimeout(state.bubbleTimers.get('me'));
      state.bubbleTimers.set(
        'me',
        setTimeout(() => myBubble.classList.add('hidden'), 3800)
      );
      return;
    }

    const oppCard = opponentsArea.querySelector(`.opponent-card[data-player-id="${playerId}"]`);
    if (!oppCard) return;

    let bubble = oppCard.querySelector('.speech-bubble');
    if (!bubble) {
      bubble = document.createElement('div');
      bubble.className = 'speech-bubble';
      oppCard.appendChild(bubble);
    }
    bubble.textContent = display;
    bubble.classList.remove('hidden');

    clearTimeout(state.bubbleTimers.get(playerId));
    state.bubbleTimers.set(
      playerId,
      setTimeout(() => bubble.remove(), 3800)
    );
  }

  // ==================== 事件绑定 ====================
  createRoomBtn.addEventListener('click', () => {
    saveProfile();
    socket.emit(
      'create_room',
      { playerId: state.playerId, name: state.nickname, avatar: state.avatar },
      (res) => {
        if (!res || !res.ok) return showToast(res?.error || '创建房间失败');
        enterGameView(res.roomCode);
        showToast(`房间 ${res.roomCode} 创建成功！点上方按钮复制邀请链接`);
      }
    );
  });

  joinRoomBtn.addEventListener('click', () => {
    saveProfile();
    const code = roomCodeInput.value.trim();
    if (!code) return showToast('请输入好友发给你的房间号');
    socket.emit(
      'join_room',
      { roomCode: code, playerId: state.playerId, name: state.nickname, avatar: state.avatar },
      (res) => {
        if (!res || !res.ok) return showToast(res?.error || '加入房间失败');
        enterGameView(res.roomCode);
        showToast(res.rejoined ? '已重连回原座位！' : `成功加入房间 ${res.roomCode}`);
      }
    );
  });

  $('copyInviteBtn').addEventListener('click', copyInviteLink);
  $('waitingCopyBtn').addEventListener('click', copyInviteLink);

  $('addBotBtn').addEventListener('click', () => {
    socket.emit('add_bot', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

  $('numDecksChips').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    socket.emit('set_num_decks', { numDecks: Number(btn.dataset.decks) });
  });

  $('maxRoundsChips').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    socket.emit('set_max_rounds', { maxRounds: Number(btn.dataset.rounds) });
  });

  $('resetMatchBtn').addEventListener('click', () => {
    socket.emit('reset_match', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

  $('copySummaryBtn').addEventListener('click', () => {
    const summary = state.room?.matchSummary;
    if (!summary) return;
    const medals = ['🥇', '🥈', '🥉'];
    const lines = [
      `🃏 干瞪眼 ${summary.totalRounds} 轮总战报（${summary.numDecks === 2 ? '两副牌' : '一副牌'} · 底分${summary.baseScore}）`,
      ...summary.rankings.map(
        (r) =>
          `${medals[r.rank - 1] || `${r.rank}.`} ${r.name}：${r.totalScore >= 0 ? '+' : ''}${r.totalScore} 分（赢${r.winsCount}轮${r.springCount ? `，被关门${r.springCount}次` : ''}）`
      ),
    ];
    const text = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast('✅ 战报已复制，快贴到微信群晒一晒！'),
        () => fallbackCopy(text)
      );
    } else {
      fallbackCopy(text);
    }
  });

  $('baseScoreChips').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    socket.emit('set_base_score', { baseScore: Number(btn.dataset.score) });
  });

  $('startGameBtn').addEventListener('click', () => {
    socket.emit('start_game', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

  $('nextRoundBtn').addEventListener('click', () => {
    socket.emit('start_game', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
    });
  });

  $('closeResultBtn').addEventListener('click', () => {
    resultModal.classList.add('hidden');
  });

  playBtn.addEventListener('click', () => {
    const ids = [...state.selectedCardIds];
    if (ids.length === 0) return showToast('请先点击选择要出的牌');
    socket.emit('play_cards', { cardIds: ids }, (res) => {
      if (!res || !res.ok) {
        showToast(res?.error || '出牌不合法');
      } else {
        state.selectedCardIds.clear();
      }
    });
  });

  passBtn.addEventListener('click', () => {
    socket.emit('pass_turn', {}, (res) => {
      if (res && !res.ok) showToast(res.error);
      else state.selectedCardIds.clear();
    });
  });

  clearBtn.addEventListener('click', () => {
    state.selectedCardIds.clear();
    myHand.querySelectorAll('.poker-card.selected').forEach((el) => el.classList.remove('selected'));
  });

  hintBtn.addEventListener('click', () => {
    const hints = state.room?.myPlayableHints || [];
    if (hints.length === 0) {
      showToast('干瞪眼啦！手里没有能管上的牌，点「要不起 / 过」吧');
      return;
    }
    const pick = hints[state.hintIndex % hints.length];
    state.hintIndex = (state.hintIndex + 1) % hints.length;

    state.selectedCardIds = new Set(pick.cardIds);
    myHand.querySelectorAll('.poker-card').forEach((el) => {
      el.classList.toggle('selected', state.selectedCardIds.has(el.dataset.id));
    });
    SoundFX.cardSelect();
    showToast(`💡 已帮你选中：${pick.label}`, 1600);
  });

  document.querySelectorAll('.hot-phrase[data-phrase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      socket.emit('send_chat', { phraseId: btn.dataset.phrase });
    });
  });

  $('openChatDrawerBtn').addEventListener('click', () => {
    chatDrawer.classList.remove('hidden');
  });
  $('closeChatDrawerBtn').addEventListener('click', () => {
    chatDrawer.classList.add('hidden');
  });

  function sendCustomChat() {
    const text = customChatInput.value.trim();
    if (!text) return;
    socket.emit('send_chat', { text });
    customChatInput.value = '';
    chatDrawer.classList.add('hidden');
  }
  $('sendCustomChatBtn').addEventListener('click', sendCustomChat);
  customChatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendCustomChat();
  });

  const voiceToggleBtn = $('voiceToggleBtn');
  voiceToggleBtn.addEventListener('click', () => {
    const next = !SoundFX.isEnabled();
    SoundFX.setEnabled(next);
    voiceToggleBtn.classList.toggle('active', next);
    voiceToggleBtn.textContent = next ? '🔊 语音开' : '🔇 静音';
  });

  const openRules = () => rulesModal.classList.remove('hidden');
  $('rulesBtn').addEventListener('click', openRules);
  $('lobbyRulesBtn').addEventListener('click', openRules);
  $('closeRulesBtn').addEventListener('click', () => rulesModal.classList.add('hidden'));

  [chatDrawer, rulesModal].forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  });

  $('leaveBtn').addEventListener('click', () => {
    socket.emit('leave_room');
    leaveToLobby();
  });

  // ==================== Socket 事件 ====================
  socket.on('quick_phrases', (list) => {
    state.quickPhrases = list || [];
    renderPhraseGrid();
  });

  socket.on('room_state', (room) => {
    renderRoom(room);
  });

  socket.on('chat_bubble', (payload) => {
    showSpeechBubble(payload);
  });

  socket.on('connect', () => {
    if (state.roomCode) {
      socket.emit('join_room', {
        roomCode: state.roomCode,
        playerId: state.playerId,
        name: state.nickname,
        avatar: state.avatar,
      });
    }
  });

  initLobby();
})();
