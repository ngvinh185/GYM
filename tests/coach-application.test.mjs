import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateCv,
  validateApplication,
  cvPath,
  applicationView,
  submitApplication,
  uploadCv,
  latestApplication,
  approveApplication,
  rejectApplication,
  cvLink,
} from "../js/coach-application.mjs";

const MB = 1024 * 1024;
const pdf = (size = 1 * MB, extra = {}) => ({ name: "cv.pdf", type: "application/pdf", size, ...extra });

test("a PDF up to 5 MB is accepted", () => {
  assert.equal(validateCv(pdf()), null);
  assert.equal(validateCv(pdf(5 * MB)), null);
});

test("a .pdf file the browser gave no type is accepted", () => {
  assert.equal(validateCv(pdf(MB, { type: "" })), null);
  assert.equal(validateCv(pdf(MB, { name: "CV.PDF", type: "" })), null);
});

test("a missing, non-PDF or too large file is refused in Vietnamese", () => {
  assert.equal(validateCv(null), "Hãy chọn file CV (PDF).");
  assert.equal(validateCv({ name: "cv.docx", type: "application/msword", size: MB }), "CV phải là file PDF.");
  assert.equal(validateCv(pdf(5 * MB + 1)), "CV tối đa 5 MB.");
});

test("the CV lives in the member's own folder, named after the application", () => {
  assert.equal(cvPath("u1", "a1"), "u1/a1.pdf");
});

test("no application yet: the member can apply", () => {
  assert.deepEqual(applicationView(null), { kind: "none", label: "Chưa nộp đơn", canApply: true, needsCv: false });
});

test("a pending application with its CV waits for the admin", () => {
  assert.deepEqual(applicationView({ status: "pending", cv_path: "u1/a1.pdf" }), {
    kind: "pending",
    label: "Đang chờ duyệt",
    canApply: false,
    needsCv: false,
  });
});

test("a pending application without a CV asks for the CV again", () => {
  assert.deepEqual(applicationView({ status: "pending", cv_path: null }), {
    kind: "pending",
    label: "Đang chờ duyệt",
    canApply: false,
    needsCv: true,
    message: "Đơn chưa có CV. Hãy tải CV lên để admin xét duyệt.",
  });
});

test("an approved application tells the member to sign in again", () => {
  assert.deepEqual(applicationView({ status: "approved", cv_path: "u1/a1.pdf" }), {
    kind: "approved",
    label: "Đã duyệt",
    canApply: false,
    needsCv: false,
    message: "Bạn đã là huấn luyện viên. Hãy đăng xuất rồi đăng nhập lại để vào trang HLV.",
  });
});

test("a rejected application shows the reason and lets the member apply again", () => {
  assert.deepEqual(applicationView({ status: "rejected", cv_path: "u1/a1.pdf", reject_reason: "Thiếu chứng chỉ" }), {
    kind: "rejected",
    label: "Bị từ chối",
    canApply: true,
    needsCv: false,
    reason: "Thiếu chứng chỉ",
  });
});

function fakeClient({ insert = { data: { id: "a1" }, error: null }, upload = { data: {}, error: null }, rpc = { data: null, error: null }, select, signed } = {}) {
  const calls = [];
  const query = (table) => {
    const q = {
      insert(row) {
        calls.push(["insert", table, row]);
        return q;
      },
      select(cols) {
        calls.push(["select", table, cols]);
        return q;
      },
      eq(col, val) {
        calls.push(["eq", col, val]);
        return q;
      },
      order(col, opts) {
        calls.push(["order", col, opts]);
        return q;
      },
      limit(n) {
        calls.push(["limit", n]);
        return q;
      },
      single: () => Promise.resolve(insert),
      maybeSingle: () => Promise.resolve(select),
    };
    return q;
  };
  return {
    calls,
    from: query,
    storage: {
      from: (bucket) => ({
        upload(path, file, opts) {
          calls.push(["upload", bucket, path, file, opts]);
          return Promise.resolve(upload);
        },
        createSignedUrl(path, seconds) {
          calls.push(["sign", bucket, path, seconds]);
          return Promise.resolve(signed);
        },
      }),
    },
    rpc(name, args) {
      calls.push(["rpc", name, args]);
      return Promise.resolve(rpc);
    },
  };
}

const form = { specialization: " Yoga ", yearsOfExperience: "3", certification: " ACE " };

test("submitting creates the application, uploads the CV to its path, then attaches it", async () => {
  const client = fakeClient();
  const file = pdf();
  assert.equal(await submitApplication(client, "u1", form, file), "a1");
  assert.deepEqual(client.calls, [
    ["insert", "coach_applications", { user_id: "u1", specialization: "Yoga", years_of_experience: 3, certification: "ACE" }],
    ["select", "coach_applications", "id"],
    ["upload", "coach-cvs", "u1/a1.pdf", file, { contentType: "application/pdf" }],
    ["rpc", "attach_coach_cv", { p_id: "a1", p_path: "u1/a1.pdf" }],
  ]);
});

test("an empty certification is stored as null", async () => {
  const client = fakeClient();
  await submitApplication(client, "u1", { ...form, certification: "  " }, pdf());
  assert.equal(client.calls[0][2].certification, null);
});

test("an invalid form or file is refused before anything is sent", async () => {
  for (const [f, file, message] of [
    [{ ...form, specialization: " " }, pdf(), "Hãy nhập chuyên môn."],
    [{ ...form, yearsOfExperience: "" }, pdf(), "Số năm kinh nghiệm phải là số nguyên từ 0 trở lên."],
    [{ ...form, yearsOfExperience: "-1" }, pdf(), "Số năm kinh nghiệm phải là số nguyên từ 0 trở lên."],
    [{ ...form, yearsOfExperience: "1.5" }, pdf(), "Số năm kinh nghiệm phải là số nguyên từ 0 trở lên."],
    [form, pdf(6 * MB), "CV tối đa 5 MB."],
  ]) {
    const client = fakeClient();
    await assert.rejects(submitApplication(client, "u1", f, file), { message });
    assert.deepEqual(client.calls, []);
  }
});

