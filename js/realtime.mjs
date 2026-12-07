// Nghe thay đổi (Supabase Realtime, đã lọc theo RLS của người xem) trên các bảng và gọi onChange
// một lần sau khi loạt thay đổi lắng xuống. Trả về hàm hủy đăng ký.
export function watchTables(client, tables, onChange, waitMs = 300) {
  let timer;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(onChange, waitMs);
  };
  const channel = tables.reduce(
    (ch, table) => ch.on("postgres_changes", { event: "*", schema: "public", table }, schedule),
    client.channel(`watch:${tables.join(",")}`),
  );
  channel.subscribe();
  return () => {
    clearTimeout(timer);
    client.removeChannel(channel);
  };
}
