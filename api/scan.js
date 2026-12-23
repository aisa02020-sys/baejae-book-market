/* 강의계획서 사진으로 책 찾기 — Gemini 호출 프록시 (Vercel 서버리스 함수)
   API 키는 Vercel 환경변수 GEMINI_API_KEY 에만 두고, 브라우저/저장소에 노출하지 않는다.
   요청: POST { image: "<base64 jpeg>" }  응답: { courses: [{ course, book }] } */
const MODELS = ["gemini-3.5-flash-lite", "gemini-3-flash-preview"];
const PROMPT = [
  "이 이미지는 한국 대학교의 수강 과목 목록, 시간표, 또는 강의계획서 캡처입니다.",
  "이미지에서 대학 강의 과목명을 모두 추출하세요.",
  "교재명(책 제목)이 과목과 함께 보이면 그 과목의 book에 적고, 안 보이면 book은 빈 문자열로 두세요.",
  "교수 이름, 강의실, 시간, 학점, 과목 코드 같은 건 넣지 마세요. 같은 과목은 한 번만 넣으세요.",
  "과목명이 하나도 없으면 빈 배열을 반환하세요.",
  '반드시 JSON 배열만 반환하세요. 형식: [{"course":"과목명","book":"교재명"}]',
].join("\n");

module.exports = async (req, res) => {
  if (req.method !== "POST") { res.status(405).json({ error: "method" }); return; }
  const key = process.env.GEMINI_API_KEY;
  if (!key) { res.status(500).json({ error: "no-key" }); return; }
  const image = req.body && req.body.image;
  if (!image || typeof image !== "string" || image.length > 6000000) {
    res.status(400).json({ error: "bad-image" }); return;
  }
  const body = JSON.stringify({
    contents: [{ parts: [
      { text: PROMPT },
      { inlineData: { mimeType: "image/jpeg", data: image } },
    ] }],
    generationConfig: { responseMimeType: "application/json", temperature: 0 },
  });
  let lastStatus = 0;
  for (const model of MODELS) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body }
      );
      lastStatus = r.status;
      if (!r.ok) continue;
      const json = await r.json();
      const text = ((json.candidates || [])[0]?.content?.parts || []).map((p) => p.text || "").join("");
      const parsed = JSON.parse(text.replace(/^```(?:json)?|```$/gm, "").trim());
      const arr = Array.isArray(parsed) ? parsed : (parsed.courses || []);
      const seen = new Set();
      const courses = arr.map((x) => ({
        course: String(x.course || x.name || "").trim(),
        book: String(x.book || x.textbook || "").trim(),
      })).filter((x) => x.course && !seen.has(x.course.replace(/\s/g, "")) && seen.add(x.course.replace(/\s/g, "")));
      res.status(200).json({ courses });
      return;
    } catch (e) { /* 다음 모델로 */ }
  }
  res.status(502).json({ error: "gemini-failed", status: lastStatus });
};
