// Reads the homepage data through a Supabase-like client passed in by the caller.
// A table the anonymous visitor cannot read yields null, so only that section is hidden.

async function rows(query) {
  try {
    const { data, error } = await query;
    return error ? null : data ?? null;
  } catch {
    return null;
  }
}

export async function loadHomeData(client) {
  const [courses, schedules, coaches] = await Promise.all([
    rows(client.from("courses").select("*").eq("is_active", true)),
    rows(client.from("schedules").select("*")),
    rows(client.from("users").select("id, full_name, avatar_url, specialization").eq("role", "coach")),
  ]);
  return { courses, schedules, coaches };
}
