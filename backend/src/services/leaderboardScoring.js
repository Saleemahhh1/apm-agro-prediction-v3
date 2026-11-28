const DAY_MS = 24 * 60 * 60 * 1000;
const OUTCOMES = new Set(["YES", "NO"]);

function utcDay(timestamp) {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function normalizeOutcome(value) {
  const outcome = String(value || "").toUpperCase();
  return OUTCOMES.has(outcome) ? outcome : null;
}

/**
 * Builds leaderboard rows only from resolved, verified on-chain prediction records.
 * Each record represents a BetPlaced event joined to that market's resolution.
 * Stake size is deliberately not used as a ranking multiplier.
 */
export function buildLeaderboard({ bets = [], now = Date.now(), profiles = [] } = {}) {
  const users = new Map();
  const seenEvents = new Set();
  const markets = new Map();

  for (const bet of bets) {
    const wallet = String(bet.wallet || "").toLowerCase();
    const market = String(bet.market || "").toLowerCase();
    const choice = normalizeOutcome(bet.choice);
    const amount = Number(bet.amount);
    const resolvedAt = Number(bet.resolvedAt);
    const winningChoice = normalizeOutcome(bet.winningChoice);
    if (!/^0x[a-f0-9]{40}$/.test(wallet) || !/^0x[a-f0-9]{40}$/.test(market)) continue;
    if (!choice || !winningChoice || bet.refundMode === true) continue;
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(resolvedAt) || resolvedAt <= 0) continue;

    const eventId = bet.eventId ? String(bet.eventId) : null;
    if (eventId && seenEvents.has(eventId)) continue;
    if (eventId) seenEvents.add(eventId);

    const key = wallet + ":" + market;
    if (!markets.has(key)) markets.set(key, { wallet, market, resolvedAt, winningChoice, yes: 0, no: 0 });
    const entry = markets.get(key);
    entry[choice.toLowerCase()] += amount;
    // Conflicting resolution data for a market invalidates the record.
    if (entry.winningChoice !== winningChoice || entry.resolvedAt !== resolvedAt) entry.invalid = true;
  }

  const profileMap = new Map(profiles.map(profile => [String(profile.walletAddress || "").toLowerCase(), profile]));
  for (const entry of markets.values()) {
    if (entry.invalid || (entry.yes > 0 && entry.no > 0)) continue;
    const choice = entry.yes > 0 ? "YES" : "NO";
    const correct = choice === entry.winningChoice;
    const record = users.get(entry.wallet) || {
      walletAddress: entry.wallet,
      displayName: profileMap.get(entry.wallet)?.fullName || entry.wallet.slice(0, 6) + "…" + entry.wallet.slice(-4),
      correct: 0,
      incorrect: 0,
      points: 0,
      resolvedPredictions: 0,
      streakDays: new Set(),
      resolutionDays: new Set(),
      pointsByDay: {},
      correctByDay: {},
      incorrectByDay: {},
      lastResolvedAt: 0
    };
    record.resolvedPredictions += 1;
    const day = utcDay(entry.resolvedAt);
    record.resolutionDays.add(day);
    record.lastResolvedAt = Math.max(record.lastResolvedAt, entry.resolvedAt);
    if (correct) {
      record.correct += 1;
      record.points += 10;
      record.pointsByDay[day] = (record.pointsByDay[day] || 0) + 10;
      record.correctByDay[day] = (record.correctByDay[day] || 0) + 1;
      record.streakDays.add(day);
    } else {
      record.incorrect += 1;
      record.incorrectByDay[day] = (record.incorrectByDay[day] || 0) + 1;
    }
    users.set(entry.wallet, record);
  }

  const allRows = [...users.values()].map(record => {
    const accuracy = record.resolvedPredictions
      ? Math.round((record.correct / record.resolvedPredictions) * 1000) / 10
      : 0;
    const sortedDays = [...record.streakDays].sort();
    let longestStreak = 0;
    let currentStreak = 0;
    let previousDay = null;
    for (const day of sortedDays) {
      const time = Date.parse(day + "T00:00:00.000Z");
      currentStreak = previousDay !== null && time - previousDay === DAY_MS ? currentStreak + 1 : 1;
      longestStreak = Math.max(longestStreak, currentStreak);
      previousDay = time;
    }
    const badges = [];
    if (record.resolvedPredictions >= 1) badges.push("First Prediction");
    if (record.correct >= 5) badges.push("5 Correct Predictions");
    if (longestStreak >= 7) badges.push("7-Day Streak");
    return {
      walletAddress: record.walletAddress,
      displayName: record.displayName,
      points: record.points,
      correct: record.correct,
      incorrect: record.incorrect,
      resolvedPredictions: record.resolvedPredictions,
      accuracy,
      badges,
      lastResolvedAt: record.lastResolvedAt,
      resolutionDays: [...record.resolutionDays]
    };
  }).sort((a, b) => b.points - a.points || b.accuracy - a.accuracy || b.correct - a.correct || a.walletAddress.localeCompare(b.walletAddress));

  // Preserve a compact 30-day all-time rank history for each member profile.
  const historyStart = Date.parse(utcDay(now) + "T00:00:00.000Z") - 29 * DAY_MS;
  const historyDates = [...new Set([...users.values()].flatMap(record => [...record.resolutionDays]))]
    .filter(day => Date.parse(day + "T00:00:00.000Z") >= historyStart && Date.parse(day + "T00:00:00.000Z") <= now)
    .sort();
  const historyTotals = new Map([...users.values()].map(record => {
    const recentPoints = historyDates.reduce((sum, day) => sum + (record.pointsByDay[day] || 0), 0);
    const recentCorrect = historyDates.reduce((sum, day) => sum + (record.correctByDay[day] || 0), 0);
    const recentIncorrect = historyDates.reduce((sum, day) => sum + (record.incorrectByDay[day] || 0), 0);
    return [record.walletAddress, {
      points: record.points - recentPoints,
      correct: record.correct - recentCorrect,
      incorrect: record.incorrect - recentIncorrect
    }];
  }));
  const rankingHistory = new Map([...users.keys()].map(wallet => [wallet, []]));
  for (const day of historyDates) {
    for (const record of users.values()) {
      const totals = historyTotals.get(record.walletAddress);
      totals.points += record.pointsByDay[day] || 0;
      totals.correct += record.correctByDay[day] || 0;
      totals.incorrect += record.incorrectByDay[day] || 0;
    }
    const ranked = [...users.keys()].map(wallet => {
      const totals = historyTotals.get(wallet);
      const accuracy = totals.correct + totals.incorrect
        ? totals.correct / (totals.correct + totals.incorrect)
        : 0;
      return { wallet, points: totals.points, accuracy, correct: totals.correct };
    }).sort((a, b) => b.points - a.points || b.accuracy - a.accuracy || b.correct - a.correct || a.wallet.localeCompare(b.wallet));
    ranked.forEach((row, index) => rankingHistory.get(row.wallet).push({
      date: day, rank: index + 1, points: row.points
    }));
  }
  const profilesWithHistory = allRows.map(row => ({
    ...row,
    rankingHistory: rankingHistory.get(row.walletAddress) || []
  }));

  const startToday = Date.parse(utcDay(now) + "T00:00:00.000Z");
  const sevenDaysAgo = startToday - 6 * DAY_MS;
  const daily = new Map();
  const weekly = new Map();
  for (const entry of markets.values()) {
    if (entry.invalid || (entry.yes > 0 && entry.no > 0)) continue;
    const choice = entry.yes > 0 ? "YES" : "NO";
    const correct = choice === entry.winningChoice;
    if (entry.resolvedAt < sevenDaysAgo || entry.resolvedAt > now) continue;
    const wallet = entry.wallet;
    const weeklyRow = weekly.get(wallet) || { correct: 0, incorrect: 0, points: 0 };
    weeklyRow[correct ? "correct" : "incorrect"] += 1;
    if (correct) weeklyRow.points += 10;
    weekly.set(wallet, weeklyRow);

    if (entry.resolvedAt >= startToday) {
      const dailyRow = daily.get(wallet) || { correct: 0, incorrect: 0, points: 0 };
      dailyRow[correct ? "correct" : "incorrect"] += 1;
      if (correct) dailyRow.points += 10;
      daily.set(wallet, dailyRow);
    }
  }

  const makePeriod = map => [...map.entries()].map(([wallet, stats]) => ({
    walletAddress: wallet,
    displayName: profileMap.get(wallet)?.fullName || wallet.slice(0, 6) + "…" + wallet.slice(-4),
    ...stats,
    accuracy: (stats.correct + stats.incorrect) ? Math.round(stats.correct / (stats.correct + stats.incorrect) * 1000) / 10 : 0
  })).sort((a, b) => b.points - a.points || b.accuracy - a.accuracy || b.correct - a.correct || a.walletAddress.localeCompare(b.walletAddress))
    .map((row, index) => ({ ...row, rank: index + 1, tier: index < 3 ? "Gold" : index < 10 ? "Silver" : index < 25 ? "Bronze" : "Participant" }));

  return {
    daily: makePeriod(daily),
    sevenDays: makePeriod(weekly),
    profiles: profilesWithHistory.map((row, index) => ({ ...row, rank: index + 1 })),
    generatedAt: new Date(now).toISOString(),
    scoring: { pointsPerCorrectPrediction: 10, stakeWeighted: false, hedgedMarketsExcluded: true }
  };
}
