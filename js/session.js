// =====================================================
// SESSION: ai đang dùng tab này
// =====================================================
// Mỗi tab giữ phiên riêng trong sessionStorage, nên đăng nhập / đăng ký tài khoản khác ở tab khác
// không đá tab này ra và không bao giờ làm tab này gửi quyền của người khác. localStorage chỉ giữ
// lần đăng nhập gần nhất để tab mở sau dùng. Đăng xuất một tài khoản thì mọi tab của tài khoản đó
// cũng đăng xuất. Mọi chỗ đọc phiên (Supabase, chatbot, dinh dưỡng, requireAuth) đi qua đây.
// Nạp file này trước supabase-config.js.
window.gymSession = (() => {
  const TOKEN_KEY = "gymheart_token"; // localStorage: lần đăng nhập gần nhất của trình duyệt
  const USER_KEY = "gymheart_user";
  const TAB_KEY = "gymheart_tab"; // sessionStorage: { token, user } của riêng tab này

  // JWT đăng nhập do backend ký: sub = users.id, aud = "authenticated" (token kiểu cũ không có aud).
  // Token hỏng, kiểu cũ hoặc hết hạn thì null.
  function subOf(token) {
    try {
      const claims = JSON.parse(
        atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      );
      return claims.aud === "authenticated" && claims.exp * 1000 > Date.now()
        ? String(claims.sub)
        : null;
    } catch {
      return null;
    }
  }

  const parse = (raw) => {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  };
  const sharedToken = (raw) => parse(raw)?.token ?? null;

  // Tab mới mở: nhận lần đăng nhập gần nhất của trình duyệt.
  if (!sessionStorage.getItem(TAB_KEY)) {
    const token = sharedToken(localStorage.getItem(TOKEN_KEY));
    const user = parse(localStorage.getItem(USER_KEY));
    if (token && user)
      sessionStorage.setItem(TAB_KEY, JSON.stringify({ token, user }));
  }

  // Phiên của tab này, nếu token còn hợp lệ và hồ sơ đúng là chủ token.
  function own() {
    const s = parse(sessionStorage.getItem(TAB_KEY));
    const sub = s && subOf(s.token);
    return sub && s.user && String(s.user.id) === sub ? s : null;
  }

  // Tab khác đăng xuất đúng tài khoản của tab này thì tab này cũng đăng xuất.
  window.addEventListener("storage", (e) => {
    if (e.key !== TOKEN_KEY || e.newValue !== null) return;
    const mine = own();
    if (mine && subOf(sharedToken(e.oldValue)) === subOf(mine.token))
      sessionStorage.removeItem(TAB_KEY);
  });

  return {
    start(authData) {
      const user = authData.user;
      localStorage.setItem(USER_KEY, JSON.stringify(user));
      localStorage.setItem(
        TOKEN_KEY,
        JSON.stringify({
          token: authData.token, // JWT, bắt đầu bằng eyJ
          issuedAt: authData.issued_at,
          expiresAt: authData.expires_at,
          userId: user.id,
        }),
      );
      sessionStorage.setItem(TAB_KEY, JSON.stringify({ token: authData.token, user }));
      return user;
    },

    user() {
      return own()?.user ?? null;
    },

    // Dashboard mà phiên đã mất: về đăng nhập và giữ request treo, để không request nào đi bằng anon.
    // Trang khác trả null: supabase-js dùng anon key.
    async token() {
      const s = own();
      if (s) return s.token;
      if (!/dashboard\.html$/.test(location.pathname)) return null;
      location.href = "auth.html";
      return new Promise(() => {});
    },

    // Đăng xuất tab này; bỏ luôn lần đăng nhập gần nhất nếu nó là của tài khoản này
    // (không đụng tới tài khoản khác đang đăng nhập ở tab khác).
    end() {
      const mine = own();
      sessionStorage.removeItem(TAB_KEY);
      const shared = subOf(sharedToken(localStorage.getItem(TOKEN_KEY)));
      if (mine && shared === subOf(mine.token)) {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
      }
    },
  };
})();
