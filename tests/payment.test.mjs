import { test } from "node:test";
import assert from "node:assert/strict";
import { paymentView, createPayment, confirmPayment } from "../js/payment.mjs";

const bank = { bankId: "970422", accountNo: "0123456789", accountName: "NGUYEN VAN A", bankName: "MB Bank" };

test("a transfer shows a VietQR image with the amount and the order code as the transfer content", () => {
  const view = paymentView(bank, { ref: "GH7K2Q9XAB", total: 450000, method: "transfer" });
  assert.deepEqual(view, {
    kind: "transfer",
    ref: "GH7K2Q9XAB",
    qrUrl:
      "https://img.vietqr.io/image/970422-0123456789-compact2.svg?amount=450000&addInfo=GYMHEART%20GH7K2Q9XAB&accountName=NGUYEN%20VAN%20A",
    content: "GYMHEART GH7K2Q9XAB",
    amountText: "450.000đ",
    bankName: "MB Bank",
    accountNo: "0123456789",
    accountName: "NGUYEN VAN A",
  });
});

test("an amount the DB sends as a decimal string is rounded to whole dong", () => {
  const view = paymentView(bank, { ref: "GHAAAAAAAA", total: "1200000.00", method: "transfer" });
  assert.match(view.qrUrl, /amount=1200000&/);
  assert.equal(view.amountText, "1.200.000đ");
});

test("a transfer is refused while the gym has not filled in its bank account", () => {
  for (const missing of [null, {}, { ...bank, accountNo: "" }, { ...bank, bankId: " " }]) {
    assert.deepEqual(paymentView(missing, { ref: "GHAAAAAAAA", total: 1, method: "transfer" }), { kind: "unconfigured" });
  }
});

test("cash at the counter needs no bank account and shows the order code", () => {
  assert.deepEqual(paymentView(null, { ref: "GHBBBBBBBB", total: 300000, method: "cash" }), {
    kind: "cash",
    ref: "GHBBBBBBBB",
    amountText: "300.000đ",
  });
});

function fakeRpc(result) {
  const calls = [];
  return {
    calls,
    rpc(name, args) {
      calls.push([name, args]);
      return Promise.resolve(result);
    },
  };
}

test("createPayment asks the DB for an order and returns it", async () => {
  const client = fakeRpc({ data: { ref: "GHCCCCCCCC", total: 450000, method: "cash" }, error: null });
  assert.deepEqual(await createPayment(client, ["c1", "c2"], "cash"), { ref: "GHCCCCCCCC", total: 450000, method: "cash" });
  assert.deepEqual(client.calls, [["create_payment", { p_course_ids: ["c1", "c2"], p_method: "cash" }]]);
});

test("a DB refusal surfaces as an error carrying the DB's Vietnamese message", async () => {
  const client = fakeRpc({ data: null, error: { code: "GH001", message: "Bạn đã đăng ký khóa: Yoga" } });
  await assert.rejects(createPayment(client, ["c1"], "transfer"), { message: "Bạn đã đăng ký khóa: Yoga" });
});

test("confirmPayment asks the DB to confirm one order code", async () => {
  const client = fakeRpc({ data: { ref: "GHDDDDDDDD", confirmed: 2 }, error: null });
  assert.deepEqual(await confirmPayment(client, "GHDDDDDDDD"), { ref: "GHDDDDDDDD", confirmed: 2 });
  assert.deepEqual(client.calls, [["confirm_payment", { p_ref: "GHDDDDDDDD" }]]);
});
