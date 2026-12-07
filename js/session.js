// =====================================================
// SESSION: ai đang dùng tab này
// =====================================================
// localStorage dùng chung mọi tab: đăng nhập tài khoản khác hoặc đăng xuất ở tab khác sẽ đổi token
// dưới chân trang này. Trang được ghim vào người dùng lúc tải (hoặc lúc chính tab này đăng nhập), và
// mọi chỗ đọc phiên (Supabase, chatbot, dinh dưỡng, requireAuth) đi qua đây để không bao giờ gửi
// quyền của người khác. Nạp file này trước supabase-config.js.
window.gymSession = (() => {
  const TOKEN_KEY = "gymheart_token";
  const USER_KEY = "gymheart_user";

  // JWT đăng nhập do backend ký: sub = users.id, aud = "authenticated" (token kiểu cũ không có aud).
  // Token hỏng, kiểu cũ hoặc hết hạn thì null.
  function stored() {
    try {
      const { token } = JSON.parse(localStorage.getItem(TOKEN_KEY));
      const claims = JSON.parse(
        atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
      );
      return claims.aud === "authenticated" && claims.exp * 1000 > Date.now()
        ? { token, sub: claims.sub }
        : null;
    } catch {
      return null;
    }
  }

  let pinnedSub = stored()?.sub ?? null;

  // Token đang lưu, nếu nó còn hợp lệ và thuộc người dùng của tab này.
  function own() {
    const s = stored();
    return s && s.sub === pinnedSub ? s : null;
  }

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
      pinnedSub = stored()?.sub ?? null; // tab này vừa đăng nhập nên nó là người dùng này
      return user;
    },

    user() {
      if (!own()) return null;
      try {
        const user = JSON.parse(localStorage.getItem(USER_KEY));
        return user && String(user.id) === pinnedSub ? user : null;
      } catch {
        return null;
      }
    },

    // Dashboard mà phiên đã mất hoặc đã thành người khác: về đăng nhập / tải lại để requireAuth đưa
    // về đúng trang, và giữ request treo. Nếu không, request đi bằng anon hoặc quyền người khác.
    // Trang khác trả null: supabase-js dùng anon key.
    async token() {
      const s = own();
      if (s) return s.token;
      if (!/dashboard\.html$/.test(location.pathname)) return null;
      if (stored()) location.reload();
      else location.href = "auth.html";
      return new Promise(() => {});
    },

    end() {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    },
  };
})();
