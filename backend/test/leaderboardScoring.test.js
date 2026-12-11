import test from "node:test";
import assert from "node:assert/strict";
import { buildLeaderboard } from "../src/services/leaderboardScoring.js";

const A = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const B = "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const M1 = "0x1111111111111111111111111111111111111111";
const M2 = "0x2222222222222222222222222222222222222222";
const NOW = Date.parse("2026-11-28T12:00:00.000Z");

function bet(wallet, market, choice, amount, resolvedAt, winningChoice = "YES", eventId) {
  return { wallet, market, choice, amount, resolvedAt, winningChoice, eventId };
}

test("scores verified correct predictions equally regardless of stake size", () => {
  const result = buildLeaderboard({
    now: NOW,
    bets: [
      bet(A, M1, "YES", 1, NOW - 1000, "YES", "tx-a:0"),
      bet(B, M2, "YES", 1000000, NOW - 1000, "YES", "tx-b:0")
    ]
  });
  assert.equal(result.daily.length, 2);
  assert.equal(result.daily[0].points, 10);
  assert.equal(result.daily[1].points, 10);
  assert.equal(result.scoring.stakeWeighted, false);
  assert.equal(result.daily[0].tier, "Gold");
});

test("excludes markets where the same wallet stakes on both outcomes", () => {
  const result = buildLeaderboard({
    now: NOW,
    bets: [
      bet(A, M1, "YES", 5, NOW - 1000, "YES", "tx-a:0"),
      bet(A, M1, "NO", 5, NOW - 900, "YES", "tx-a:1")
    ]
  });
  assert.equal(result.daily.length, 0);
  assert.equal(result.profiles.length, 0);
});

test("deduplicates repeated event ids and excludes refunded markets", () => {
  const result = buildLeaderboard({
    now: NOW,
    bets: [
      bet(A, M1, "YES", 5, NOW - 1000, "YES", "same-event"),
      bet(A, M1, "YES", 5, NOW - 1000, "YES", "same-event"),
      { ...bet(B, M2, "YES", 5, NOW - 1000, "YES", "refund-event"), refundMode: true }
    ]
  });
  assert.equal(result.daily.length, 1);
  assert.equal(result.daily[0].correct, 1);
});

test("separates today from the rolling seven-day window and awards correctness badges", () => {
  const bets = [];
  for (let day = 0; day < 7; day += 1) {
    const resolvedAt = Date.parse("2026-11-22T12:00:00.000Z") + day * 24 * 60 * 60 * 1000;
    bets.push(bet(A, "0x" + (day + 10).toString(16).padStart(40, "0"), "YES", 2, resolvedAt, "YES", "day-" + day));
  }
  const result = buildLeaderboard({ now: NOW, bets });
  assert.equal(result.daily[0].correct, 1);
  assert.equal(result.sevenDays[0].correct, 7);
  assert.ok(result.profiles[0].badges.includes("7-Day Streak"));
  assert.ok(result.profiles[0].badges.includes("5 Correct Predictions"));
});

test("uses a linked public profile name without exposing email or other profile fields", () => {
  const result = buildLeaderboard({
    now: NOW,
    bets: [bet(A, M1, "NO", 3, NOW - 1000, "YES", "profile-test")],
    profiles: [{ walletAddress: A, fullName: "Agro Member", email: "private@example.com" }]
  });
  assert.equal(result.daily[0].displayName, "Agro Member");
  assert.equal("email" in result.daily[0], false);
  assert.equal(result.daily[0].incorrect, 1);
});

test("records member ranking history for resolved prediction days", () => {
  const previousDay = Date.parse("2026-11-27T10:00:00.000Z");
  const result = buildLeaderboard({
    now: NOW,
    bets: [
      bet(A, M1, "YES", 1, previousDay, "YES", "history-a"),
      bet(A, M2, "YES", 1, NOW - 1000, "YES", "history-b"),
      bet(B, "0x3333333333333333333333333333333333333333", "NO", 1, NOW - 1000, "NO", "history-c")
    ]
  });
  const member = result.profiles.find(row => row.walletAddress === A);
  assert.equal(member.rankingHistory.length, 2);
  assert.equal(member.rankingHistory.at(-1).rank, 1);
  assert.equal(member.rankingHistory.at(-1).points, 20);
});


test("multiple V2 positions on the same outcome count as one market prediction", () => {
  const result = buildLeaderboard({
    now: NOW,
    bets: [
      bet(A, M1, "YES", 100, NOW - 1000, "YES", "position-1"),
      bet(A, M1, "YES", 250, NOW - 1000, "YES", "position-2")
    ]
  });
  assert.equal(result.daily.length, 1);
  assert.equal(result.daily[0].correct, 1);
  assert.equal(result.daily[0].points, 10);
});
