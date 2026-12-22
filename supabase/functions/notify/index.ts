// 배재북장 거래 이메일 알림 Edge Function (예시)
//
// 동작:
// 1) notifications 테이블에서 sent_at 이 비어 있는 알림을 읽어
// 2) Resend API로 이메일을 보내고
// 3) sent_at 을 기록합니다.
// 직접 POST { email, title, body } 로 한 건만 보낼 수도 있습니다.
//
// 배포:
//   supabase functions deploy notify
//   supabase secrets set RESEND_API_KEY=re_xxx NOTIFY_FROM="배재북장 <noreply@your-domain>"
// 호출 (주기 실행은 Supabase Cron 또는 외부 스케줄러에서):
//   curl -X POST https://<project>.supabase.co/functions/v1/notify \
//     -H "Authorization: Bearer <anon-or-service-key>"
//
// RESEND_API_KEY 가 없으면 발송하지 않고 로그만 남깁니다 (사이트 내 알림은 그대로 동작).

import { createClient } from "jsr:@supabase/supabase-js@2";

const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const NOTIFY_FROM = Deno.env.get("NOTIFY_FROM") ?? "배재북장 <onboarding@resend.dev>";
const SITE_URL = Deno.env.get("SITE_URL") ?? "https://baejae-book-market.vercel.app";

async function sendEmail(to: string, title: string, body: string): Promise<boolean> {
  if (!RESEND_API_KEY) {
    console.log("[notify] RESEND_API_KEY 없음, 발송 생략:", to, title);
    return false;
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: NOTIFY_FROM,
      to: [to],
      subject: `[배재북장] ${title}`,
      text: `${body}\n\n거래방에서 확인하세요: ${SITE_URL}`,
    }),
  });
  if (!res.ok) console.error("[notify] 발송 실패", res.status, await res.text());
  return res.ok;
}

Deno.serve(async (req: Request) => {
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { "Content-Type": "application/json" },
    });

  // 단건 발송: POST { email, title, body }
  if (req.method === "POST") {
    const payload = await req.json().catch(() => null);
    if (payload?.email && payload?.title) {
      const sent = await sendEmail(payload.email, payload.title, payload.body ?? "");
      return json({ ok: true, sent });
    }
  }

  // 큐 처리: notifications 테이블의 미발송 알림 일괄 발송
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  );
  const { data: rows, error } = await supabase
    .from("notifications")
    .select("*")
    .is("sent_at", null)
    .not("email", "is", null)
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) return json({ ok: false, error: error.message }, 500);

  let sent = 0;
  for (const row of rows ?? []) {
    if (await sendEmail(row.email, row.title, row.body ?? "")) {
      await supabase
        .from("notifications")
        .update({ sent_at: new Date().toISOString() })
        .eq("id", row.id);
      sent += 1;
    }
  }
  return json({ ok: true, queued: rows?.length ?? 0, sent });
});
