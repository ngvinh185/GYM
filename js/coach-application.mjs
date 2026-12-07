// Đơn xin làm HLV kèm CV PDF (docs/coach-cv/SPEC.md): kiểm tra form/file, gọi Storage + RPC
// với client Supabase truyền vào, và mô tả trạng thái đơn để vẽ. Quyền hạn nằm ở DB.

const BUCKET = "coach-cvs";
const MAX_CV_BYTES = 5 * 1024 * 1024;
const COLUMNS = "id, status, cv_path, specialization, years_of_experience, certification, reject_reason, created_at";

export function validateCv(file) {
  if (!file) return "Hãy chọn file CV (PDF).";
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name ?? "")) return "CV phải là file PDF.";
  if (file.size > MAX_CV_BYTES) return "CV tối đa 5 MB.";
  return null;
}

export const cvPath = (userId, applicationId) => `${userId}/${applicationId}.pdf`;

export function applicationView(app) {
  if (!app) return { kind: "none", label: "Chưa nộp đơn", canApply: true, needsCv: false };
  if (app.status === "approved") {
    return {
      kind: "approved",
      label: "Đã duyệt",
      canApply: false,
      needsCv: false,
      message: "Bạn đã là huấn luyện viên. Hãy đăng xuất rồi đăng nhập lại để vào trang HLV.",
    };
  }
  if (app.status === "rejected") {
    return { kind: "rejected", label: "Bị từ chối", canApply: true, needsCv: false, reason: app.reject_reason ?? "" };
  }
  if (!app.cv_path) {
    return {
      kind: "pending",
      label: "Đang chờ duyệt",
      canApply: false,
      needsCv: true,
      message: "Đơn chưa có CV. Hãy tải CV lên để admin xét duyệt.",
    };
  }
  return { kind: "pending", label: "Đang chờ duyệt", canApply: false, needsCv: false };
}

function check(message) {
  if (message) throw new Error(message);
}

export async function uploadCv(client, userId, applicationId, file) {
  check(validateCv(file));
  const path = cvPath(userId, applicationId);
  const { error: uploadError } = await client.storage.from(BUCKET).upload(path, file, { contentType: "application/pdf" });
  // File đã nằm đúng chỗ từ lần trước (lần đó chỉ lỗi ở bước gắn CV): gắn tiếp, không tải lại
  const alreadyStored = String(uploadError?.statusCode) === "409" || /already exists/i.test(uploadError?.message ?? "");
  if (uploadError && !alreadyStored) throw new Error(`Đã tạo đơn nhưng chưa tải được CV (${uploadError.message}). Hãy tải lại CV.`);
  const { error } = await client.rpc("attach_coach_cv", { p_id: applicationId, p_path: path });
  if (error) throw new Error(`${error.message}. Hãy tải lại CV.`);
}

// Lỗi theo từng ô ({ specialization?, yearsOfExperience?, cv? }); {} nghĩa là hợp lệ.
export function validateApplication(form, file) {
  const errors = {};
  if (!(form.specialization ?? "").trim()) errors.specialization = "Hãy nhập chuyên môn.";
  if (!/^\d+$/.test(String(form.yearsOfExperience ?? "").trim())) {
    errors.yearsOfExperience = "Số năm kinh nghiệm phải là số nguyên từ 0 trở lên.";
  }
  const cv = validateCv(file);
  if (cv) errors.cv = cv;
  return errors;
}

export async function submitApplication(client, userId, form, file) {
  check(Object.values(validateApplication(form, file))[0]);
  const specialization = form.specialization.trim();
  const years = String(form.yearsOfExperience).trim();

  const { data, error } = await client
    .from("coach_applications")
    .insert({
      user_id: userId,
      specialization,
      years_of_experience: Number(years),
      certification: (form.certification ?? "").trim() || null,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.code === "23505" ? "Bạn đã có đơn đang chờ duyệt." : error.message);

  await uploadCv(client, userId, data.id, file);
  return data.id;
}

export async function latestApplication(client, userId) {
  const { data, error } = await client
    .from("coach_applications")
    .select(COLUMNS)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

// Admin: duyệt / từ chối qua hàm DB (DB kiểm quyền admin, trạng thái chờ và lý do).
export async function approveApplication(client, id) {
  const { error } = await client.rpc("approve_coach_application", { p_id: id });
  if (error) throw new Error(error.message);
}

export async function rejectApplication(client, id, reason) {
  const { error } = await client.rpc("reject_coach_application", { p_id: id, p_reason: reason });
  if (error) throw new Error(error.message);
}

// Link ký tạm 10 phút để admin mở CV trong bucket riêng tư; null khi đơn chưa có CV.
export async function cvLink(client, path) {
  if (!path) return null;
  const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, 600);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}
