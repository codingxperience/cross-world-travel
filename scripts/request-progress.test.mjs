import assert from "node:assert/strict";
import test from "node:test";
import { progressFor } from "../src/mobile/requestProgress.ts";

const [startedAt, paidAt, bookingStartedAt, bookedAt] = [0, 1, 2, 3].map(
  minute => new Date(Date.UTC(2026, 11, 29, 1, minute)).toISOString(),
);
const direct = { startedAt, paidAt, bookingStartedAt, bookedAt, test: true, needsReview: false };
const trip = {
  service: "flight", created: bookedAt, statusHistory: [], quote: null,
  confirmation: { created: bookedAt }, bookingProgress: direct,
};

test("direct checkout tracks the four recorded events, even if the trip was created last", () => {
  const { steps, label, active } = progressFor(trip);
  assert.deepEqual(steps.map(step => step.at), [startedAt, paidAt, bookingStartedAt, bookedAt]);
  assert.deepEqual(steps.map(step => step.label[0]), [
    "Checkout started", "Test payment verified", "Airline booking started", "Test booking confirmed",
  ]);
  assert.equal(label[0], "Test booking confirmed");
  assert.equal(active, -1);
  const stay = progressFor({ ...trip, service: "hotel", bookingProgress: { ...direct, test: false } });
  assert.equal(stay.steps[2].label[0], "Hotel booking started");
  assert.equal(stay.label[0], "Booking confirmed");
});

test("a paid order in review is not a confirmed order and earlier updates omit later events", () => {
  const pending = progressFor({
    ...trip, confirmation: null, bookingProgress: { ...direct, bookedAt: null, needsReview: true },
  });
  assert.equal(pending.label[0], "Under review");
  assert.equal(pending.steps.at(-1).at, null);
  const snapshot = progressFor(trip, { id: 1, at: paidAt, stage: "reviewing" });
  assert.deepEqual(snapshot.steps.map(step => step.at), [startedAt, paidAt, null, null]);
});

test("missing historical data never implies a verified payment or a quote", () => {
  const legacy = progressFor({ ...trip, bookingProgress: { ...direct, paidAt: null, bookingStartedAt: null } });
  assert.deepEqual(legacy.steps.map(step => step.at), [startedAt, bookedAt]);
  const manual = progressFor({ ...trip, bookingProgress: null });
  assert.deepEqual(manual.steps.map(step => step.label[0]), ["Request received", "Booking confirmed"]);
});

test("travel desk orders keep their quote milestones", () => {
  const desk = progressFor({
    ...trip, created: startedAt, bookingProgress: null, quote: { issuedAt: paidAt, acceptedAt: bookingStartedAt },
  });
  assert.deepEqual(desk.steps.map(step => step.label[0]), [
    "Request received", "Quote issued", "Quote accepted", "Booking confirmed",
  ]);
});
