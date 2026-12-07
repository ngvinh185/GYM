// =====================================================
// AUTHENTICATION HANDLERS
// =====================================================

const SESSION_DURATION_MS = 12 * 60 * 60 * 1000;
const DASHBOARD_VERSION = "20260408e";
const API_URL =
  window.GYMHEART_API_BASE ||
  (["localhost", "127.0.0.1", ""].includes(location.hostname)
    ? "http://localhost:8001"
    : "https://gymheart-api.onrender.com");

// Get supabase client
const supabaseClient = window.supabaseClient;

// Check if Supabase is initialized
if (!supabaseClient) {
  console.error("Supabase client not initialized!");
  alert(
    "Lỗi: Không thể kết nối đến server. Vui lòng kiểm tra kết nối internet và thử lại.",
  );
}

// Show alert message
function showAlert(message, type = "error") {
  const alertDiv = document.getElementById("alert-message");
  if (!alertDiv) return;

  alertDiv.classList.remove(
    "hidden",
    "bg-red-100",
    "bg-green-100",
    "bg-blue-100",
    "text-red-700",
    "text-green-700",
    "text-blue-700",
  );

  if (type === "success") {
    alertDiv.classList.add("bg-green-100", "text-green-700");
  } else if (type === "info") {
    alertDiv.classList.add("bg-blue-100", "text-blue-700");
  } else {
    alertDiv.classList.add("bg-red-100", "text-red-700");
  }

  const iconName =
    type === "success" ? "check_circle" : type === "info" ? "info" : "error";

  alertDiv.textContent = "";
  const wrapper = document.createElement("div");
  wrapper.className = "flex items-center gap-2";

  const icon = document.createElement("span");
  icon.className = "material-symbols-outlined";
  icon.textContent = iconName;

  const text = document.createElement("span");
  text.textContent = message;

  wrapper.appendChild(icon);
  wrapper.appendChild(text);
  alertDiv.appendChild(wrapper);
  alertDiv.classList.remove("hidden");

  // Auto hide after 5 seconds
  setTimeout(() => {
    alertDiv.classList.add("hidden");
  }, 5000);
}

// =====================================================
// SESSION: mật khẩu chỉ đi tới backend, backend trả JWT dùng chung cho API và Supabase
// =====================================================
async function postAuth(path, body) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error("Backend auth error:", err);
    throw new Error(
      "Không kết nối được máy chủ đăng nhập. Vui lòng thử lại sau.",
    );
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // 422 của FastAPI trả detail dạng mảng, không đưa thẳng cho người dùng
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "Thông tin không hợp lệ, vui lòng kiểm tra lại.",
    );
  }
  return data;
}

function startSession(authData) {
  const user = authData.user;
  localStorage.setItem("gymheart_user", JSON.stringify(user));
  localStorage.setItem(
    "gymheart_token",
    JSON.stringify({
      token: authData.token, // JWT, bắt đầu bằng eyJ
      issuedAt: authData.issued_at,
      expiresAt: authData.expires_at,
      userId: user.id,
    }),
  );
  return user;
}

function goToDashboard(role) {
  switch (role) {
    case "admin":
      window.location.href = `admin-dashboard.html?v=${DASHBOARD_VERSION}`;
      break;
    case "coach":
      window.location.href = "coach-dashboard.html";
      break;
    case "user":
      window.location.href = "user-dashboard.html";
      break;
    default:
      window.location.href = "index.html";
  }
}

// =====================================================
// LOGIN HANDLER
// =====================================================
document.getElementById("login-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();

  const email = document
    .getElementById("login-email")
    .value.trim()
    .toLowerCase();
  const password = document.getElementById("login-password").value;
  const btnText = document.getElementById("login-btn-text");

  btnText.textContent = "Đang đăng nhập...";

  try {
    const user = startSession(
      await postAuth("/auth/login", { email, password }),
    );
    showAlert("Đăng nhập thành công! Đang chuyển hướng...", "success");
    setTimeout(() => goToDashboard(user.role), 1500);
  } catch (error) {
    showAlert(error.message, "error");
    btnText.textContent = "Đăng nhập";
  }
});

