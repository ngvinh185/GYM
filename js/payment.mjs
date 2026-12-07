// Thanh toán khóa học: vẽ được gì cho một đơn, và gọi 2 RPC của DB (docs/payment/SPEC.md).
// Mọi quy tắc tiền nong (mã đơn, số tiền, ai được xác nhận) nằm ở DB; module này không tự quyết.

const money = (n) => `${Math.round(Number(n)).toLocaleString("vi-VN")}đ`;
const filled = (s) => typeof s === "string" && s.trim() !== "";

export function paymentView(bank, { ref, total, method }) {
  if (method === "cash") return { kind: "cash", ref, amountText: money(total) };
  if (!filled(bank?.bankId) || !filled(bank?.accountNo)) return { kind: "unconfigured" };
  const content = `GYMHEART ${ref}`;
  const query = [
    `amount=${Math.round(Number(total))}`,
    `addInfo=${encodeURIComponent(content)}`,
    `accountName=${encodeURIComponent(bank.accountName ?? "")}`,
  ].join("&");
  return {
    kind: "transfer",
    ref,
    qrUrl: `https://img.vietqr.io/image/${encodeURIComponent(bank.bankId.trim())}-${encodeURIComponent(bank.accountNo.trim())}-compact2.svg?${query}`,
    content,
    amountText: money(total),
    bankName: bank.bankName ?? "",
    accountNo: bank.accountNo.trim(),
    accountName: bank.accountName ?? "",
  };
}

async function rpc(client, name, args) {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

export const createPayment = (client, courseIds, method) =>
  rpc(client, "create_payment", { p_course_ids: courseIds, p_method: method });

export const confirmPayment = (client, ref) => rpc(client, "confirm_payment", { p_ref: ref });