test("form errors are reported per field so the page can show them next to each input", () => {
  assert.deepEqual(validateApplication(form, pdf()), {});
  assert.deepEqual(validateApplication({ specialization: "", yearsOfExperience: "x" }, null), {
    specialization: "Hãy nhập chuyên môn.",
    yearsOfExperience: "Số năm kinh nghiệm phải là số nguyên từ 0 trở lên.",
    cv: "Hãy chọn file CV (PDF).",
  });
});

test("a second pending application is refused with a Vietnamese message", async () => {
  const client = fakeClient({ insert: { data: null, error: { code: "23505", message: "duplicate key value" } } });
  await assert.rejects(submitApplication(client, "u1", form, pdf()), { message: "Bạn đã có đơn đang chờ duyệt." });
  assert.equal(client.calls.some(([kind]) => kind === "upload"), false);
});

test("when the upload fails the application stays and the member is told to upload again", async () => {
  const client = fakeClient({ upload: { data: null, error: { message: "Network error" } } });
  await assert.rejects(submitApplication(client, "u1", form, pdf()), (err) => {
    assert.match(err.message, /Đã tạo đơn nhưng chưa tải được CV.*tải lại CV/);
    assert.match(err.message, /Network error/);
    return true;
  });
  assert.equal(client.calls.some(([kind]) => kind === "rpc"), false);
});

test("when attaching fails the DB's message is surfaced with the re-upload hint", async () => {
  const client = fakeClient({ rpc: { data: null, error: { code: "GH103", message: "Chưa tải CV lên, hãy tải lại file" } } });
  await assert.rejects(submitApplication(client, "u1", form, pdf()), /Chưa tải CV lên, hãy tải lại file/);
});

test("re-uploading a CV for a pending application uploads and attaches it", async () => {
  const client = fakeClient();
  const file = pdf();
  await uploadCv(client, "u1", "a9", file);
  assert.deepEqual(client.calls, [
    ["upload", "coach-cvs", "u1/a9.pdf", file, { contentType: "application/pdf" }],
    ["rpc", "attach_coach_cv", { p_id: "a9", p_path: "u1/a9.pdf" }],
  ]);
  await assert.rejects(uploadCv(fakeClient(), "u1", "a9", { name: "x.png", type: "image/png", size: 1 }), {
    message: "CV phải là file PDF.",
  });
});

test("re-uploading after an earlier upload landed but attaching failed still attaches the stored file", async () => {
  const client = fakeClient({
    upload: { data: null, error: { statusCode: "409", error: "Duplicate", message: "The resource already exists" } },
  });
  await uploadCv(client, "u1", "a9", pdf());
  assert.deepEqual(client.calls.at(-1), ["rpc", "attach_coach_cv", { p_id: "a9", p_path: "u1/a9.pdf" }]);
});

test("the latest application of the member is loaded", async () => {
  const row = { id: "a2", status: "pending", cv_path: null };
  const client = fakeClient({ select: { data: row, error: null } });
  assert.deepEqual(await latestApplication(client, "u1"), row);
  assert.deepEqual(client.calls, [
    ["select", "coach_applications", "id, status, cv_path, specialization, years_of_experience, certification, reject_reason, created_at"],
    ["eq", "user_id", "u1"],
    ["order", "created_at", { ascending: false }],
    ["limit", 1],
  ]);
  await assert.rejects(latestApplication(fakeClient({ select: { data: null, error: { message: "boom" } } }), "u1"), /boom/);
});

test("the admin approves an application through the DB function", async () => {
  const client = fakeClient();
  await approveApplication(client, "a1");
  assert.deepEqual(client.calls, [["rpc", "approve_coach_application", { p_id: "a1" }]]);
  const failing = fakeClient({ rpc: { data: null, error: { code: "GH101", message: "Đơn đăng ký HLV không còn ở trạng thái chờ duyệt" } } });
  await assert.rejects(approveApplication(failing, "a1"), { message: "Đơn đăng ký HLV không còn ở trạng thái chờ duyệt" });
});

test("the admin rejects an application with a reason through the DB function", async () => {
  const client = fakeClient();
  await rejectApplication(client, "a1", "Thiếu chứng chỉ");
  assert.deepEqual(client.calls, [["rpc", "reject_coach_application", { p_id: "a1", p_reason: "Thiếu chứng chỉ" }]]);
  const failing = fakeClient({ rpc: { data: null, error: { code: "22023", message: "Hãy nhập lý do từ chối" } } });
  await assert.rejects(rejectApplication(failing, "a1", " "), { message: "Hãy nhập lý do từ chối" });
});

test("a CV opens through a signed link valid for 10 minutes", async () => {
  const client = fakeClient({ signed: { data: { signedUrl: "https://x/signed" }, error: null } });
  assert.equal(await cvLink(client, "u1/a1.pdf"), "https://x/signed");
  assert.deepEqual(client.calls, [["sign", "coach-cvs", "u1/a1.pdf", 600]]);
});

test("an application without a CV has no link, and a signing error is reported", async () => {
  const client = fakeClient();
  assert.equal(await cvLink(client, null), null);
  assert.deepEqual(client.calls, []);
  await assert.rejects(cvLink(fakeClient({ signed: { data: null, error: { message: "Object not found" } } }), "u1/a1.pdf"), {
    message: "Object not found",
  });
});