// =====================================================
// SIGNUP HANDLER
// =====================================================
document
  .getElementById("signup-form")
  ?.addEventListener("submit", async (e) => {
    e.preventDefault();

    const fullname = document.getElementById("signup-fullname").value;
    const email = document.getElementById("signup-email").value;
    const phone = document.getElementById("signup-phone").value;
    const password = document.getElementById("signup-password").value;
    const roleSelection = document.querySelector(
      'input[name="signup-role"]:checked',
    ).value;
    const btnText = document.getElementById("signup-btn-text");

    if (password.length < 6) {
      showAlert("Mật khẩu phải có ít nhất 6 ký tự!", "error");
      return;
    }

    btnText.textContent = "Đang đăng ký...";

    try {
      const user = startSession(
        await postAuth("/auth/signup", {
          email,
          password,
          full_name: fullname,
          phone: phone || null,
          role: roleSelection,
        }),
      );
      showAlert(
        roleSelection === "coach"
          ? "Đăng ký thành công! Yêu cầu làm PT đã được gửi tới Admin. Vui lòng đợi phê duyệt."
          : "Đăng ký thành công! Đang chuyển hướng...",
        "success",
      );
      setTimeout(() => goToDashboard(user.role), 2000);
    } catch (error) {
      showAlert(error.message, "error");
      btnText.textContent = "Đăng ký";
    }
  });


// =====================================================
// CHECK AUTHENTICATION
// =====================================================
function checkAuth() {
  const tokenRaw = localStorage.getItem("gymheart_token");
  const user = localStorage.getItem("gymheart_user");

  if (!tokenRaw || !user) {
    return null;
  }

  try {
    const parsedToken = JSON.parse(tokenRaw);

    // Token hỏng, hết hạn, hoặc kiểu cũ (ký bằng JWT_SECRET, không có aud): đăng nhập lại.
    // storedAccessToken nằm trong supabase-config.js (luôn được nạp trước file này).
    if (!storedAccessToken()) {
      throw new Error("Invalid, expired or legacy token");
    }

    const parsedUser = JSON.parse(user);
    if (parsedToken.userId && parsedUser?.id !== parsedToken.userId) {
      localStorage.removeItem("gymheart_token");
      localStorage.removeItem("gymheart_user");
      return null;
    }

    return parsedUser;
  } catch (_error) {
    // Cleanup legacy/corrupted token format
    localStorage.removeItem("gymheart_token");
    localStorage.removeItem("gymheart_user");
    return null;
  }
}

// Clear old session when on auth page
function clearOldSessionOnAuthPage() {
  // If we're on auth.html and user manually navigated here, clear old session
  if (window.location.pathname.includes("auth.html")) {
    // Check if there's a stored user
    const oldUser = checkAuth();
    if (oldUser) {
      // Clear the old session to allow fresh login
      localStorage.removeItem("gymheart_token");
      localStorage.removeItem("gymheart_user");
      console.log("Cleared old session for fresh login");
    }
  }
}

// Redirect if already logged in
function redirectIfAuthenticated() {
  const user = checkAuth();
  if (user && window.location.pathname.includes("auth.html")) {
    switch (user.role) {
      case "admin":
        window.location.href = `admin-dashboard.html?v=${DASHBOARD_VERSION}`;
        break;
      case "coach":
        window.location.href = "coach-dashboard.html";
        break;
      case "user":
        window.location.href = "user-dashboard.html";
        break;
    }
  }
}

// Require authentication for dashboard pages
function requireAuth() {
  const user = checkAuth();
  if (!user) {
    window.location.href = "auth.html";
    return null;
  }
  return user;
}

// Logout function
function logout() {
  localStorage.removeItem("gymheart_token");
  localStorage.removeItem("gymheart_user");
  window.location.href = "index.html";
}

// Run on page load
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    clearOldSessionOnAuthPage();
    checkSupabaseConnection();
  });
} else {
  clearOldSessionOnAuthPage();
  checkSupabaseConnection();
}

// Check Supabase connection on page load
function checkSupabaseConnection() {
  setTimeout(() => {
    if (!window.supabaseClient) {
      showAlert(
        "⚠️ Không thể kết nối đến server. Vui lòng kiểm tra:\n1. Kết nối internet\n2. Mở DevTools (F12) để xem chi tiết lỗi\n3. Thử reload lại trang",
        "error",
      );
    }
  }, 1000);
}

// Export functions
window.checkAuth = checkAuth;
window.requireAuth = requireAuth;
window.logout = logout;
window.showAlert = showAlert;
